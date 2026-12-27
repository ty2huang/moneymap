package background

import (
	"context"
	"errors"
	"os"
	"path/filepath"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// appFolders are where the desktop app's web view keeps something.
func appFolders() ([]string, error) {
	var folders []string
	cache, cacheErr := os.UserCacheDir()
	if cacheErr == nil {
		folders = append(folders, filepath.Join(cache, edition.Current.AppID))
	}
	if data := os.Getenv("XDG_DATA_HOME"); filepath.IsAbs(data) {
		return append(folders, filepath.Join(data, edition.Current.AppID)), cacheErr
	}
	home, err := os.UserHomeDir()
	if err == nil {
		folders = append(folders, filepath.Join(home, ".local", "share", edition.Current.AppID))
	}
	return folders, errors.Join(cacheErr, err)
}

// deleteAppFolders returns what it couldn't delete.
func deleteAppFolders() (left []string) {
	folders, err := appFolders()
	if err != nil {
		left = append(left, err.Error())
	}
	for _, folder := range folders {
		if err := fileswap.RemoveAll(context.Background(), folder); err != nil {
			left = append(left, folder)
		}
	}
	return left
}
