package background

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"os"
	"runtime"
	"slices"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/updater"
)

// Folders are all the ones that Uninstall deletes with the data.
type Folders struct {
	// Data has the records.
	Data string
	// App are the desktop app's own, without ones that aren't there.
	App []string
	// Updater is set on Windows, where the updater's files are outside Data.
	Updater string
	appErr  error
}

func foldersWith(dataFolder, updater string) Folders {
	candidates, err := appFolders()
	folders := Folders{Data: dataFolder, Updater: updater, appErr: err}
	for _, folder := range candidates {
		if _, err := os.Lstat(folder); err == nil {
			folders.App = append(folders.App, folder)
		} else if !errors.Is(err, fs.ErrNotExist) {
			folders.appErr = errors.Join(folders.appErr, err)
		}
	}
	slices.Sort(folders.App)
	folders.App = slices.Compact(folders.App)
	return folders
}

func (f Folders) All() []string {
	all := []string{f.Data, deletingFolder(f.Data)}
	if f.Updater != "" {
		all = append(all, f.Updater)
	}
	return append(all, f.App...)
}

// check refuses what can't be deleted without leaving the records or losing something that isn't MoneyMap's.
func (f Folders) check() error {
	if f.appErr != nil {
		return fmt.Errorf("finding the desktop app's folders: %w", f.appErr)
	}
	if err := checkNotLink(f.Data); err != nil {
		return err
	}
	for _, path := range f.App {
		info, err := os.Lstat(path)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		if info.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
			return fmt.Errorf("%s is a link. Move the linked desktop data back here before trying again", path)
		}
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
		return fmt.Errorf("%s isn't a regular directory. Move the link or file aside before trying again", dataFolder)
	}
	return nil
}

type UninstallOptions struct {
	// With nil DeleteData, Uninstall keeps the records and the desktop app's folders.
	DeleteData *DeleteData
	// CheckUpdater protects chosen backups in the updater's folder when keeping the records.
	// Without it the folder stays. When deleting the records, Approve and Recheck cover that folder too.
	CheckUpdater func(ctx context.Context, data, folder string) error
}

// DeleteData has Uninstall delete the data folder and the desktop app's folders too.
type DeleteData struct {
	// Approve is called before anything changes, and with an error nothing does.
	Approve func(Folders) error
	// Listen reserves the data folder just as starting the server does, until it's renamed.
	Listen func(string) (net.Listener, error)
	// Recheck is called once the server has stopped, and with an error nothing is deleted. Until then, someone could still
	// change what Approve looked at.
	Recheck func(Folders) error
}

func (d DeleteData) approve(folders Folders) error {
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

func (d DeleteData) delete(f Folders) error {
	if err := d.deleteRecords(f); err != nil {
		return err
	}
	var left error
	for _, folder := range f.App {
		if err := deleteAppFolder(folder); err != nil {
			left = errors.Join(left, fmt.Errorf("deleting %s: %w", folder, err))
		}
	}
	if left != nil {
		return fmt.Errorf("the records were deleted, but some desktop settings remain. Close the desktop app and try again: %w", left)
	}
	return nil
}

func (d DeleteData) deleteRecords(f Folders) error {
	stopped := func(err error) error {
		return fmt.Errorf("%s is stopped and won't start again, but nothing was deleted: %w", edition.Current.Title, err)
	}
	if err := f.check(); err != nil {
		return stopped(err)
	}
	_, err := os.Lstat(f.Data)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return stopped(err)
	}
	exists := err == nil
	var listener net.Listener
	if exists {
		listener, err = d.Listen(f.Data)
		if err != nil {
			return stopped(err)
		}
		defer func() { _ = listener.Close() }()
	}
	if err := d.Recheck(f); err != nil {
		return stopped(err)
	}
	if err := f.check(); err != nil {
		return stopped(err)
	}
	ctx := context.Background()
	if f.Updater != "" {
		if err := fileswap.RemoveAll(ctx, f.Updater); err != nil {
			return err
		}
	}
	deleting := deletingFolder(f.Data)
	if err := fileswap.RemoveAll(ctx, deleting); err != nil {
		return fmt.Errorf("deleting %s: %w", deleting, err)
	}
	if !exists {
		return nil
	}
	// Windows refuses this while a file in it is open. Without it, the recovery key could be deleted and the records not.
	if err := fileswap.Rename(ctx, f.Data, deleting); err != nil {
		return fmt.Errorf("%s couldn't be deleted, so all of it is still there: %w", f.Data, err)
	}
	if socket, ok := listener.(*net.UnixListener); ok {
		// The socket moved too. Closing it mustn't unlink a new server's socket at the old path.
		socket.SetUnlinkOnClose(false)
	}
	if err := checkNoMounts(deleting); err != nil {
		return err
	}
	if err := fileswap.RemoveAll(ctx, deleting); err != nil {
		return fmt.Errorf("some of %s couldn't be deleted, so try again: %w", deleting, err)
	}
	return nil
}

func checkUpdateFolders(data, folder string) error {
	if err := checkNotLink(data); err != nil {
		return err
	}
	for _, path := range []string{folder, UpdateInbox(data)} {
		if err := checkNotLink(path); err != nil {
			return err
		}
		if err := checkNoMounts(path); err != nil {
			return err
		}
	}
	return nil
}

// An idle updater can stay on a linked or mounted drive. An unfinished update would resume on reinstall.
func checkUpdaterUninstall(data, folder string) (keepReason string, err error) {
	// Only the Linux user install accepts links. The Windows uninstaller runs as administrator.
	folderErr := checkUpdateFolders(data, folder)
	if folderErr == nil || runtime.GOOS != "linux" {
		return "", folderErr
	}
	u := updater.Updater{Dir: folder, Inbox: updater.Inbox{Root: data, Path: inboxName}}
	pending, err := u.HasWork()
	if err != nil {
		return "", fmt.Errorf("checking for pending updates: %w", errors.Join(err, folderErr))
	}
	if pending {
		return "", fmt.Errorf("can't safely cancel a pending update: %w", folderErr)
	}
	return folderErr.Error(), nil
}

func (o UninstallOptions) removeUpdaterFiles(data, folder string) error {
	keepReason, err := checkUpdaterUninstall(data, folder)
	if err != nil {
		return err
	}
	if keepReason != "" {
		fmt.Fprintf(os.Stderr, "Keeping %s and %s: %s\n", folder, UpdateInbox(data), keepReason)
		return nil
	}
	if err := updater.Discard(folder, UpdateInbox(data)); err != nil {
		return err
	}
	if o.CheckUpdater == nil {
		return nil
	}
	ctx := context.Background()
	if err := o.CheckUpdater(ctx, data, folder); err != nil {
		fmt.Fprintf(os.Stderr, "Keeping %s: %v\n", folder, err)
		return nil
	}
	return fileswap.RemoveAll(ctx, folder)
}

func printDeleted(dataFolder string) {
	fmt.Printf("%s is uninstalled, and %s is deleted.\n", edition.Current.Title, dataFolder)
}
