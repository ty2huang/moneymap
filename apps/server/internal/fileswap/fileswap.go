// Package fileswap puts finished files in place.
package fileswap

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"time"
)

const (
	tries = 40
	wait  = 250 * time.Millisecond
)

// Rename moves from to to, replacing any file there. It keeps trying for a few seconds, because Windows refuses while
// an antivirus scan has the new file open, or just after a program running from the old one has exited.
func Rename(ctx context.Context, from, to string) error {
	return retry(ctx, func() error { return os.Rename(from, to) })
}

// Write replaces a file with data, and only the server's own account can read it. After a power cut there is either the
// old file or the whole new one.
func Write(ctx context.Context, path string, data []byte) (err error) {
	file, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".*.new")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = os.Remove(file.Name())
		}
	}()
	if _, err := file.Write(data); err != nil {
		return errors.Join(err, file.Close())
	}
	if err := errors.Join(file.Sync(), file.Close()); err != nil {
		return err
	}
	return Rename(ctx, file.Name(), path)
}

// RemoveAll deletes a folder and everything in it. It keeps trying for the same reasons as Rename.
func RemoveAll(ctx context.Context, path string) error {
	return retry(ctx, func() error { return os.RemoveAll(path) })
}

func retry(ctx context.Context, do func() error) error {
	for try := 1; ; try++ {
		err := do()
		if err == nil || os.IsNotExist(err) || try == tries {
			return err
		}
		select {
		case <-ctx.Done():
			return err
		case <-time.After(wait):
		}
	}
}
