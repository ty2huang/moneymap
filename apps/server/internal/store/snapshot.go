package store

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"time"

	"github.com/pressly/goose/v3"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	"github.com/ty2huang/moneymap/apps/server/internal/timezone"
)

var (
	ErrDamaged        = errors.New("the database is damaged or isn't MoneyMap's")
	ErrNewerVersion   = errors.New("the database was made by a newer MoneyMap Server")
	ErrOtherHousehold = errors.New("the records belong to another household")
)

// Snapshot writes a copy of the records as they are now to a new file. Saves wait until it's done.
func (s *Store) Snapshot(ctx context.Context, path string) error {
	_, err := s.sql.ExecContext(ctx, "VACUUM INTO ?", path)
	return err
}

// finishFile has everything in the database's own file, so that the file can be moved. Closing does that too, but doesn't
// say if it fails, such as when the drive is full.
func (s *Store) finishFile(ctx context.Context) error {
	var isBusy, inLog, copied int
	if err := s.sql.QueryRowContext(ctx, "PRAGMA wal_checkpoint(TRUNCATE)").Scan(&isBusy, &inLog, &copied); err != nil {
		return err
	}
	if isBusy != 0 || inLog != copied {
		return errors.New("the database is still in use")
	}
	return nil
}

type Description struct {
	TimeZone *time.Location
	// IsUntouched is whether nobody has ever saved any records. People and devices don't count, because a new computer has
	// those as soon as an owner opens it, and an empty backup would be newer than the one that they came to restore.
	IsUntouched bool
	// Version is different after every change that someone saves, and after a restore. Prices and exchange rates that the
	// server downloads don't change it. It's also different after a change to people, devices, invites, the time zone or MovesNeedApproval.
	Version string
}

// DescribeSnapshot reads a finished snapshot before it becomes the live database.
func DescribeSnapshot(ctx context.Context, path string) (Description, error) {
	conn, err := connect(path)
	if err != nil {
		return Description{}, err
	}
	s := &Store{sql: conn}
	if err := s.loadPeople(ctx); err != nil {
		return Description{}, errors.Join(err, s.Close())
	}
	desc, err := s.Describe(ctx)
	return desc, errors.Join(err, s.Close())
}

func (s *Store) Describe(ctx context.Context) (Description, error) {
	q := db.New(s.sql)
	row, err := q.GetHousehold(ctx)
	if err != nil {
		return Description{}, err
	}
	// Not the number of the last change, because undoing an update can give the same number to another change.
	last, err := q.GetLastCommitID(ctx)
	if err != nil {
		return Description{}, err
	}
	lastChange, err := q.GetLastChangeByPerson(ctx)
	if err != nil {
		return Description{}, err
	}
	zone, err := timezone.Load(row.TimeZone)
	version := row.Epoch + "/" + last
	people, peopleErr := s.peopleVersion(ctx)
	if people != "" {
		version += "/" + people
	}
	return Description{TimeZone: zone, IsUntouched: lastChange == "", Version: version}, errors.Join(err, peopleErr)
}

type Contents struct {
	LastChange             time.Time // zero if nobody ever changed anything
	Accounts, Transactions int64
	WasOtherHousehold      bool
	Currency               string // the household's main one
}

// PrepareRestored checks a snapshot, updates it to this version, and makes apps load everything again once it's used.
// Records of another household become this one's if mayAdopt is true, without its people, and are refused with
// ErrOtherHousehold if not.
func PrepareRestored(ctx context.Context, path string, household Household, mayAdopt bool) (contents Contents, err error) {
	err = checkSnapshot(ctx, path, household.ID)
	isOther := errors.Is(err, ErrOtherHousehold)
	if isOther && mayAdopt {
		err = adopt(ctx, path, household.ID)
	}
	if err != nil {
		return Contents{}, err
	}
	s, err := Open(ctx, path, household)
	if err != nil {
		return Contents{}, err
	}
	defer func() { err = errors.Join(err, s.Close()) }()
	q := db.New(s.sql)
	if err := q.SetEpoch(ctx, newID()); err != nil {
		return Contents{}, err
	}
	if isOther {
		if err := errors.Join(q.DeletePeople(ctx), q.DeleteInvites(ctx)); err != nil {
			return Contents{}, err
		}
	}
	settings, err := q.GetHousehold(ctx)
	if err != nil {
		return Contents{}, err
	}
	row, err := q.DescribeRecords(ctx)
	if err != nil {
		return Contents{}, err
	}
	contents = Contents{
		Accounts: row.Accounts, Transactions: row.Transactions, WasOtherHousehold: isOther, Currency: settings.Currency,
	}
	lastChange, err := q.GetLastChangeByPerson(ctx)
	if err != nil {
		return contents, err
	}
	if lastChange != "" {
		if contents.LastChange, err = time.Parse(time.RFC3339Nano, lastChange); err != nil {
			return contents, err
		}
	}
	return contents, s.finishFile(ctx)
}

// adopt keeps the currency that the records were made with, because amounts depend on it.
func adopt(ctx context.Context, path, householdID string) (err error) {
	conn, err := connect(path)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, conn.Close()) }()
	_, err = conn.ExecContext(ctx, "UPDATE household SET household_id = ? WHERE only_row = 1", householdID)
	return err
}

// checkSnapshot can't use Open, which would make tables in a file that has none of MoneyMap's.
func checkSnapshot(ctx context.Context, path, householdID string) (err error) {
	if _, err := os.Stat(path); err != nil {
		return err
	}
	conn, err := connect(path)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, conn.Close()) }()

	ask := func(query string, into any) error {
		if err := conn.QueryRowContext(ctx, query).Scan(into); err != nil {
			return fmt.Errorf("%w: %w", ErrDamaged, err)
		}
		return nil
	}
	var result, id string
	if err := ask("PRAGMA integrity_check(1)", &result); err != nil {
		return err
	}
	if result != "ok" {
		return fmt.Errorf("%w: %s", ErrDamaged, result)
	}
	var version int64
	if err := ask("SELECT max(version_id) FROM goose_db_version", &version); err != nil {
		return err
	}
	// Before reading any other table, because a newer version may have changed them.
	if newest, err := newestMigration(); err != nil {
		return err
	} else if version > newest {
		return ErrNewerVersion
	}
	if err := ask("SELECT household_id FROM household WHERE only_row = 1", &id); err != nil {
		return err
	}
	if id != householdID {
		return ErrOtherHousehold
	}
	return nil
}

func newestMigration() (int64, error) {
	names, err := fs.Glob(migrations, "migrations/*.sql")
	if err != nil {
		return 0, err
	}
	var newest int64
	for _, name := range names {
		version, err := goose.NumericComponent(name)
		if err != nil {
			return 0, err
		}
		newest = max(newest, version)
	}
	return newest, nil
}
