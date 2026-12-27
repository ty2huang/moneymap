package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/home"
)

var (
	errOnlyShown  = errors.New("nothing was changed, because of --dry-run")
	errNotDeleted = errors.New("nothing was changed")
	errChanged    = errors.New("the records or the backup folder have changed since you were asked, so try again")
)

type uninstallOptions struct {
	deleteData, dryRun, yes bool
	plan                    string
}

func parseUninstall(args []string) (uninstallOptions, error) {
	var o uninstallOptions
	flags := flag.NewFlagSet("moneymap-server uninstall", flag.ExitOnError)
	flags.Usage = func() {
		fmt.Fprint(flags.Output(), inEdition("moneymap-server uninstall [options]   removes the server, and keeps the records\n\nOptions:\n"))
		flags.PrintDefaults()
	}
	flags.BoolVar(&o.deleteData, "delete-data", false, "also delete the records and everything else that the server and its desktop app keep on this computer")
	flags.BoolVar(&o.dryRun, "dry-run", false, "only show what --delete-data would delete")
	flags.BoolVar(&o.yes, "yes", false, "show it, and delete it without asking")
	flags.StringVar(&o.plan, "plan", "", "`FILE` where --dry-run saves what it showed; with the same one, --yes only goes on if that hasn't changed")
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
	if err != nil {
		return err
	}
	if !o.deleteData {
		return background.Uninstall(nil)
	}
	d := &deletion{uninstallOptions: o, in: bufio.NewReader(os.Stdin)}
	err = background.Uninstall(&background.DeleteData{Approve: d.approve, Recheck: d.recheck})
	if errors.Is(err, errOnlyShown) {
		return nil
	}
	return err
}

func checkUnused(dataFolder string) error {
	controls, err := control.Listen(dataFolder)
	if err != nil {
		return err
	}
	return controls.Close()
}

// deletion asks once, and then makes sure that it still deletes what was shown.
type deletion struct {
	uninstallOptions
	in       *bufio.Reader
	approved plan
}

// plan is what someone approves, without what changes by itself, such as when the last backup was made.
type plan struct {
	Households              []string
	BackupFolder            string
	IsMovingOut, IsMovingIn bool
}

func (p plan) isSame(other plan) bool {
	return p.BackupFolder == other.BackupFolder && slices.Equal(p.Households, other.Households) &&
		p.IsMovingOut == other.IsMovingOut && p.IsMovingIn == other.IsMovingIn
}

func look(folders background.Folders) (plan, home.Stored, backup.Leftover, error) {
	stored, err := home.ReadStored(folders.Data)
	if err != nil {
		return plan{}, home.Stored{}, backup.Leftover{}, err
	}
	var ids []string
	for _, household := range stored.Households {
		ids = append(ids, household.ID)
	}
	slices.Sort(ids)
	left, err := backup.AfterDeleting(context.Background(), folders.Data, folders.All(), ids)
	return plan{ids, left.Folder, stored.IsMovingOut, stored.IsMovingIn}, stored, left, err
}

func (d *deletion) approve(folders background.Folders) error {
	found, stored, left, err := look(folders)
	if err != nil {
		return err
	}
	fmt.Println(deletionText(folders, stored, left))
	if undeleted := background.Undeleted(folders.Data); undeleted != "" {
		fmt.Printf("\nDeleting records didn't finish before. What's left of them, in %s, is deleted too.\n", undeleted)
	}
	d.approved = found
	if d.dryRun {
		if err := d.savePlan(); err != nil {
			return err
		}
		return errOnlyShown
	}
	if d.yes {
		return d.checkPlan()
	}
	answer, err := terminal{in: d.in}.ask("\nTo uninstall and delete all of this, type \"delete\": ")
	if err != nil {
		return errors.Join(errNotDeleted, err)
	}
	if !strings.EqualFold(answer, "delete") {
		return errNotDeleted
	}
	// Someone may first do what the text suggests, such as choosing another backup folder.
	if now, _, _, err := look(folders); err != nil {
		return err
	} else if !now.isSame(d.approved) {
		return errChanged
	}
	return nil
}

