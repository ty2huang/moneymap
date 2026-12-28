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

// Leftover is what becomes of the backups when the server's data folder is deleted.
type Leftover struct {
	// Folder is the one that someone chose, or empty if there's none. Its backups are Kept.
	Folder string
	Kept   Newest
	// DeletedFolder is the standard one in the data folder. It can also have newer backups than Folder, because the server
	// makes the ones before an update or restore there.
	DeletedFolder string
	Deleted       Newest
	// LinkedFolder is the surviving target of a link in place of the standard folder, or the link itself
	// if the drive didn't answer and the target couldn't be checked.
	LinkedFolder string
	Linked       Newest
	checkedAt    time.Time
	KeyConfirmed bool
	// KeysFile is set if the current recovery key may not open all backups. It's in the data folder, and has the older ones.
	KeysFile string
}

// Newest is when each household's newest backup in a folder was made. Households without any are missing from At.
type Newest struct {
	At map[string]time.Time
	// HasOthers is whether the folder also has backups of households that weren't asked about.
	HasOthers bool
	// Unchecked are backup filenames that couldn't be verified in an otherwise readable folder.
	Unchecked []string
	// Err is why the folder couldn't be looked into. Its drive may not be connected.
	Err error
}

// CheckRemoval fails if cleaning up an updater folder could remove the chosen backup folder.
func CheckRemoval(ctx context.Context, dataDir, folder string) error {
	if _, err := os.Lstat(folder); errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	_, err := checkRemoval(ctx, dataDir, []string{folder})
	return err
}

func checkRemoval(ctx context.Context, dataDir string, deleted []string) (*Backups, error) {
	b := &Backups{dir: dataDir}
	if err := b.readSettings(&b.settings); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, fmt.Errorf("finding out where the backups are: %w", err)
	}
	folder := b.settings.Folder
	if folder == "" {
		return b, nil
	}
	ctx, cancel := context.WithTimeout(ctx, listTimeout)
	defer cancel()
	chosen, err := soon(ctx, &singleflight.Group{}, "chosen", func() (openedFolder, error) {
		info, err := os.Stat(folder)
		return openedFolder{info}, err
	})
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, fmt.Errorf("checking the backup folder %s before deleting anything: %w", folder, err)
	}
	for _, dir := range deleted {
		relative, relErr := filepath.Rel(dir, folder)
		isDeleted := relErr == nil && filepath.IsLocal(relative)
		if !isDeleted && err == nil {
			var walkErr error
			if isDeleted, walkErr = contains(dir, chosen.info); walkErr != nil {
				return nil, fmt.Errorf("finding out if the backups would be deleted: %w", walkErr)
			}
		}
		if isDeleted {
			return nil, fmt.Errorf("your backups are in %s, which would be deleted too; choose another backup folder first", folder)
		}
	}
	return b, nil
}

// AfterDeleting also works while the server is stopped or doesn't start. deleted are all folders that are to be deleted,
// also ones outside of dataDir. It fails if that would delete a folder that someone chose for backups.
func AfterDeleting(ctx context.Context, dataDir string, deleted, householdIDs []string) (Leftover, error) {
	b, err := checkRemoval(ctx, dataDir, deleted)
	if err != nil {
		return Leftover{}, err
	}
	left := Leftover{Folder: b.settings.Folder, DeletedFolder: b.standardFolder(), KeyConfirmed: b.settings.KeyConfirmed}
	if keys, err := readKeys(b.keysPath()); err == nil && len(keys.all) > 1 || err != nil && !errors.Is(err, fs.ErrNotExist) {
		left.KeysFile = b.keysPath()
	}

	left.checkedAt = time.Now()
	var slow singleflight.Group
	newestSoon := func(folder string, avoid []string) Newest {
		ctx, cancel := context.WithTimeout(ctx, listTimeout)
		defer cancel()
		newest, err := soon(ctx, &slow, folder, func() (Newest, error) {
			return newestIn(folder, householdIDs, left.checkedAt, avoid)
		})
		newest.Err = err
		return newest
	}
	// Windows reports directory junctions as irregular files.
	if info, err := os.Lstat(left.DeletedFolder); err == nil && info.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
		left.LinkedFolder, err = linkedBackupFolder(ctx, left.DeletedFolder, deleted)
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, context.DeadlineExceeded) {
			left.LinkedFolder, left.Linked.Err = left.DeletedFolder, err
		} else if err != nil {
			return Leftover{}, err
		}
	}
	if left.LinkedFolder != "" {
		if left.Linked.Err == nil {
			left.Linked = newestSoon(left.LinkedFolder, deleted)
		}
	} else {
		left.Deleted = newestSoon(left.DeletedFolder, nil)
		if errors.Is(left.Deleted.Err, fs.ErrNotExist) {
			left.Deleted.Err = nil
		}
	}
	if left.Folder == "" {
		return left, nil
	}

	ctx, cancel := context.WithTimeout(ctx, listTimeout)
	defer cancel()
	_, err = soon(ctx, &slow, "recognise", func() (struct{}, error) { return struct{}{}, recogniseFolder(left.Folder) })
	if err != nil {
		left.Kept.Err = err
		return left, nil
	}
	left.Kept = newestSoon(left.Folder, deleted)
	return left, nil
}

