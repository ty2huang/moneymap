package background

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/registry"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// deleteAppFolders deletes the desktop app's settings and what its web view keeps, for everyone who used it on this
// computer. It returns what it couldn't delete.
func deleteAppFolders() (left []string) {
	profiles, err := profileFolders()
	if err != nil {
		slog.Warn("looking for the desktop app's folders", "error", err)
	}
	for _, profile := range profiles {
		left = append(left, deleteAppFoldersIn(profile)...)
	}
	return left
}

func deleteAppFoldersIn(profile string) (left []string) {
	// People can put links in their own folders, through which an administrator would delete something elsewhere. A Root
	// doesn't follow those out of the profile.
	root, err := os.OpenRoot(profile)
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			slog.Warn("looking for the desktop app's folders", "error", err)
		}
		return nil
	}
	defer func() { _ = root.Close() }()
	for _, parent := range []string{"Local", "Roaming"} {
		folder := filepath.Join("AppData", parent, edition.Current.Title)
		if err := fileswap.RemoveAllIn(context.Background(), root, folder); err != nil {
			left = append(left, filepath.Join(profile, folder))
		}
	}
	return left
}

func profileFolders() ([]string, error) {
	const list = `SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList`
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, list, registry.ENUMERATE_SUB_KEYS)
	if err != nil {
		return nil, err
	}
	defer func() { _ = key.Close() }()
	accounts, err := key.ReadSubKeyNames(-1)
	if err != nil {
		return nil, err
	}
	var folders []string
	for _, account := range accounts {
		folder, err := profileFolder(list + `\` + account)
		if err != nil {
			slog.Warn("finding a person's folder", "error", err)
			continue
		}
		folders = append(folders, folder)
	}
	return folders, nil
}

func profileFolder(path string) (string, error) {
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, path, registry.QUERY_VALUE)
	if err != nil {
		return "", err
	}
	defer func() { _ = key.Close() }()
	folder, _, err := key.GetStringValue("ProfileImagePath")
	if err != nil {
		return "", err
	}
	return registry.ExpandString(folder)
}
