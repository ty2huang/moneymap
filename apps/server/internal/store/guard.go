package store

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"os"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

func copyBeforeUpdate(path string) string { return path + ".before-update" }

// Guard is for a server that starts, before it opens the database at path. If this version is going to change the tables,
// Guard first keeps a copy of the database and returns true. The server calls EndGuard once it works.
//
// A copy that's already there is from a server that never got that far. It may have been a newer version that was
// replaced by this one, so Guard first puts the copy back, and what was saved since is lost. So don't let apps in while
// there's a copy.
func Guard(ctx context.Context, path string) (isGuarding bool, err error) {
	kept := copyBeforeUpdate(path)
	if _, err := os.Stat(kept); err == nil {
		// SQLite would add what these have to the database that is put back.
		if err := errors.Join(fileswap.Remove(ctx, path+"-wal"), fileswap.Remove(ctx, path+"-shm")); err != nil {
			return false, err
		}
		if err := fileswap.Rename(ctx, kept, path); err != nil {
			return false, err
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return false, err
	}

	if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	unfinished := kept + ".new"
	if err := fileswap.Remove(ctx, unfinished); err != nil {
		return false, err
	}
	if copied, err := copyIfOld(ctx, path, unfinished); err != nil || !copied {
		return false, err
	}
	return true, fileswap.Rename(ctx, unfinished, kept)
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

// EndGuard deletes the copy that Guard kept, so that the database stays the way it is now.
func EndGuard(ctx context.Context, path string) error {
	return fileswap.Remove(ctx, copyBeforeUpdate(path))
}
