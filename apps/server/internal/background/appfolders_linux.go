package background

import (
	"context"
	"os"
	"path/filepath"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// deleteAppFolders deletes what the desktop app's web view keeps, and returns what it couldn't delete.
func deleteAppFolders() (left []string) {
	var parents []string
	if cache, err := os.UserCacheDir(); err == nil {
		parents = append(parents, cache)
	}
	if data := os.Getenv("XDG_DATA_HOME"); filepath.IsAbs(data) {
		parents = append(parents, data)
	} else if home, err := os.UserHomeDir(); err == nil {
		parents = append(parents, filepath.Join(home, ".local", "share"))
	}
	for _, parent := range parents {
		folder := filepath.Join(parent, edition.Current.AppID)
		if err := fileswap.RemoveAll(context.Background(), folder); err != nil {
			left = append(left, folder)
		}
	}
	return left
}
