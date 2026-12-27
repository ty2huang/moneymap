package background

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/registry"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// appFolder is in a person's own folder. It has the desktop app's settings and what its web view keeps. Windows can keep
// AppData\Roaming on another computer, but not AppData\Local.
var appFolder = filepath.Join("AppData", "Local", edition.Current.Title)

// appFolders are the ones of everyone who has signed in to this computer.
func appFolders() ([]string, error) {
	profiles, err := profileFolders()
	var folders []string
	for _, profile := range profiles {
		folders = append(folders, filepath.Join(profile, appFolder))
	}
	return folders, err
}

// deleteAppFolders returns the folders that it couldn't delete, and why it couldn't look for all of them.
func deleteAppFolders() (left []string, err error) {
	profiles, err := profileFolders()
	for _, profile := range profiles {
		if _, err := os.Lstat(filepath.Join(profile, appFolder)); errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err := deleteAppFolderIn(profile); err != nil {
			left = append(left, filepath.Join(profile, appFolder))
		}
	}
	return left, err
}

func deleteAppFolderIn(profile string) error {
	// People can put links in their own folders, through which an administrator would delete something elsewhere. A Root
	// doesn't follow those out of the profile.
	root, err := os.OpenRoot(profile)
	if err != nil {
		return err
	}
	defer func() { _ = root.Close() }()
	return fileswap.RemoveAllIn(context.Background(), root, appFolder)
}

// profileFolders are those it can find, also with an error.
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
	var problems error
	for _, account := range accounts {
		folder, err := profileFolder(list + `\` + account)
		if errors.Is(err, registry.ErrNotExist) {
			continue
		}
		if err != nil {
			problems = errors.Join(problems, fmt.Errorf("finding the folder of %s: %w", account, err))
			continue
		}
		folders = append(folders, folder)
	}
	return folders, problems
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
