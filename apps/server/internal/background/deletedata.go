package background

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// Folders are all the ones that Uninstall deletes with the data.
type Folders struct {
	// Data has the records.
	Data string
	// App are the desktop app's own, without ones that aren't there.
	App []string
}

func foldersWith(dataFolder string) Folders {
	folders := Folders{Data: dataFolder}
	// deleteAppFolders reports what can't be found.
	candidates, _ := appFolders()
	for _, folder := range candidates {
		if _, err := os.Lstat(folder); err == nil {
			folders.App = append(folders.App, folder)
		}
	}
	return folders
}

func (f Folders) All() []string { return append([]string{f.Data, deletingFolder(f.Data)}, f.App...) }

// check refuses what can't be deleted without leaving the records or losing something that isn't MoneyMap's.
func (f Folders) check() error {
	if err := checkNotLink(f.Data); err != nil {
		return err
	}
	for _, folder := range f.All() {
		if err := checkNoMounts(folder); err != nil {
			return err
		}
	}
	return nil
}

// checkNotLink refuses a link, because deleting one would leave the records where it leads.
func checkNotLink(dataFolder string) error {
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

// DeleteData has Uninstall delete the data folder and the desktop app's folders too.
type DeleteData struct {
	// Approve is called before anything changes, and with an error nothing does.
	Approve func(Folders) error
	// Recheck is called once the server has stopped, and with an error nothing is deleted. Until then, someone could still
	// change what Approve looked at.
	Recheck func(Folders) error
}

func (d DeleteData) approve(dataFolder string) error {
	folders := foldersWith(dataFolder)
	if err := folders.check(); err != nil {
		return err
	}
	return d.Approve(folders)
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

// delete also finishes an earlier try that was cut off. It leaves the desktop app's folders to deleteAppFolders.
func (d DeleteData) delete(dataFolder string) error {
	ctx := context.Background()
	folders := foldersWith(dataFolder)
	err := folders.check()
	if err == nil {
		err = d.Recheck(folders)
	}
	if err != nil {
		return fmt.Errorf("%s is stopped and won't start again, but nothing was deleted: %w", edition.Current.Title, err)
	}
	deleting := deletingFolder(dataFolder)
	if err := fileswap.RemoveAll(ctx, deleting); err != nil {
		return fmt.Errorf("deleting %s: %w", deleting, err)
	}
	if _, err := os.Lstat(dataFolder); errors.Is(err, fs.ErrNotExist) {
		return nil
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

// printDeleted has what couldn't be found or deleted go to stderr, from where the uninstaller for Windows shows it.
func printDeleted(dataFolder string, left []string, err error) {
	fmt.Printf("%s is uninstalled, and %s is deleted.\n", edition.Current.Title, dataFolder)
	if len(left) > 0 {
		fmt.Fprintf(os.Stderr, "Some of what the desktop app keeps couldn't be deleted, because the app may be open. You can delete it yourself:\n%s\n",
			strings.Join(left, "\n"))
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "The desktop app's settings may not all be deleted: %v\n", err)
	}
}
