package fileswap

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
)

func renameDurably(ctx context.Context, from, to string, _ bool) error {
	source, err := moveName(from)
	if err != nil {
		return err
	}
	target, err := moveName(to)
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

// MoveFileEx bypasses Go's handling of paths beyond MAX_PATH.
// https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-movefileexw
func moveName(path string) (*uint16, error) {
	path = filepath.FromSlash(path)
	if path == "" || strings.HasPrefix(path, `\\?\`) || strings.HasPrefix(path, `\\.\`) || strings.HasPrefix(path, `\??\`) {
		return windows.UTF16PtrFromString(path)
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	if len(absolute) < windows.MAX_PATH {
		return windows.UTF16PtrFromString(path)
	}
	return windows.UTF16PtrFromString(extendedPath(absolute))
}

func extendedPath(absolute string) string {
	if share, ok := strings.CutPrefix(absolute, `\\`); ok {
		return `\\?\UNC\` + share
	}
	return `\\?\` + absolute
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
