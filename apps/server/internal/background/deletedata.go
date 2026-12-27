package background

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// ApproveDeleting decides whether Uninstall also deletes the data folder, which has the records. It's called before
// anything changes, and with an error nothing does.
type ApproveDeleting func(dataFolder string) error

// checkDeletable refuses a link, because deleting one would leave the records where it leads.
func checkDeletable(dataFolder string) error {
	info, err := os.Lstat(dataFolder)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("%s leads to another folder; uninstall without deleting the data, and then delete that folder yourself", dataFolder)
	}
	return nil
}

func deleteData(dataFolder string) error {
	if err := checkDeletable(dataFolder); err != nil {
		return err
	}
	if err := fileswap.RemoveAll(context.Background(), dataFolder); err != nil {
		return fmt.Errorf("some of %s couldn't be deleted, so try again: %w", dataFolder, err)
	}
	return nil
}

// printDeleted also names the folders that the desktop app left and that couldn't be deleted, such as while it's open.
func printDeleted(dataFolder string, left []string) {
	fmt.Printf("%s is uninstalled, and %s is deleted.\n", edition.Current.Title, dataFolder)
	for _, folder := range left {
		fmt.Printf("The desktop app's own folder couldn't be deleted, because the app may be open: %s\n", folder)
	}
}
