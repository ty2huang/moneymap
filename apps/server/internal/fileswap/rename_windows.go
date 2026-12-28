package fileswap

import (
	"context"
	"errors"
	"os"

	"golang.org/x/sys/windows"
)

func renameDurably(ctx context.Context, from, to string, _ bool) error {
	source, err := windows.UTF16PtrFromString(from)
	if err != nil {
		return err
	}
	target, err := windows.UTF16PtrFromString(to)
	if err != nil {
		return err
	}
	return retry(ctx, func() error {
		err := windows.MoveFileEx(source, target, windows.MOVEFILE_REPLACE_EXISTING|windows.MOVEFILE_WRITE_THROUGH)
		if err != nil {
			return &os.LinkError{Op: "rename", Old: from, New: to, Err: err}
		}
		return nil
	})
}

func syncFile(ctx context.Context, path string, _ bool) error {
	// Windows only syncs a file that's open for writing. That writes its metadata too, and there's no documented way to sync
	// the folder: https://learn.microsoft.com/windows-hardware/drivers/ddi/ntifs/nf-ntifs-ntflushbuffersfileex
	var file *os.File
	var err error
	if busy := retry(ctx, func() error {
		file, err = os.OpenFile(path, os.O_RDWR, 0)
		if errors.Is(err, windows.ERROR_SHARING_VIOLATION) {
			return err
		}
		return nil
	}); busy != nil {
		return busy
	}
	if err != nil {
		return err
	}
	return errors.Join(file.Sync(), file.Close())
}
