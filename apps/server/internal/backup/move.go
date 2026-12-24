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

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// moveBackups moves the household's backups out of the folder in use, and nothing else that's in it. leftIn is that folder
// if some couldn't be moved.
func (b *Backups) moveBackups(ctx context.Context, current settings, to string) (leftIn string) {
	household, paired := b.records.Household()
	from := b.folder(current)
	if !paired {
		return ""
	}
	backups, err := list(from, household.ID, b.now())
	if err == nil && len(backups) == 0 && current.Folder != "" {
		err = recogniseFolder(from)
	}
	if err != nil {
		slog.Warn("looking for backups to move", "error", err)
		if _, hasSome := current.latestOf(household.ID); !hasSome {
			return ""
		}
		return from
	}
	if len(backups) == 0 {
		return ""
	}
	if isSame, err := leadToSameFolder(from, to); err != nil {
		slog.Warn("comparing the old backup folder with the new one", "error", err)
		return from
	} else if isSame {
		return ""
	}
	for _, backup := range backups {
		if err := copyTo(ctx, backup.Path, filepath.Join(to, filepath.Base(backup.Path))); err != nil {
			slog.Warn("moving a backup", "error", err)
			leftIn = from
			continue
		}
		if err := fileswap.Remove(ctx, backup.Path); err != nil {
			slog.Warn("deleting a backup that was copied to the new folder", "error", err)
			leftIn = from
			if errors.Is(err, fs.ErrPermission) {
				// Each try takes a while, and the others would only end up in both folders.
				break
			}
		}
	}
	return leftIn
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

func copyTo(ctx context.Context, from, to string) error {
	source, err := openBackup(from)
	if err != nil {
		return err
	}
	return errors.Join(copyBackup(ctx, source, to), source.Close())
}

// openBackup only opens files. Other people may be able to change a backup folder: through a link that they put there, the
// server would copy one of its own files to where they can read it, and a pipe would make it wait forever.
func openBackup(path string) (*os.File, error) {
	file, err := os.OpenFile(path, os.O_RDONLY|dontWait, 0)
	if err != nil {
		return nil, err
	}
	opened, err := file.Stat()
	if err != nil {
		return nil, errors.Join(err, file.Close())
	}
	const notFiles = fs.ModeDir | fs.ModeSymlink | fs.ModeNamedPipe | fs.ModeSocket | fs.ModeDevice
	named, err := os.Lstat(path)
	if err == nil && (named.Mode()&notFiles != 0 || !os.SameFile(named, opened)) {
		err = fmt.Errorf("%s isn't a file", path)
	}
	if err != nil {
		return nil, errors.Join(err, file.Close())
	}
	return file, nil
}

func copyBackup(ctx context.Context, source io.Reader, to string) (err error) {
	if _, err := os.Lstat(to); err == nil {
		sum := sha256.New()
		if _, err := io.Copy(sum, reader{ctx, source}); err != nil {
			return err
		}
		return hasSum(ctx, to, sum.Sum(nil))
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
