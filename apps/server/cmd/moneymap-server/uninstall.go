package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/home"
)

var (
	errOnlyShown  = errors.New("nothing was changed, because of --dry-run")
	errNotDeleted = errors.New("nothing was changed")
	errChanged    = errors.New("what would be deleted or how you can recover it has changed, so review it again")
)

type uninstallOptions struct {
	deleteData, dryRun, yes bool
	plan                    string
}

func parseUninstall(args []string) (uninstallOptions, error) {
	var o uninstallOptions
	flags := flag.NewFlagSet("moneymap-server uninstall", flag.ContinueOnError)
	flags.Usage = func() {
		fmt.Fprint(flags.Output(), inEdition("moneymap-server uninstall [options]   removes the server, and keeps the records\n\nOptions:\n"))
		flags.PrintDefaults()
	}
	flags.BoolVar(&o.deleteData, "delete-data", false, "also delete the records and everything else that the server and its desktop app keep on this computer")
	flags.BoolVar(&o.dryRun, "dry-run", false, "only show what --delete-data would delete")
	flags.BoolVar(&o.yes, "yes", false, "show it, and delete it without asking")
	flags.Func("plan", "new `FILE` where --dry-run saves what it showed; with the same one, --yes only goes on if that hasn't changed", func(file string) error {
		if strings.TrimSpace(file) == "" {
			return errors.New("--plan needs a file name")
		}
		o.plan = file
		return nil
	})
	if err := flags.Parse(args); err != nil {
		return uninstallOptions{}, err
	}
	if flags.NArg() > 0 {
		return uninstallOptions{}, fmt.Errorf("unknown option %q", flags.Arg(0))
	}
	if (o.dryRun || o.yes) && !o.deleteData {
		return uninstallOptions{}, errors.New("--dry-run and --yes need --delete-data")
	}
	if o.plan != "" && o.dryRun == o.yes {
		return uninstallOptions{}, errors.New("--plan needs either --dry-run or --yes")
	}
	return o, nil
}

func uninstall(args []string) error {
	o, err := parseUninstall(args)
	if errors.Is(err, flag.ErrHelp) {
		return nil
	}
	if err != nil {
		return err
	}
	options := background.UninstallOptions{CheckUpdater: backup.CheckRemoval}
	if o.deleteData {
		d := &deletion{uninstallOptions: o, in: bufio.NewReader(os.Stdin)}
		options.DeleteData = &background.DeleteData{Approve: d.approve, Listen: control.Listen, Recheck: d.recheck}
	}
	err = background.Uninstall(options)
	if errors.Is(err, errOnlyShown) {
		return nil
	}
	return err
}

// deletion asks once, and then makes sure that it still deletes what was shown.
type deletion struct {
	uninstallOptions
	in       *bufio.Reader
	approved []byte
}

// Closing SQLite can change the databases' modification times without changing which households are there.
type plan struct {
	Folders                 []string
	Undeleted               string
	Households              []string
	IsMovingOut, IsMovingIn bool
	BackupFolder, KeysFile  string
	KeyConfirmed            bool
	Kept, Deleted, Linked   backupStatus
	LinkedFolder            string
	NewestLost              time.Time
}

type backupStatus struct {
	At                    map[string]time.Time
	HasOthers, Unreadable bool
	Unchecked             []string
}

func statusOf(newest backup.Newest) backupStatus {
	return backupStatus{newest.At, newest.HasOthers, newest.Err != nil, newest.Unchecked}
}

func look(folders background.Folders) ([]byte, string, error) {
	stored, err := home.ReadStored(folders.Data)
	if err != nil {
		return nil, "", err
	}
	var ids []string
	for _, household := range stored.Households {
		ids = append(ids, household.ID)
	}
	slices.Sort(ids)
	all := folders.All()
	left, err := backup.AfterDeleting(context.Background(), folders.Data, all, ids)
	if err != nil {
		return nil, "", err
	}
	p := plan{
		Folders: all, Undeleted: background.Undeleted(folders.Data), Households: ids,
		IsMovingOut: stored.IsMovingOut, IsMovingIn: stored.IsMovingIn,
		BackupFolder: left.Folder, KeysFile: left.KeysFile, KeyConfirmed: left.KeyConfirmed,
		Kept: statusOf(left.Kept), Deleted: statusOf(left.Deleted),
		Linked: statusOf(left.Linked), LinkedFolder: left.LinkedFolder, NewestLost: left.NewestLost(),
	}
	text := deletionText(folders, stored, left)
	if p.Undeleted != "" {
		text += fmt.Sprintf("\n\nDeleting records didn't finish before. What's left of them, in %s, is deleted too.", p.Undeleted)
	}
	data, err := json.Marshal(p)
	return data, text, err
}

