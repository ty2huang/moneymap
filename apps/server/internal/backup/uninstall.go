package backup

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/sync/singleflight"
)

// Leftover is what's left of the backups once the server's data folder is deleted.
type Leftover struct {
	// Folder is the one that someone chose, or empty if the backups are deleted with the data folder.
	Folder string
	// FolderErr is why Folder couldn't be looked into. Its drive may not be connected.
	FolderErr error
	// Newest is when each household's newest backup was made, in Folder or else in the data folder. Households without any
	// are missing from it.
	Newest       map[string]time.Time
	KeyConfirmed bool
}

// AfterDeleting also works while the server is stopped or doesn't start. It fails if deleting the data folder would delete a
// folder that someone chose for backups.
func AfterDeleting(ctx context.Context, dataDir string, householdIDs []string) (Leftover, error) {
	b := &Backups{dir: dataDir}
	if err := b.readSettings(&b.settings); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return Leftover{}, fmt.Errorf("finding out where the backups are: %w", err)
	}
	left := Leftover{Folder: b.settings.Folder, KeyConfirmed: b.settings.KeyConfirmed}
	folder := b.folder(b.settings)

	ctx, cancel := context.WithTimeout(ctx, listTimeout)
	defer cancel()
	var slow singleflight.Group
	if left.Folder != "" {
		inside, err := soon(ctx, &slow, "inside", func() (bool, error) { return isInside(folder, dataDir) })
		// A path that doesn't open can still be read.
		if inside || err != nil && !errors.Is(err, fs.ErrNotExist) && isWithin(folder, dataDir) {
			return Leftover{}, fmt.Errorf("your backups are in %s, which would be deleted too; choose another backup folder first", folder)
		}
		if err != nil {
			left.FolderErr = err
			return left, nil
		}
	}
	newest, err := soon(ctx, &slow, "newest", func() (map[string]time.Time, error) { return newestIn(folder, householdIDs, time.Now()) })
	if left.Folder == "" && errors.Is(err, fs.ErrNotExist) {
		return left, nil
	}
	left.Newest, left.FolderErr = newest, err
	return left, nil
}

func newestIn(folder string, householdIDs []string, now time.Time) (map[string]time.Time, error) {
	newest := map[string]time.Time{}
	for _, id := range householdIDs {
		backups, err := list(folder, id, now)
		if err != nil {
			return nil, err
		}
		if len(backups) > 0 {
			newest[id] = backups[0].MadeAt
		}
	}
	return newest, nil
}

func isWithin(path, dir string) bool {
	relative, err := filepath.Rel(dir, path)
	return err == nil && filepath.IsLocal(relative)
}

// isInside is whether path is dir or in it, also if it gets there through a link or is spelled differently.
func isInside(path, dir string) (bool, error) {
	outer, err := os.Stat(dir)
	if err != nil {
		return false, err
	}
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		return false, err
	}
	for {
		at, err := os.Stat(resolved)
		if err != nil {
			return false, err
		}
		if os.SameFile(at, outer) {
			return true, nil
		}
		parent := filepath.Dir(resolved)
		if parent == resolved {
			return false, nil
		}
		resolved = parent
	}
}
