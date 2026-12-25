package backup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// Long enough for a slow drive. Moving holds up backups, restores and stopping the server.
const (
	copyLimit   = 10 * time.Minute
	findLimit   = 2 * time.Minute
	deleteLimit = time.Minute
)

// copyBackups copies the household's backups from the folder in use to another one, and nothing else that's in it. copied
// are the originals, which are for deleteAll once the server uses the other folder. leftIn is the folder in use if some
// couldn't be copied.
func (b *Backups) copyBackups(ctx context.Context, current settings, to string) (copied []string, leftIn string) {
	household, paired := b.records.Household()
	if !paired {
		return nil, ""
	}
	from := b.folder(current)
	backups, err := list(from, household.ID, b.now())
	if err == nil && len(backups) == 0 && current.Folder != "" {
		err = recogniseFolder(from)
	}
	if err != nil {
		slog.Warn("looking for backups to move", "error", err)
		if _, hasSome := current.latestOf(household.ID); hasSome || current.HadBackupsOf == household.ID {
			return nil, from
		}
		return nil, ""
	}
	if len(backups) == 0 {
		return nil, ""
	}
	isSame, err := leadToSameFolder(from, to)
	if err != nil {
		slog.Warn("comparing the old backup folder with the new one", "error", err)
		return nil, from
	}
	if isSame {
		return nil, ""
	}
	ctx, stop := context.WithTimeout(ctx, copyLimit)
	defer stop()
	for _, backup := range backups {
		if err := copyTo(ctx, backup, to); err != nil {
			slog.Warn("copying a backup to the new folder", "error", err)
			leftIn = from
			continue
		}
		copied = append(copied, backup.Path)
	}
	return copied, leftIn
}

func deleteAll(ctx context.Context, paths []string) (isDone bool) {
	ctx, stop := context.WithTimeout(ctx, deleteLimit)
	defer stop()
	isDone = true
	for _, path := range paths {
		if ctx.Err() != nil {
			return false
		}
		if err := fileswap.Remove(ctx, path); err != nil {
			slog.Warn("deleting a backup that was copied to the new folder", "error", err)
			isDone = false
			if errors.Is(err, fs.ErrPermission) {
				// Each try takes a while, and the others in the folder won't work either.
				break
			}
		}
	}
	return isDone
}

// leadToSameFolder also notices a folder that's reached in two ways that the system can't tell, such as directly and over
// the network. Moving a backup between those would delete it.
func leadToSameFolder(from, to string) (bool, error) {
	probe, err := os.CreateTemp(to, "moneymap-*.new")
	if err != nil {
		return false, err
	}
	_, err = os.Lstat(filepath.Join(from, filepath.Base(probe.Name())))
	isSame := err == nil
	if errors.Is(err, fs.ErrNotExist) {
		err = nil
	}
	return isSame, errors.Join(err, probe.Close(), os.Remove(probe.Name()))
}

func copyTo(ctx context.Context, backup Backup, folder string) error {
	source, err := openBackup(backup.Path)
	if err != nil {
		return err
	}
	to := filepath.Join(folder, filepath.Base(backup.Path))
	return errors.Join(copyBackup(ctx, source, to, backup.MadeAt), source.Close())
}

const notFiles = fs.ModeDir | fs.ModeSymlink | fs.ModeNamedPipe | fs.ModeSocket | fs.ModeDevice

// openFile only opens files and links to them. Other people may be able to change a backup folder, and a pipe that they put
// there would make the server wait forever.
func openFile(path string) (*os.File, error) {
	file, err := os.OpenFile(path, os.O_RDONLY|dontWait, 0)
	if err != nil {
		return nil, err
	}
	opened, err := file.Stat()
	if err == nil && opened.Mode()&notFiles != 0 {
		err = &Error{Damaged, fmt.Errorf("%s isn't a file", path)}
	}
	if err != nil {
		return nil, errors.Join(err, file.Close())
	}
	return file, nil
}

// openBackup is openFile without links. Through one that other people put there, the server would copy one of its own files
// to where they can read it.
func openBackup(path string) (*os.File, error) {
	file, err := openFile(path)
	if err != nil {
		return nil, err
	}
	opened, err := file.Stat()
	if err != nil {
		return nil, errors.Join(err, file.Close())
	}
	named, err := os.Lstat(path)
	if err == nil && (named.Mode()&notFiles != 0 || !os.SameFile(named, opened)) {
		err = fmt.Errorf("%s isn't a file", path)
	}
	if err != nil {
		return nil, errors.Join(err, file.Close())
	}
	return file, nil
}

func copyBackup(ctx context.Context, source io.ReadSeeker, to string, madeAt time.Time) (err error) {
	if _, err := os.Lstat(to); err == nil {
		sum := sha256.New()
		if _, err := io.Copy(sum, reader{ctx, source}); err != nil {
			return err
		}
		if err := hasSum(ctx, to, sum.Sum(nil)); err != nil {
			return err
		}
		err := fileswap.Sync(ctx, to)
		if errors.Is(err, fs.ErrPermission) && os.Chmod(to, 0o600) == nil {
			err = fileswap.Sync(ctx, to)
		}
		if !errors.Is(err, fs.ErrPermission) {
			return err
		}
		// It's someone else's. The server can still replace it if the folder allows that.
		if _, err := source.Seek(0, io.SeekStart); err != nil {
			return err
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	partial := to + partialExtension
	if err := fileswap.Remove(ctx, partial); err != nil {
		return err
	}
	file, err := os.OpenFile(partial, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, fileswap.Remove(ctx, partial))
		}
	}()
	sum := sha256.New()
	_, err = io.Copy(io.MultiWriter(file, sum), reader{ctx, source})
	if err == nil {
		err = file.Sync()
	}
	if err := errors.Join(err, file.Close()); err != nil {
		return err
	}
	if err := hasSum(ctx, partial, sum.Sum(nil)); err != nil {
		return err
	}
	// People look for a backup by its date. Some network drives don't let the server set that, which is no reason to stop.
	if err := os.Chtimes(partial, time.Time{}, madeAt); err != nil {
		slog.Warn("setting the date of a moved backup", "error", err)
	}
	return fileswap.RenameDurably(ctx, partial, to)
}

func hasSum(ctx context.Context, path string, want []byte) error {
	file, err := openBackup(path)
	if err != nil {
		return err
	}
	defer func() { _ = file.Close() }()
	sum := sha256.New()
	if _, err := io.Copy(sum, reader{ctx, file}); err != nil {
		return err
	}
	if !bytes.Equal(sum.Sum(nil), want) {
		return fmt.Errorf("%s is different from the original", path)
	}
	return nil
}
