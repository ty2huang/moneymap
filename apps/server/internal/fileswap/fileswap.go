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

// RenameDurably is like Rename, but the new name also survives a power cut right after, as far as the drive allows. Use it
// before deleting the only other copy. After an error the file can have either name.
func RenameDurably(ctx context.Context, from, to string) error {
	return renameDurably(ctx, from, to)
}

// Write replaces a file with data, and only the server's own account can read it. After a power cut there is the whole
// new one, or the old one if this hadn't returned yet, as far as the drive allows. After an
// error it can be either.
func Write(ctx context.Context, path string, data []byte) error {
	return write(ctx, path, data, 0o600)
}

// WriteShared is like Write, but every account can read the file.
func WriteShared(ctx context.Context, path string, data []byte) error {
	return write(ctx, path, data, 0o644)
}

func write(ctx context.Context, path string, data []byte, mode os.FileMode) error {
	finished, err := writeBeside(path, data, mode)
	if err != nil {
		return err
	}
	if err := RenameDurably(ctx, finished, path); err != nil {
		if removeErr := os.Remove(finished); !errors.Is(removeErr, os.ErrNotExist) {
			err = errors.Join(err, removeErr)
		}
		return err
	}
	return nil
}

// Create is like Write, but fails with fs.ErrExist if there's a file already.
func Create(path string, data []byte) error {
	finished, err := writeBeside(path, data, 0o600)
	if err != nil {
		return err
	}
	return errors.Join(os.Link(finished, path), os.Remove(finished))
}

func writeBeside(path string, data []byte, mode os.FileMode) (name string, err error) {
	file, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".*.new")
	if err != nil {
		return "", err
	}
	_, err = file.Write(data)
	if err == nil {
		err = file.Sync()
	}
	if err := errors.Join(err, file.Close(), os.Chmod(file.Name(), mode)); err != nil {
		return "", errors.Join(err, os.Remove(file.Name()))
	}
	return file.Name(), nil
}

// Remove deletes a file, if there is one. It keeps trying for the same reasons as Rename.
func Remove(ctx context.Context, path string) error {
	if err := retry(ctx, func() error { return os.Remove(path) }); !os.IsNotExist(err) {
		return err
	}
	return nil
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
