package store

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"log/slog"
	"os"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

func copyBeforeUpdate(path string) string { return path + ".before-update" }

type guardFiles struct {
	rename func(context.Context, string, string) error
	sync   func(context.Context, string) error
}

var localFiles = guardFiles{rename: fileswap.RenameLocal, sync: fileswap.SyncLocal}

// Guard is for a server that starts, before it opens the database at path. If this version is going to change the tables,
// Guard first keeps a copy of the database and returns true. The server calls EndGuard once it works.
//
// A copy that's already there is from a server that never got that far. It may have been a newer version that was
// replaced by this one, so Guard first puts the copy back, and what was saved since is lost. So don't let apps in while
// there's a copy.
func Guard(ctx context.Context, path string) (isGuarding bool, err error) {
	return localFiles.start(ctx, path)
}

func (f guardFiles) start(ctx context.Context, path string) (bool, error) {
	kept := copyBeforeUpdate(path)
	sidecars := []string{path + "-wal", path + "-shm"}
	// A previous process may have stopped between a rename and its flush. Confirm the name
	// before discarding the live database's log or letting apps write to a restored database.
	for _, name := range append(sidecars, kept) {
		if err := f.sync(ctx, name+".discarded"); err == nil {
			removeDiscarded(ctx, name)
		} else if !errors.Is(err, fs.ErrNotExist) {
			return false, err
		}
	}
	if err := f.sync(ctx, kept); err == nil {
		if err := f.restore(ctx, kept, path, sidecars); err != nil {
			return false, err
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return false, err
	} else if err := f.sync(ctx, path); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return false, nil
		}
		return false, err
	}

	unfinished := kept + ".new"
	if err := fileswap.Remove(ctx, unfinished); err != nil {
		return false, err
	}
	if copied, err := copyIfOld(ctx, path, unfinished); err != nil || !copied {
		return false, err
	}
	if err := f.rename(ctx, unfinished, kept); err != nil {
		return false, err
	}
	return true, nil
}

func (f guardFiles) restore(ctx context.Context, kept, path string, sidecars []string) error {
	// SQLite would add what these have to the database that is put back.
	for _, sidecar := range sidecars {
		if _, err := os.Stat(sidecar); errors.Is(err, fs.ErrNotExist) {
			continue
		} else if err != nil {
			return err
		}
		if err := f.discard(ctx, sidecar); err != nil {
			return err
		}
	}
	return f.rename(ctx, kept, path)
}

func copyIfOld(ctx context.Context, path, to string) (copied bool, err error) {
	conn, err := connect(path)
	if err != nil {
		return false, err
	}
	defer func() { err = errors.Join(err, conn.Close()) }()
	newest, err := newestMigration()
	if err != nil {
		return false, err
	}
	var version sql.NullInt64
	if err := conn.QueryRowContext(ctx, "SELECT max(version_id) FROM goose_db_version").Scan(&version); err != nil {
		return false, err
	}
	if version.Int64 >= newest {
		return false, nil
	}
	s := Store{sql: conn}
	if err := s.Snapshot(ctx, to); err != nil {
		return false, err
	}
	file, err := os.OpenFile(to, os.O_RDWR, 0)
	if err != nil {
		return false, err
	}
	return true, errors.Join(file.Sync(), file.Close())
}

// EndGuard retires the copy that Guard kept. Don't let apps in if it fails.
func EndGuard(ctx context.Context, path string) error {
	return localFiles.discard(ctx, copyBeforeUpdate(path))
}

func (f guardFiles) discard(ctx context.Context, path string) error {
	if err := f.rename(ctx, path, path+".discarded"); err != nil {
		return err
	}
	removeDiscarded(ctx, path)
	return nil
}

func removeDiscarded(ctx context.Context, path string) {
	// A power cut can bring this name back, but neither Guard nor SQLite uses it.
	if err := fileswap.Remove(ctx, path+".discarded"); err != nil {
		slog.Warn("deleting a discarded database file", "error", err)
	}
}