func linkedBackupFolder(ctx context.Context, link string, deleted []string) (string, error) {
	type destination struct {
		path string
		info fs.FileInfo
	}
	ctx, cancel := context.WithTimeout(ctx, listTimeout)
	defer cancel()
	target, err := soon(ctx, &singleflight.Group{}, "target", func() (destination, error) {
		path, err := filepath.EvalSymlinks(link)
		if err != nil {
			return destination{}, err
		}
		info, err := os.Stat(path)
		return destination{path, info}, err
	})
	if err != nil {
		return "", fmt.Errorf("checking where %s leads: %w", link, err)
	}
	for _, dir := range deleted {
		inside, err := contains(dir, target.info)
		if err != nil || inside {
			return "", err
		}
	}
	return target.path, nil
}

// NewestLost returns the most recent backup lost by a household without an equally recent copy elsewhere.
func (left Leftover) NewestLost() time.Time {
	var newest time.Time
	for id, at := range left.Deleted.At {
		if kept := left.Kept.At[id]; !kept.IsZero() && compareDates(at, kept, left.checkedAt) >= 0 {
			continue
		}
		if newest.IsZero() || compareDates(at, newest, left.checkedAt) < 0 {
			newest = at
		}
	}
	return newest
}

// openedFolder is a struct because soon can't return an interface that's nil.
type openedFolder struct{ info fs.FileInfo }

func newestIn(folder string, householdIDs []string, now time.Time, deleted []string) (Newest, error) {
	entries, err := os.ReadDir(folder)
	if err != nil {
		return Newest{}, err
	}
	newest := Newest{At: map[string]time.Time{}}
	for _, entry := range entries {
		if !isBackup(entry.Name()) {
			continue
		}
		usable, err := backupFile(filepath.Join(folder, entry.Name()), deleted)
		if err != nil {
			newest.Unchecked = append(newest.Unchecked, entry.Name())
			continue
		}
		if !usable {
			continue
		}
		known := false
		for _, id := range householdIDs {
			if at, _, ok := parseName(entry.Name(), id); ok {
				if previous, ok := newest.At[id]; !ok || compareDates(at, previous, now) < 0 {
					newest.At[id] = at
				}
				known = true
				break
			}
		}
		newest.HasOthers = newest.HasOthers || !known
	}
	return newest, nil
}

func backupFile(path string, deleted []string) (bool, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return false, err
	}
	if info.Mode()&(os.ModeSymlink|os.ModeIrregular) == 0 {
		return info.Mode().IsRegular(), nil
	}
	target, err := filepath.EvalSymlinks(path)
	if err != nil {
		return false, err
	}
	// An intermediate link could disappear even if the final file survives.
	direct, err := os.Readlink(path)
	if err != nil {
		return false, err
	}
	if !filepath.IsAbs(direct) {
		direct = filepath.Join(filepath.Dir(path), direct)
	}
	for part := direct; part != filepath.Dir(part); part = filepath.Dir(part) {
		entry, err := os.Lstat(part)
		if err != nil {
			return false, err
		}
		if entry.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
			return false, fmt.Errorf("can't verify all the links from %s to %s", path, target)
		}
	}
	info, err = os.Stat(target)
	if err != nil || !info.Mode().IsRegular() {
		return false, err
	}
	// A hard link outside a deleted folder still works. A symbolic link needs its target's directory too.
	parent, err := os.Stat(filepath.Dir(target))
	if err != nil {
		return false, err
	}
	for _, dir := range deleted {
		if inside, err := contains(dir, parent); err != nil || inside {
			return false, err
		}
	}
	return true, nil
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
