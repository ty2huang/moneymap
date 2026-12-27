package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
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
)

type uninstallOptions struct {
	deleteData, dryRun, yes bool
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
	flags.BoolVar(&o.yes, "yes", false, "delete the data without asking")
	if err := flags.Parse(args); err != nil {
		return uninstallOptions{}, err
	}
	if flags.NArg() > 0 {
		return uninstallOptions{}, fmt.Errorf("unknown option %q", flags.Arg(0))
	}
	if (o.dryRun || o.yes) && !o.deleteData {
		return uninstallOptions{}, errors.New("--dry-run and --yes need --delete-data")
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
	err = background.Uninstall(&background.DeleteData{
		Approve:     func(dataFolder string) error { return o.approve(dataFolder, bufio.NewReader(os.Stdin)) },
		CheckUnused: checkUnused,
	})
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

func (o uninstallOptions) approve(dataFolder string, in *bufio.Reader) error {
	stored, err := home.ReadStored(dataFolder)
	if err != nil {
		return err
	}
	var ids []string
	for _, household := range stored.Households {
		ids = append(ids, household.ID)
	}
	left, err := backup.AfterDeleting(context.Background(), dataFolder, ids)
	if err != nil {
		return err
	}
	if o.yes && !o.dryRun {
		return nil
	}
	fmt.Println(deletionText(dataFolder, stored, left))
	if undeleted := background.Undeleted(dataFolder); undeleted != "" {
		fmt.Printf("\nDeleting records didn't finish before. What's left of them, in %s, is deleted too.\n", undeleted)
	}
	if o.dryRun {
		return errOnlyShown
	}
	answer, err := terminal{in: in}.ask("\nTo uninstall and delete all of this, type \"delete\": ")
	if err != nil {
		return errors.Join(errNotDeleted, err)
	}
	if !strings.EqualFold(answer, "delete") {
		return errNotDeleted
	}
	return nil
}

// deletionText is also what the uninstaller for Windows shows.
func deletionText(dataFolder string, stored home.Stored, left backup.Leftover) string {
	if stored.IsMovingIn && len(stored.Households) == 0 {
		return fmt.Sprintf("This deletes %s. A household is still moving to this computer, and what has arrived is deleted too.", dataFolder)
	}
	if len(stored.Households) == 0 {
		return fmt.Sprintf("This deletes %s. It doesn't have any household's records.", dataFolder)
	}
	records := "your household's records"
	if count := len(stored.Households); count > 1 {
		records = fmt.Sprintf("the records of %d households", count)
	}
	parts := []string{fmt.Sprintf("This deletes %s and everything in it: %s, the recovery key and any backups. It can't be undone.", dataFolder, records)}
	if stored.IsMovingOut {
		parts = append(parts, "Your household is still moving to another computer, so its records may not all be there yet.")
	}
	if stored.IsMovingIn {
		parts = append(parts, "A household is still moving to this computer, and what has arrived is deleted too.")
	}
	parts = append(parts, backupText(stored.Households, left))
	if left.Folder != "" && (left.FolderErr != nil || len(left.Newest) > 0) {
		parts = append(parts, keyText(left.KeyConfirmed))
	}
	parts = append(parts, "The household itself stays in the web app until an owner deletes it there.")
	return strings.Join(parts, "\n\n")
}

func backupText(households []home.StoredHousehold, left backup.Leftover) string {
	switch {
	case left.FolderErr != nil && left.Folder != "":
		return fmt.Sprintf("Your backups in %s stay, but they can't be checked now. Is its drive connected?", left.Folder)
	case left.FolderErr != nil:
		return "The backups in it couldn't be looked at."
	case len(left.Newest) == 0 && left.Folder != "":
		return fmt.Sprintf("There's no backup in %s.", left.Folder)
	case len(left.Newest) == 0:
		return "There's no backup, so you couldn't get them back."
	}
	var text string
	if len(households) == 1 {
		text = fmt.Sprintf("The last backup is from %s.", momentAt(left.Newest[households[0].ID]))
	} else {
		text = "Their last backups:"
		for _, household := range households {
			last := "none"
			if at, ok := left.Newest[household.ID]; ok {
				last = momentAt(at)
			}
			text += fmt.Sprintf("\n- Household last used on %s: %s", household.LastUsed.Local().Format("January 2, 2006"), last)
		}
	}
	if left.Folder == "" {
		return text + "\nBackups are deleted too, because they're in the same folder. To keep them, choose another backup folder first."
	}
	return text + fmt.Sprintf("\nBackups in %s stay.", left.Folder)
}

func keyText(isConfirmed bool) string {
	if isConfirmed {
		return "They only open with your recovery key, so make sure that you still have your copy."
	}
	return fmt.Sprintf("They only open with your recovery key, which you haven't saved yet. Save it first, in %s's app or with \"%s backup key\".",
		edition.Current.Title, edition.Current.Command)
}

func momentAt(at time.Time) string {
	return at.Local().Format("Monday, January 2, 2006 at 3:04 PM MST")
}
