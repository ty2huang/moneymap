package fileswap

import (
	"context"
	"os"

	"golang.org/x/sys/windows"
)

func renameDurably(ctx context.Context, from, to string) error {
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

// SyncFolder does nothing, because Windows has no documented way to do it. The best there is comes with syncing a file, which
// writes its metadata too: https://learn.microsoft.com/windows-hardware/drivers/ddi/ntifs/nf-ntifs-ntflushbuffersfileex
func SyncFolder(string) error { return nil }