func (d *deletion) approve(folders background.Folders) error {
	found, text, err := look(folders)
	if err != nil {
		return err
	}
	fmt.Println(text)
	d.approved = found
	if d.dryRun {
		if d.plan != "" {
			if err := fileswap.Create(d.plan, found); err != nil {
				return err
			}
		}
		return errOnlyShown
	}
	if d.yes {
		if d.plan == "" {
			return nil
		}
		shown, err := os.ReadFile(d.plan)
		if err != nil {
			return err
		}
		if !bytes.Equal(shown, found) {
			return errChanged
		}
		return nil
	}
	answer, err := terminal{in: d.in}.ask("\nTo uninstall and delete all of this, type \"delete\": ")
	if err != nil {
		return errors.Join(errNotDeleted, err)
	}
	if !strings.EqualFold(answer, "delete") {
		return errNotDeleted
	}
	// Someone may first do what the text suggests, such as choosing another backup folder.
	return d.recheck(folders)
}

func (d *deletion) recheck(folders background.Folders) error {
	found, _, err := look(folders)
	if err != nil {
		return err
	}
	if !bytes.Equal(found, d.approved) {
		return errChanged
	}
	return nil
}

// deletionText is also what the uninstaller for Windows shows.
func deletionText(folders background.Folders, stored home.Stored, left backup.Leftover) string {
	app := ""
	if len(folders.App) > 0 {
		app = " The desktop app's settings are deleted too"
		if runtime.GOOS == "windows" {
			app += ", for everyone who used it on this computer"
		}
		app += "."
	}
	if left.LinkedFolder != "" {
		app += " The link to the standard backup folder is removed."
	}
	if len(stored.Households) == 0 {
		what := "It doesn't have any household's records."
		if stored.IsMovingIn {
			what = "A household is still moving to this computer, and what has arrived is deleted too."
		}
		parts := []string{fmt.Sprintf("This deletes %s. %s%s", folders.Data, what, app)}
		if left.LinkedFolder != "" {
			parts = append(parts, linkedBackupsText(nil, left))
		}
		if left.Kept.Err != nil {
			parts = append(parts, keptBackupsText(nil, left))
		} else if left.Kept.HasOthers {
			parts = append(parts, fmt.Sprintf("Backups in %s stay.", left.Folder))
		}
		if left.Deleted.Err != nil {
			parts = append(parts, newerDeletedText(left))
		}
		if left.Deleted.HasOthers {
			parts = append(parts, otherDeletedText(left))
		}
		parts = appendBackupWarnings(parts, left)
		return strings.Join(parts, "\n\n")
	}
	records := "your household's records"
	if count := len(stored.Households); count > 1 {
		records = fmt.Sprintf("the records of %d households", count)
	}
	parts := []string{fmt.Sprintf("This deletes %s and everything in it: %s, the recovery key and any backups. It can't be undone.%s", folders.Data, records, app)}
	if stored.IsMovingOut {
		parts = append(parts, "Your household is still moving to another computer, so its records may not all be there yet.")
	}
	if stored.IsMovingIn {
		parts = append(parts, "A household is still moving to this computer, and what has arrived is deleted too.")
	}
	if left.LinkedFolder != "" {
		parts = append(parts, linkedBackupsText(stored.Households, left))
	} else if left.Folder == "" {
		parts = append(parts, deletedBackupsText(stored.Households, left))
	}
	if left.Folder != "" {
		parts = append(parts, keptBackupsText(stored.Households, left))
		if text := newerDeletedText(left); text != "" {
			parts = append(parts, text)
		}
	}
	if left.Deleted.HasOthers {
		parts = append(parts, otherDeletedText(left))
	}
	parts = appendBackupWarnings(parts, left)
	parts = append(parts, "The household itself stays in the web app until an owner deletes it there.")
	return strings.Join(parts, "\n\n")
}

func appendBackupWarnings(parts []string, left backup.Leftover) []string {
	if len(left.Deleted.Unchecked) > 0 {
		parts = append(parts, fmt.Sprintf("Some files in %s couldn't be checked. They're deleted too, so copy anything you need first.", left.DeletedFolder))
	}
	if len(left.Kept.Unchecked) > 0 {
		parts = append(parts, fmt.Sprintf("Some files in %s couldn't be checked. Make sure your backups there will still open.", left.Folder))
	}
	if len(left.Linked.Unchecked) > 0 {
		parts = append(parts, fmt.Sprintf("Some files in %s couldn't be checked. Make sure your backups there will still open.", left.LinkedFolder))
	}
	if needsKeyWarning(left) {
		parts = append(parts, keyText(left))
	}
	return parts
}

