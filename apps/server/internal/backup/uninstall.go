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
		chosen, err := soon(ctx, &slow, "chosen", func() (openedFolder, error) {
			info, err := os.Stat(folder)
			return openedFolder{info}, err
		})
		isDeleted := err != nil && !errors.Is(err, fs.ErrNotExist) && isWithin(folder, dataDir)
		if err == nil {
			if isDeleted, err = contains(dataDir, chosen.info); err != nil {
				return Leftover{}, fmt.Errorf("finding out if the backups would be deleted: %w", err)
			}
			_, err = soon(ctx, &slow, "recognise", func() (struct{}, error) { return struct{}{}, recogniseFolder(folder) })
		}
		if isDeleted {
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

// openedFolder is a struct because soon can't return an interface that's nil.
type openedFolder struct{ info fs.FileInfo }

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

// isWithin goes by the paths alone, for a folder that doesn't open.
func isWithin(path, dir string) bool {
	relative, err := filepath.Rel(dir, path)
	return err == nil && filepath.IsLocal(relative)
}

// contains is whether deleting dir would delete the folder. It looks at each folder there, because the folder's own path
// may lead there in ways that can't be told from it, such as a junction on Windows or a bind mount on Linux.
func contains(dir string, folder fs.FileInfo) (found bool, err error) {
	err = filepath.WalkDir(dir, func(_ string, entry fs.DirEntry, err error) error {
		if errors.Is(err, fs.ErrNotExist) {
			// The server is still running, and may delete some.
			return nil
		}
		if err != nil || !entry.IsDir() {
			return err
		}
		info, err := entry.Info()
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err == nil && os.SameFile(info, folder) {
			found = true
			return fs.SkipAll
		}
		return err
	})
	return found, err
}
