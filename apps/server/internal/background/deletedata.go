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

// DeleteData has Uninstall delete the data folder too, which has the records.
type DeleteData struct {
	// Approve is called before anything changes, and with an error nothing does.
	Approve func(dataFolder string) error
	// CheckUnused fails if a server that isn't the installed one uses the folder. It's called once that one has stopped.
	CheckUnused func(dataFolder string) error
}

func (d DeleteData) approve(dataFolder string) error {
	if err := checkDeletable(dataFolder); err != nil {
		return err
	}
	return d.Approve(dataFolder)
}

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

func deletingFolder(dataFolder string) string { return dataFolder + ".deleting" }

// Undeleted is the folder with what's left of the data after a try to delete it that was cut off, or empty.
func Undeleted(dataFolder string) string {
	folder := deletingFolder(dataFolder)
	if _, err := os.Lstat(folder); errors.Is(err, fs.ErrNotExist) {
		return ""
	}
	return folder
}

// delete also finishes an earlier try that was cut off.
func (d DeleteData) delete(dataFolder string) error {
	ctx := context.Background()
	deleting := deletingFolder(dataFolder)
	if err := fileswap.RemoveAll(ctx, deleting); err != nil {
		return fmt.Errorf("deleting %s: %w", deleting, err)
	}
	if err := checkDeletable(dataFolder); err != nil {
		return err
	}
	if _, err := os.Lstat(dataFolder); errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err := d.CheckUnused(dataFolder); err != nil {
		return err
	}
	// Windows refuses this while a file in it is open. Without it, the recovery key could be deleted and the records not.
	if err := fileswap.Rename(ctx, dataFolder, deleting); err != nil {
		return fmt.Errorf("%s couldn't be deleted, so all of it is still there: %w", dataFolder, err)
	}
	if err := fileswap.RemoveAll(ctx, deleting); err != nil {
		return fmt.Errorf("some of %s couldn't be deleted, so try again: %w", deleting, err)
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
