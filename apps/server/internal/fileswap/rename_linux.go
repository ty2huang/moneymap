package fileswap

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"golang.org/x/sys/unix"
)

func renameDurably(ctx context.Context, from, to string) error {
	if err := Rename(ctx, from, to); err != nil {
		return err
	}
	if err := syncFolder(filepath.Dir(to)); err != nil {
		return fmt.Errorf("%w: %w", ErrNotDurable, err)
	}
	return nil
}

func syncFolder(path string) error {
	folder, err := os.Open(path)
	if err != nil {
		return err
	}
	err = folder.Sync()
	// Some network drives can't do this.
	if errors.Is(err, unix.EINVAL) || errors.Is(err, errors.ErrUnsupported) {
		err = nil
	}
	return errors.Join(err, folder.Close())
}

func syncFile(_ context.Context, path string) error {
	// O_NONBLOCK is in case someone put a pipe there. Network drives (SMB) ignore a sync of a file that isn't open for
	// writing: https://github.com/torvalds/linux/blob/v6.12/fs/smb/client/file.c
	file, err := os.OpenFile(path, os.O_RDWR|unix.O_NONBLOCK, 0)
	if errors.Is(err, os.ErrPermission) {
		file, err = os.OpenFile(path, os.O_RDONLY|unix.O_NONBLOCK, 0)
	}
	if err != nil {
		return err
	}
	return errors.Join(file.Sync(), file.Close(), syncFolder(filepath.Dir(path)))
}
