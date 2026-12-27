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
	_ "time/tzdata" // Windows has no time zone database that Go can read.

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
	ErrWrongHousehold = errors.New("member of another household")
	ErrReadOnly       = errors.New("viewers can't change records")
)

type Household struct {
	ID       string
	Currency string
	TimeZone string // for a new database
}

type Store struct {
	sql       *sql.DB
	household string
	now       func() time.Time
	ledgers   ledgerCache
	people    people

	// OnPeople is called after a change to what KnownPeople gives. Set it before anything else uses the store.
	OnPeople func()
}

func Open(ctx context.Context, path string, household Household) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	conn, err := connect(path)
	if err != nil {
		return nil, err
	}
	s := &Store{sql: conn, household: household.ID, now: time.Now, OnPeople: func() {}}
	if err := s.prepare(ctx, household); err != nil {
		return nil, errors.Join(err, conn.Close())
	}
	return s, nil
}

func connect(path string) (*sql.DB, error) {
	pragmas := url.Values{
		"_pragma": {"busy_timeout(5000)", "journal_mode(WAL)", "synchronous(FULL)", "foreign_keys(ON)"},
		"_txlock": {"immediate"},
	}
	conn, err := sql.Open("sqlite", "file:"+(&url.URL{Path: filepath.ToSlash(path)}).EscapedPath()+"?"+pragmas.Encode())
	if err != nil {
		return nil, err
	}
	// With one connection, reads and saves take turns instead of failing when the database is busy.
	conn.SetMaxOpenConns(1)
	return conn, nil
}

func (s *Store) Close() error { return s.sql.Close() }

func (s *Store) migrations() (*goose.Provider, error) {
	files, err := fs.Sub(migrations, "migrations")
	if err != nil {
		return nil, err
	}
	return goose.NewProvider(goose.DialectSQLite3, s.sql, files)
}

func (s *Store) prepare(ctx context.Context, household Household) error {
	provider, err := s.migrations()
	if err != nil {
		return err
	}
	version, err := provider.GetDBVersion(ctx)
	if err != nil {
		return err
	}
	if newest, err := newestMigration(); err != nil {
		return err
	} else if version > newest {
		return ErrNewerVersion
	}
	if _, err := provider.Up(ctx); err != nil {
		return fmt.Errorf("updating the database: %w", err)
	}

	if err := s.loadPeople(ctx); err != nil {
		return err
	}
	return s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		row, err := q.GetHousehold(ctx)
		isNew := errors.Is(err, sql.ErrNoRows)
		if isNew {
			if !isTimeZone(household.TimeZone) {
				return fmt.Errorf("%q isn't a time zone, such as America/Toronto", household.TimeZone)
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
		added, err := addBuiltinCategories(ctx, q)
		if err != nil {
			return err
		}
		if added && !isNew {
			// New categories aren't in the history, so catching up would miss them.
			return q.SetEpoch(ctx, newID())
		}
		return nil
	})
}

func (s *Store) inTx(ctx context.Context, do func(*sql.Tx) error) error {
	tx, err := s.sql.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := do(tx); err != nil {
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

type State struct {
	Epoch string
	Seq   uint64
	Today string
}

func (s *Store) State(ctx context.Context, m member.Member) (State, error) {
	if err := s.check(m); err != nil {
		return State{}, err
	}
	row, err := db.New(s.sql).GetHousehold(ctx)
	if err != nil {
		return State{}, err
	}
	today, err := s.today(row)
	return State{Epoch: row.Epoch, Seq: uint64(row.LastSeq), Today: today}, err
}

func (s *Store) TimeZone(ctx context.Context) (string, error) {
	row, err := db.New(s.sql).GetHousehold(ctx)
	return row.TimeZone, err
}

// SetTimeZone needs every app disconnected, because they only load it again when they connect.
func (s *Store) SetTimeZone(ctx context.Context, zone string) error {
	if !isTimeZone(zone) {
		return fmt.Errorf("%q isn't a time zone, such as America/Toronto", zone)
	}
	return db.New(s.sql).SetTimeZone(ctx, db.SetTimeZoneParams{TimeZone: zone, Epoch: newID()})
}

func (s *Store) today(household db.Household) (string, error) {
	location, err := time.LoadLocation(household.TimeZone)
	if err != nil {
		return "", err
	}
	return s.now().In(location).Format(time.DateOnly), nil
}

// isTimeZone refuses the two names that Go accepts but that aren't IANA names: "" for UTC, and "Local".
func isTimeZone(name string) bool {
	_, err := time.LoadLocation(name)
	return err == nil && name != "" && name != "Local"
}

func newID() string { return uuid.Must(uuid.NewV7()).String() }
