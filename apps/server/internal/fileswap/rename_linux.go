package fileswap

import (
	"os"
	"path/filepath"
)

func renameDurably(from, to string) error {
	if err := os.Rename(from, to); err != nil {
		return err
	}
	folder, err := os.Open(filepath.Dir(to))
	if err != nil {
		return err
	}
	// Some network drives can't do this.
	_ = folder.Sync()
	return folder.Close()
}
