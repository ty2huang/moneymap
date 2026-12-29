package store

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
)

// oldDatabase is from before the newest migration.
func oldDatabase(t *testing.T) string {
	t.Helper()
	newest, err := newestMigration()
	if err != nil {
		t.Fatal(err)
	}
	return databaseAt(t, newest-1)
}

func databaseAt(t *testing.T, version int64) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "household.db")
	conn, err := connect(path)
	if err != nil {
		t.Fatal(err)
	}
	s := Store{sql: conn}
	defer func() { _ = s.Close() }()
	provider, err := s.migrations()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(t.Context(), version); err != nil {
		t.Fatal(err)
	}
	if err := db.New(conn).InsertHousehold(t.Context(), db.InsertHouseholdParams{
		HouseholdID: home.ID, Currency: home.Currency, TimeZone: home.TimeZone, Epoch: "first",
	}); err != nil {
		t.Fatal(err)
	}
	return path
}

func guard(t *testing.T, path string, want bool) {
	t.Helper()
	got, err := Guard(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("Guard returned %v", got)
	}
}

func setEpoch(t *testing.T, path, epoch string) {
	t.Helper()
	ask(t, path, "UPDATE household SET epoch = ? RETURNING epoch", epoch)
}

func ask(t *testing.T, path, query string, args ...any) (answer string) {
	t.Helper()
	conn, err := connect(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	if err := conn.QueryRowContext(context.Background(), query, args...).Scan(&answer); err != nil {
		t.Fatal(err)
	}
	return answer
}

func TestADatabaseThatAnUpdateChangedIsPutBackUnlessTheUpdateWorked(t *testing.T) {
	path := oldDatabase(t)
	before := ask(t, path, "SELECT max(version_id) FROM goose_db_version")
	setEpoch(t, path, "before")
	update := func() {
		t.Helper()
		guard(t, path, true)
		s, err := Open(t.Context(), path, home)
		if err != nil {
			t.Fatal(err)
		}
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
		if after := ask(t, path, "SELECT max(version_id) FROM goose_db_version"); after == before {
			t.Fatal("the update didn't change the database")
		}
		setEpoch(t, path, "after")
	}

	update()
	guard(t, path, true)
	if got := ask(t, path, "SELECT epoch FROM household"); got != "before" {
		t.Fatalf("the epoch is %q, so the old database wasn't put back", got)
	}
	if got := ask(t, path, "SELECT max(version_id) FROM goose_db_version"); got != before {
		t.Fatalf("the database is at migration %s, not %s", got, before)
	}

	update()
	if err := EndGuard(t.Context(), path); err != nil {
		t.Fatal(err)
	}
	guard(t, path, false)
	if got := ask(t, path, "SELECT epoch FROM household"); got != "after" {
		t.Fatalf("the epoch is %q, so an update that worked was undone", got)
	}
}

func TestACopyThatWasCutOffIsNotUsed(t *testing.T) {
	path := oldDatabase(t)
	if err := os.WriteFile(copyBeforeUpdate(path)+".new", []byte("half a data"), 0o600); err != nil {
		t.Fatal(err)
	}
	guard(t, path, true)
	guard(t, path, true)
	if got := ask(t, path, "SELECT household_id FROM household"); got != home.ID {
		t.Fatalf("the database is of household %q", got)
	}
}

func TestADiscardedCopyCannotUndoALaterSave(t *testing.T) {
	path := oldDatabase(t)
	guard(t, path, true)
	kept := copyBeforeUpdate(path)
	before, err := os.ReadFile(kept)
	if err != nil {
		t.Fatal(err)
	}
	s, err := Open(t.Context(), path, home)
	if err != nil {
		t.Fatal(err)
	}
	if err := EndGuard(t.Context(), path); err != nil {
		t.Fatal(err)
	}
	if _, err := s.sql.ExecContext(t.Context(), "UPDATE household SET epoch = 'saved'"); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(kept+".discarded", before, 0o600); err != nil {
		t.Fatal(err)
	}
	guard(t, path, false)
	if got := ask(t, path, "SELECT epoch FROM household"); got != "saved" {
		t.Fatalf("the discarded copy undid a save, got %q", got)
	}
	if _, err := os.Stat(kept + ".discarded"); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("discarded copy wasn't cleaned up: %v", err)
	}
}

func TestGuardWaitsForRenamesToSurviveAPowerCut(t *testing.T) {
	for _, test := range []struct {
		name, destination string
		publish, settle   bool
	}{
		{name: "publish", destination: ".before-update", publish: true},
		{name: "remove WAL", destination: "-wal.discarded"},
		{name: "remove shared memory", destination: "-shm.discarded"},
		{name: "restore"},
		{name: "settle", destination: ".before-update.discarded", settle: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			ctx := t.Context()
			path := oldDatabase(t)
			setEpoch(t, path, "before")
			if !test.publish {
				guard(t, path, true)
				s, err := Open(ctx, path, home)
				if err != nil {
					t.Fatal(err)
				}
				if err := s.Close(); err != nil {
					t.Fatal(err)
				}
				setEpoch(t, path, "after")
				if !test.settle {
					for _, suffix := range []string{"-wal", "-shm"} {
						if err := os.WriteFile(path+suffix, []byte("stale"), 0o600); err != nil {
							t.Fatal(err)
						}
					}
				}
			}

			destination := path + test.destination
			files := localFiles
			files.rename = func(ctx context.Context, from, to string) error {
				if to != destination {
					return localFiles.rename(ctx, from, to)
				}
				if err := os.Rename(from, to); err != nil {
					t.Fatal(err)
				}
				return fileswap.ErrNotDurable
			}
			var err error
			if test.settle {
				err = files.discard(ctx, copyBeforeUpdate(path))
			} else {
				_, err = files.start(ctx, path)
			}
			if !errors.Is(err, fileswap.ErrNotDurable) {
				t.Fatalf("failed flush returned %v", err)
			}
			if _, err := os.Stat(destination); err != nil {
				t.Fatalf("lost the renamed file before its flush succeeded: %v", err)
			}

			restart := localFiles
			restart.sync = func(ctx context.Context, name string) error {
				if name == destination {
					return fileswap.ErrNotDurable
				}
				return localFiles.sync(ctx, name)
			}
			if _, err := restart.start(ctx, path); !errors.Is(err, fileswap.ErrNotDurable) {
				t.Fatalf("restart with the flush still failing returned %v", err)
			}
			guard(t, path, !test.settle)
			want := "before"
			if test.settle {
				want = "after"
			}
			if got := ask(t, path, "SELECT epoch FROM household"); got != want {
				t.Fatalf("got %q, want %q", got, want)
			}
		})
	}
}

func TestADatabaseThatStaysTheSameIsNotCopied(t *testing.T) {
	path := filepath.Join(t.TempDir(), "household.db")
	guard(t, path, false)
	if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("guarding made a database")
	}
	s, err := Open(t.Context(), path, home)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	guard(t, path, false)
}

func TestADatabaseFromANewerVersionIsNotOpened(t *testing.T) {
	path := filepath.Join(t.TempDir(), "household.db")
	s, err := Open(t.Context(), path, home)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	ask(t, path, "INSERT INTO goose_db_version (version_id, is_applied) VALUES (99999, 1) RETURNING version_id")
	if _, err := Open(t.Context(), path, home); !errors.Is(err, ErrNewerVersion) {
		t.Fatalf("got %v", err)
	}
}