func (d *deletion) recheck(folders background.Folders) error {
	found, _, _, err := look(folders)
	if err != nil {
		return err
	}
	if !found.isSame(d.approved) {
		return errChanged
	}
	if _, err := os.Lstat(folders.Data); errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return checkUnused(folders.Data)
}

func (d *deletion) savePlan() error {
	if d.plan == "" {
		return nil
	}
	data, err := json.Marshal(d.approved)
	if err != nil {
		return err
	}
	return os.WriteFile(d.plan, data, 0o600)
}

func (d *deletion) checkPlan() error {
	if d.plan == "" {
		return nil
	}
	data, err := os.ReadFile(d.plan)
	if err != nil {
		return err
	}
	var shown plan
	if err := json.Unmarshal(data, &shown); err != nil {
		return err
	}
	if !shown.isSame(d.approved) {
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
	if len(stored.Households) == 0 {
		what := "It doesn't have any household's records."
		if stored.IsMovingIn {
			what = "A household is still moving to this computer, and what has arrived is deleted too."
		}
		parts := []string{fmt.Sprintf("This deletes %s. %s%s", folders.Data, what, app)}
		staysSome := left.Folder != "" && (left.Kept.HasOthers || left.Kept.Err != nil)
		if staysSome {
			parts = append(parts, fmt.Sprintf("Backups in %s stay.", left.Folder))
		}
		if left.Deleted.HasOthers {
			parts = append(parts, otherDeletedText(left))
		}
		if staysSome || left.Deleted.HasOthers {
			parts = append(parts, keyText(left))
		}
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
	if left.Folder == "" {
		parts = append(parts, deletedBackupsText(stored.Households, left))
	} else {
		parts = append(parts, keptBackupsText(stored.Households, left))
		if text := newerDeletedText(stored.Households, left); text != "" {
			parts = append(parts, text)
		}
		if left.Kept.Err != nil || len(left.Kept.At) > 0 || len(left.Deleted.At) > 0 {
			parts = append(parts, keyText(left))
		}
	}
	if left.Deleted.HasOthers {
		parts = append(parts, otherDeletedText(left))
	}
	parts = append(parts, "The household itself stays in the web app until an owner deletes it there.")
	return strings.Join(parts, "\n\n")
}

func deletedBackupsText(households []home.StoredHousehold, left backup.Leftover) string {
	switch {
	case left.Deleted.Err != nil:
		return "The backups in it couldn't be looked at."
	case len(left.Deleted.At) == 0:
		return "There's no backup, so you couldn't get them back."
	}
	return lastBackupsText(households, left.Deleted.At) +
		"\nBackups are deleted too, because they're in the same folder. To keep them, choose another backup folder first."
}

func keptBackupsText(households []home.StoredHousehold, left backup.Leftover) string {
	switch {
	case left.Kept.Err != nil:
		return fmt.Sprintf("Your backups in %s stay, but they can't be checked now. Is its drive connected?", left.Folder)
	case len(left.Kept.At) == 0:
		return fmt.Sprintf("There's no backup in %s.", left.Folder)
	}
	return lastBackupsText(households, left.Kept.At) + fmt.Sprintf("\nBackups in %s stay.", left.Folder)
}

// newerDeletedText is empty unless a household loses its newest backup.
func newerDeletedText(households []home.StoredHousehold, left backup.Leftover) string {
	if left.Deleted.Err != nil {
		return fmt.Sprintf("The backups in %s couldn't be looked at, and are deleted.", left.DeletedFolder)
	}
	newest := time.Time{}
	for _, household := range households {
		if at := left.Deleted.At[household.ID]; at.After(left.Kept.At[household.ID]) && at.After(newest) {
			newest = at
		}
	}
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

func lastBackupsText(households []home.StoredHousehold, newest map[string]time.Time) string {
	if len(households) == 1 {
		return fmt.Sprintf("The last backup is from %s.", momentAt(newest[households[0].ID]))
	}
	text := "Their last backups:"
	for _, household := range households {
		last := "none"
		if at, ok := newest[household.ID]; ok {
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