func needsKeyWarning(left backup.Leftover) bool {
	if len(left.Deleted.Unchecked)+len(left.Kept.Unchecked)+len(left.Linked.Unchecked) > 0 {
		return true
	}
	return left.Linked.Err != nil || left.Linked.HasOthers || len(left.Linked.At) > 0 ||
		left.Deleted.HasOthers || left.Deleted.Err != nil || left.Kept.HasOthers || left.Kept.Err != nil ||
		len(left.Kept.At) > 0 || len(left.Deleted.At) > 0 && (left.Folder != "" || left.KeysFile != "")
}

func linkedBackupsText(households []home.StoredHousehold, left backup.Leftover) string {
	if left.LinkedFolder == left.DeletedFolder {
		return fmt.Sprintf("The backup location linked from %s can't be checked now. Backups on a disconnected drive stay.", left.LinkedFolder)
	}
	if left.Linked.Err != nil {
		return fmt.Sprintf("Backups in %s stay, but they can't be checked now.", left.LinkedFolder)
	}
	text := fmt.Sprintf("Backups in %s stay.", left.LinkedFolder)
	if len(households) > 0 {
		if len(left.Linked.At) == 0 {
			if len(left.Linked.Unchecked) > 0 {
				return text
			}
			return text + " There are none for the households here."
		}
		text += "\n" + lastBackupsText(households, left.Linked)
	}
	return text
}

func deletedBackupsText(households []home.StoredHousehold, left backup.Leftover) string {
	switch {
	case left.Deleted.Err != nil:
		return "The backups in it couldn't be looked at."
	case len(left.Deleted.At) == 0 && len(left.Deleted.Unchecked) > 0:
		return "No backup could be confirmed."
	case len(left.Deleted.At) == 0:
		return "There's no backup, so you couldn't get them back."
	}
	return lastBackupsText(households, left.Deleted) +
		"\nBackups are deleted too, because they're in the same folder. To keep them, choose another backup folder first."
}

func keptBackupsText(households []home.StoredHousehold, left backup.Leftover) string {
	switch {
	case left.Kept.Err != nil:
		return fmt.Sprintf("Your backups in %s stay, but they can't be checked now. Is its drive connected?", left.Folder)
	case len(left.Kept.At) == 0 && len(left.Kept.Unchecked) > 0:
		return fmt.Sprintf("No backup could be confirmed in %s.", left.Folder)
	case len(left.Kept.At) == 0 && left.Kept.HasOthers:
		return fmt.Sprintf("Backups in %s stay, but none are for the households here.", left.Folder)
	case len(left.Kept.At) == 0:
		return fmt.Sprintf("There's no backup in %s.", left.Folder)
	}
	return lastBackupsText(households, left.Kept) + fmt.Sprintf("\nBackups in %s stay.", left.Folder)
}

// newerDeletedText is empty unless a household loses its newest backup.
func newerDeletedText(left backup.Leftover) string {
	if left.Deleted.Err != nil {
		return fmt.Sprintf("The backups in %s couldn't be looked at, and are deleted.", left.DeletedFolder)
	}
	newest := left.NewestLost()
	if newest.IsZero() {
		return ""
	}
	backups := "Newer backups"
	if len(left.Kept.At) == 0 {
		backups = "Backups"
	}
	return fmt.Sprintf("%s in %s are deleted, the last one from %s. To keep them, copy them somewhere else first.",
		backups, left.DeletedFolder, momentAt(newest))
}

func otherDeletedText(left backup.Leftover) string {
	return fmt.Sprintf("%s also has backups of a household whose records aren't here. They're deleted, so copy them somewhere else first if you need them.", left.DeletedFolder)
}

func lastBackupsText(households []home.StoredHousehold, newest backup.Newest) string {
	checked := ""
	if len(newest.Unchecked) > 0 {
		checked = " confirmed"
	}
	if len(households) == 1 {
		return fmt.Sprintf("The last%s backup is from %s.", checked, momentAt(newest.At[households[0].ID]))
	}
	text := "Their last" + checked + " backups:"
	for _, household := range households {
		last := "none"
		if at, ok := newest.At[household.ID]; ok {
			last = momentAt(at)
		}
		text += fmt.Sprintf("\n- Household last used on %s: %s", household.LastUsed.Local().Format("January 2, 2006"), last)
	}
	return text
}

func keyText(left backup.Leftover) string {
	switch {
	case left.KeysFile != "":
		return fmt.Sprintf("Backups only open with the recovery key they were made with. This server may have had more than one, so copy %s somewhere safe first.", left.KeysFile)
	case left.KeyConfirmed:
		return "Backups only open with your recovery key, so make sure that you still have your copy."
	}
	return fmt.Sprintf("Backups only open with your recovery key, which you haven't saved yet. Save it first, in %s's app or with \"%s backup key\".",
		edition.Current.Title, edition.Current.Command)
}

func momentAt(at time.Time) string {
	return at.Local().Format("Monday, January 2, 2006 at 3:04 PM MST")
}
