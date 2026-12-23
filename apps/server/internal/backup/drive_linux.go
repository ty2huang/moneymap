package backup

import (
	"errors"

	"golang.org/x/sys/unix"
)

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
