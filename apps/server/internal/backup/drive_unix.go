//go:build unix

package backup

import (
	"errors"
	"os"
	"path/filepath"

	"golang.org/x/sys/unix"
)

// dontWait makes opening a pipe not wait for someone to write to it.
const dontWait = unix.O_NONBLOCK

func isDiskFull(err error) bool {
	return errors.Is(err, unix.ENOSPC) || errors.Is(err, unix.EDQUOT)
}

// isUnreachable is for a drive that's gone while its folder is still listed.
func isUnreachable(err error) bool {
	for _, gone := range []error{unix.EIO, unix.ENODEV, unix.ENOTCONN, unix.ESTALE, unix.EHOSTDOWN, unix.EHOSTUNREACH, unix.ETIMEDOUT} {
		if errors.Is(err, gone) {
			return true
		}
	}
	return false
}

func sameDrive(a, b string) (bool, error) {
	var first, second unix.Stat_t
	if err := unix.Stat(a, &first); err != nil {
		return false, err
	}
	if err := unix.Stat(b, &second); err != nil {
		return false, err
	}
	return first.Dev == second.Dev, nil
}

// isKnownToSync looks for the hidden folder that Dropbox keeps in the root of the one it syncs. Linux has no way to ask
// about others.
// https://help.dropbox.com/delete-restore/cache-folder
func isKnownToSync(path string) bool {
	path, err := filepath.EvalSymlinks(path)
	if err != nil {
		return false
	}
	for {
		if info, err := os.Stat(filepath.Join(path, ".dropbox.cache")); err == nil && info.IsDir() {
			return true
		}
		parent := filepath.Dir(path)
		if parent == path {
			return false
		}
		path = parent
	}
}
