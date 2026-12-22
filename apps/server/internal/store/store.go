// Package store keeps one household's records in SQLite. It applies the rules for changing them and keeps the history
// that live updates and catching up are made from.
package store

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"time"
	_ "time/tzdata" // Windows has no time zone database of its own.

	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
	_ "modernc.org/sqlite"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
)

//go:generate go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.31.1 generate

//go:embed migrations/*.sql
var migrations embed.FS

var (
	// ErrWrongHousehold means the member belongs to another household than the one kept here.
	ErrWrongHousehold = errors.New("member of another household")
	// ErrReadOnly means the member's role doesn't let them change records.
	ErrReadOnly = errors.New("viewers can't change records")
)

// Household is what's needed to set up a new, empty database.
type Household struct {
	ID       string
	Currency string // "CAD" or "USD"
	TimeZone string // IANA name
}

// Store is one household's database.
type Store struct {
	sql       *sql.DB
	household string
	location  *time.Location
	now       func() time.Time
}

// Open opens the database at path, creating it for the household if it isn't there yet. If it already holds another
// household, it fails.
func Open(ctx context.Context, path string, household Household) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	pragmas := url.Values{
		"_pragma": {"busy_timeout(5000)", "journal_mode(WAL)", "synchronous(FULL)", "foreign_keys(ON)"},
		"_txlock": {"immediate"},
	}
	conn, err := sql.Open("sqlite", "file:"+(&url.URL{Path: filepath.ToSlash(path)}).EscapedPath()+"?"+pragmas.Encode())
	if err != nil {
		return nil, err
	}
	// One connection, so reads and saves take turns and a reader never sees half a save.
	conn.SetMaxOpenConns(1)

	s := &Store{sql: conn, household: household.ID, now: time.Now}
	if err := s.prepare(ctx, household); err != nil {
		return nil, errors.Join(err, conn.Close())
	}
	return s, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.sql.Close() }

func (s *Store) prepare(ctx context.Context, household Household) error {
	files, err := fs.Sub(migrations, "migrations")
	if err != nil {
		return err
	}
	provider, err := goose.NewProvider(goose.DialectSQLite3, s.sql, files)
	if err != nil {
		return err
	}
	if _, err := provider.Up(ctx); err != nil {
		return fmt.Errorf("updating the database: %w", err)
	}

	return s.inTx(ctx, func(q *db.Queries) error {
		row, err := q.GetHousehold(ctx)
		isNew := errors.Is(err, sql.ErrNoRows)
		if isNew {
			if _, err := time.LoadLocation(household.TimeZone); err != nil {
				return err
			}
			if err := q.InsertHousehold(ctx, db.InsertHouseholdParams{
				HouseholdID: household.ID, Currency: household.Currency, TimeZone: household.TimeZone, Epoch: newID(),
			}); err != nil {
				return err
			}
			row, err = q.GetHousehold(ctx)
		}
		if err != nil {
			return err
		}
		if row.HouseholdID != household.ID {
			return fmt.Errorf("the database belongs to household %q, not %q", row.HouseholdID, household.ID)
		}
		if s.location, err = time.LoadLocation(row.TimeZone); err != nil {
			return err
		}
		added, err := addBuiltinCategories(ctx, q)
		if err != nil {
			return err
		}
		if added && !isNew {
			// They aren't in the history, so apps that have been open since before an update must load again.
			return q.SetEpoch(ctx, newID())
		}
		return nil
	})
}

func (s *Store) inTx(ctx context.Context, do func(*db.Queries) error) error {
	tx, err := s.sql.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := do(db.New(tx)); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) check(m member.Member) error {
	if m.UserID == "" || m.HouseholdID != s.household {
		return ErrWrongHousehold
	}
	return nil
}

// State is where the records are at.
type State struct {
	Epoch string
	Seq   uint64
	Today string // in the household's time zone
}

// State returns where the records are at now.
func (s *Store) State(ctx context.Context, m member.Member) (State, error) {
	if err := s.check(m); err != nil {
		return State{}, err
	}
	row, err := db.New(s.sql).GetHousehold(ctx)
	if err != nil {
		return State{}, err
	}
	return State{Epoch: row.Epoch, Seq: uint64(row.LastSeq), Today: s.now().In(s.location).Format(time.DateOnly)}, nil
}

func newID() string { return uuid.Must(uuid.NewV7()).String() }
