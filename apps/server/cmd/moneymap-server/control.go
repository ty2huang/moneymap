package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"text/tabwriter"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

var controlUsage = inEdition(`moneymap-server status                          shows the pairing code, or how the server is doing

moneymap-server start                           starts the installed server again
moneymap-server stop                            stops the server until you start it or the computer restarts

moneymap-server update                          installs the newest version now

moneymap-server backup now                      makes a backup
moneymap-server backup list                     lists the backups
moneymap-server backup folder FOLDER            chooses where backups go, such as a folder on a USB drive
moneymap-server backup folder standard          makes them go beside the records again
moneymap-server backup schedule daily HOUR      backs up every day; HOUR is from 0 to 23
moneymap-server backup schedule DAY HOUR        backs up every week, such as on friday
moneymap-server backup key                      shows the recovery key, which opens your backups
moneymap-server backup restore FILE             replaces the household's records with the ones in a backup

moneymap-server recover                         lets an owner back in who lost all their devices

These ask the server that's already running. If it isn't the installed one, end the command with -data and its data
folder.
`)

// inEdition puts this edition's command in a text about moneymap-server.
func inEdition(text string) string {
	return strings.ReplaceAll(text, "moneymap-server", edition.Current.Command)
}

var errUsage = errors.New(inEdition("run \"moneymap-server backup\" to see the commands"))

// How long to wait for the cloud to send a pairing code.
const codeLimit = 20 * time.Second

type terminal struct {
	control.Client
	in *bufio.Reader
}

func controlCommand(args []string) error {
	if len(args) == 1 && args[0] == "start" {
		return startInstalled()
	}
	args, dataDir, err := takeDataDir(args)
	if err != nil {
		return err
	}
	if len(args) == 1 && args[0] == "backup" {
		fmt.Print(controlUsage)
		return nil
	}
	client, err := control.NewClient(dataDir)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	err = terminal{client, bufio.NewReader(os.Stdin)}.run(ctx, args)
	if errors.Is(err, control.ErrNotRunning) {
		if installed, folderErr := background.DataFolder(); folderErr == nil && dataDir == installed && background.InstalledState() == background.Stopped {
			return fmt.Errorf("%s is stopped; \"%s start\" starts it", edition.Current.Title, edition.Current.Command)
		}
		return fmt.Errorf("no %s is running with the data folder %s; \"%s install\" starts one", edition.Current.Title, dataDir, edition.Current.Command)
	}
	if text := problemTexts[control.ProblemOf(err)]; text != "" {
		return errors.New(inEdition(text))
	}
	if failed := (*connect.Error)(nil); errors.As(err, &failed) {
		return errors.New(failed.Message())
	}
	return err
}

var problemTexts = map[controlv1.Problem_Kind]string{
	controlv1.Problem_KIND_NOTHING_SAVED:      "There are no records to back up yet.",
	controlv1.Problem_KIND_NOT_PAIRED:         "This server isn't paired with a household yet. See \"moneymap-server status\".",
	controlv1.Problem_KIND_MOVING_OUT:         "The household is moving to another computer. Restore the backup there once that's done.",
	controlv1.Problem_KIND_BUSY:               "A backup, a restore or an update is running. Try again once it's done.",
	controlv1.Problem_KIND_FOLDER_MISSING:     "That folder isn't there. If it's on a USB or network drive, is that connected?",
	controlv1.Problem_KIND_FOLDER_NOT_ALLOWED: "The server isn't allowed to write to that folder.",
	controlv1.Problem_KIND_FOLDER_UNRECOGNISED: "The backup folder is there, but not the note that the server left in it. Its drive may not be connected.\n" +
		"If it's the right folder, choose it again with \"moneymap-server backup folder\".",
	controlv1.Problem_KIND_DISK_FULL:          "There isn't enough space left on the drive.",
	controlv1.Problem_KIND_BACKUP_MISSING:     "That backup isn't there.",
	controlv1.Problem_KIND_BACKUP_NOT_ALLOWED: "The server isn't allowed to read that file.",
	controlv1.Problem_KIND_BACKUP_DAMAGED:     "That file isn't a MoneyMap backup, or it's damaged.",
	controlv1.Problem_KIND_WRONG_KEY:          "That recovery key doesn't open this backup.",
	controlv1.Problem_KIND_BAD_KEY:            "That isn't a whole recovery key. It starts with AGE-SECRET-KEY-PQ-1.",
	controlv1.Problem_KIND_OTHER_HOUSEHOLD:    "That backup has another household's records.",
	controlv1.Problem_KIND_NEWER_VERSION:      "That backup was made by a newer MoneyMap Server. Update this one first.",
}

func takeDataDir(args []string) (rest []string, dataDir string, err error) {
	for i, arg := range args {
		if arg != "-data" {
			continue
		}
		if i != len(args)-2 {
			return nil, "", errors.New("-data and its folder go at the end")
		}
		return args[:i], args[i+1], nil
	}
	dataDir, err = background.DataFolder()
	return args, dataDir, err
}

func (t terminal) run(ctx context.Context, args []string) error {
	if len(args) == 1 && args[0] == "status" {
		return t.status(ctx)
	}
	if len(args) == 1 && args[0] == "update" {
		return t.update(ctx)
	}
	if len(args) == 1 && args[0] == "stop" {
		return t.stop(ctx)
	}
	if len(args) == 1 && args[0] == "recover" {
		return t.letOwnerIn(ctx)
	}
	if args[0] != "backup" {
		return errUsage
	}
	switch command, rest := args[1], args[2:]; {
	case command == "now" && len(rest) == 0:
		return t.backUpNow(ctx)
	case command == "list" && len(rest) == 0:
		return t.list(ctx)
	case command == "folder" && len(rest) == 1:
		return t.setFolder(ctx, rest[0])
	case command == "schedule" && len(rest) == 2:
		return t.setSchedule(ctx, rest[0], rest[1])
	case command == "key" && len(rest) == 0:
		return t.showKey(ctx)
	case command == "restore" && len(rest) == 1:
		return t.restore(ctx, rest[0])
	}
	return errUsage
}

func (t terminal) status(ctx context.Context) error {
	status, err := t.GetStatus(ctx, &controlv1.GetStatusRequest{})
	for deadline := time.Now().Add(codeLimit); err == nil && !status.GetPaired() && !status.GetMovingIn() && status.GetPairingCode() == "" && time.Now().Before(deadline); {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
		status, err = t.GetStatus(ctx, &controlv1.GetStatusRequest{})
	}
	if err != nil {
		return err
	}
	switch {
	case status.GetPaired() && (status.GetConnected() || status.GetWebOrigin() == ""):
		fmt.Println(edition.Current.Title, "is running and paired.")
	case status.GetPaired():
		fmt.Println(edition.Current.Title, "is paired, but can't reach MoneyMap's cloud right now, so people may not be able to connect.")
	case status.GetMoveCode() != "":
		fmt.Printf("Code: %s\n\nTo move your household to this computer, type this code on the Household page at %s.\n"+
			"Leave this computer and the old one on until that's done.\n", status.GetMoveCode(), status.GetWebOrigin())
		return nil
	case status.GetMovingIn():
		fmt.Println("A household is moving to this computer. Leave this one and the old one on until that's done.")
		return nil
	case status.GetPairingCode() == "":
		return errors.New("the server is running, but can't reach MoneyMap's cloud to get a pairing code; is this computer online?")
	default:
		fmt.Printf("Pairing code: %s\n\nOpen %s, sign in, choose \"Create a household\" and type this code.\n"+
			"To move a household here from another computer, type it on the Household page there instead.\n"+
			"Only use it yourself: whoever types it owns the household on this computer.\n", status.GetPairingCode(), status.GetWebOrigin())
		return nil
	}
	fmt.Println()
	if code := status.GetSecurityCode(); code != "" {
		fmt.Printf("Security code: %s\n", code)
	}
	printBackupStatus(status.GetBackup())
	printVersion(status)
	return nil
}

func (t terminal) letOwnerIn(ctx context.Context) error {
	started, err := t.StartOwnerRecovery(ctx, &controlv1.StartOwnerRecoveryRequest{})
	if err != nil {
		return err
	}
	fmt.Printf("Code: %s\n\nFor an owner who lost all their devices. Sign in to MoneyMap on a new one, choose \"I've lost all my other devices\" and\n"+
		"type this code there. Whoever types it gets in as that owner, so keep it to yourself. It works for %d minutes.\n\nWaiting…\n",
		started.GetCode(), int(started.GetLasts().AsDuration().Minutes()))
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
		now, err := t.GetOwnerRecovery(ctx, &controlv1.GetOwnerRecoveryRequest{})
		switch {
		case err != nil:
			return err
		case now.GetCode() != started.GetCode():
			return errors.New("the code no longer works; run this again for a new one")
		case now.GetRecovered() != "":
			fmt.Printf("%s is back in. Their old devices can't open the records any more.\n", now.GetRecovered())
			return nil
		}
	}
}

func (t terminal) stop(ctx context.Context) error {
	if _, err := t.Stop(ctx, &controlv1.StopRequest{}); err != nil {
		return err
	}
	if err := t.WaitUntilStopped(ctx); err != nil {
		return err
	}
	fmt.Println(edition.Current.Title, "is stopped, so nobody can open the household's records until it's started again.")
	return nil
}

func startInstalled() error {
	folder, err := background.DataFolder()
	if err != nil {
		return err
	}
	client, err := control.NewClient(folder)
	if err != nil {
		return err
	}
	if err := client.StartInstalled(context.Background()); err != nil {
		return err
	}
	fmt.Println(edition.Current.Title, "is running.")
	return nil
}

func printVersion(status *controlv1.GetStatusResponse) {
	update := status.GetUpdate()
	fmt.Printf("\nVersion %s", status.GetVersion())
	switch latest := update.GetLatestVersion(); {
	case update.GetState() == controlv1.UpdateState_UPDATE_STATE_FAILED:
		fmt.Printf(". Updating to %s didn't work: %s\nTo try again, run \"%s update\".\n", latest, update.GetProblem(), edition.Current.Command)
	case isUpdating(update) && latest == status.GetVersion():
		fmt.Println(", just installed, and still being checked")
	case isUpdating(update):
		fmt.Printf(", updating to %s now\n", latest)
	case latest == "":
		fmt.Println()
	case latest == status.GetVersion():
		fmt.Println(", which is the newest")
	default:
		fmt.Printf(". It updates to %s by itself once nobody is using it. To do that now, run \"%s update\".\n", latest, edition.Current.Command)
	}
}

func isUpdating(update *controlv1.UpdateStatus) bool {
	state := update.GetState()
	return state != controlv1.UpdateState_UPDATE_STATE_UNSPECIFIED && state != controlv1.UpdateState_UPDATE_STATE_FAILED
}

// An update has to finish downloading and starting, and going back takes as long again.
const updateLimit = time.Hour

func (t terminal) update(ctx context.Context) error {
	before, err := t.GetStatus(ctx, &controlv1.GetStatusRequest{})
	if err != nil {
		return err
	}
	response, err := t.UpdateNow(ctx, &controlv1.UpdateNowRequest{})
	if err != nil {
		return err
	}
	now, version := response.GetUpdate(), before.GetVersion()
	target := now.GetLatestVersion()
	switch {
	case now.GetState() == controlv1.UpdateState_UPDATE_STATE_FAILED:
	case target != version:
		fmt.Printf("Updating from %s to %s. This takes about a minute, and goes on if you close this.\n", version, target)
	case isUpdating(now):
		fmt.Printf("Version %s was just installed. Checking that it works.\n", version)
	default:
		fmt.Printf("Version %s is the newest.\n", version)
		return nil
	}
	for deadline := time.Now().Add(updateLimit); time.Now().Before(deadline); {
		if now.GetState() == controlv1.UpdateState_UPDATE_STATE_FAILED {
			return fmt.Errorf("the update didn't work, so this is still version %s: %s", version, now.GetProblem())
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
		// The server is gone for a while.
		status, err := t.GetStatus(ctx, &controlv1.GetStatusRequest{})
		if err != nil {
			continue
		}
		now, version = status.GetUpdate(), status.GetVersion()
		if now.GetState() != controlv1.UpdateState_UPDATE_STATE_UNSPECIFIED {
			continue
		}
		if version == before.GetVersion() && version != target {
			return errors.New(inEdition("the update couldn't be prepared; to try again, run \"moneymap-server update\""))
		}
		fmt.Printf("Updated to %s.\n", version)
		return nil
	}
	return errors.New(inEdition("the update hasn't finished; see \"moneymap-server status\""))
}

func printBackupStatus(b *controlv1.BackupStatus) {
	last := "none in this folder yet"
	if b.GetLastBackupAt() != nil {
		last = moment(b.GetLastBackupAt())
	}
	if file := b.GetLastFileAt(); file != nil && !file.AsTime().Equal(b.GetLastBackupAt().AsTime()) {
		last = moment(file) + "\n               nothing had changed by " + moment(b.GetLastBackupAt())
	}
	fmt.Printf("Backup folder: %s\nSchedule:      %s\nLast backup:   %s\n", b.GetFolder(), scheduleText(b.GetSchedule(), b.GetTimeZone()), last)
	if b.GetProblem() != nil {
		fmt.Println("\nThe latest backup didn't work.", inEdition(problemTexts[b.GetProblem().GetKind()]))
	}
	if b.GetOnSameDrive() {
		fmt.Println(inEdition("\nThe backups are on the same drive as the records. Unless their folder syncs to another place, losing the drive loses\n" +
			"both. Choose a folder on another drive, or one that syncs, with \"moneymap-server backup folder\"."))
	}
	if !b.GetRecoveryKeyConfirmed() {
		fmt.Println(inEdition("\nYou haven't saved your recovery key yet. Without it, the backups can't be opened on another computer. Run\n" +
			"\"moneymap-server backup key\"."))
	}
}

func moment(at *timestamppb.Timestamp) string {
	return momentAt(at.AsTime())
}

func scheduleText(s *controlv1.BackupSchedule, zone string) string {
	often := "every day"
	if s.GetWeekly() {
		often = "every " + time.Weekday(s.GetWeekday()).String()
	}
	text := often + " at " + time.Date(2000, 1, 1, int(s.GetHour()), 0, 0, 0, time.UTC).Format("3 PM")
	if zone != "" {
		text += " (" + zone + " time)"
	}
	return text
}

func (t terminal) backUpNow(ctx context.Context) error {
	response, err := t.BackUpNow(ctx, &controlv1.BackUpNowRequest{})
	if err != nil {
		return err
	}
	if response.GetUnchanged() {
		fmt.Printf("Nothing has changed since the last backup, from %s, so there's no new one.\n", moment(response.GetBackup().GetLastFileAt()))
		return nil
	}
	fmt.Printf("Backed up to %s\n", response.GetBackup().GetFolder())
	return nil
}

func (t terminal) list(ctx context.Context) error {
	response, err := t.ListBackups(ctx, &controlv1.ListBackupsRequest{})
	if err != nil {
		return err
	}
	if len(response.GetBackups()) == 0 {
		fmt.Println("There are no backups yet.")
		return nil
	}
	table := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	for _, b := range response.GetBackups() {
		_, _ = fmt.Fprintf(table, "%s\t%s\t%s\t%s\n", moment(b.GetMadeAt()), reasonText(b), sizeText(b.GetSizeBytes()), b.GetPath())
	}
	return table.Flush()
}

func reasonText(b *controlv1.Backup) string {
	switch {
	case b.GetBeforeRestore():
		return "before a restore"
	case b.GetBeforeUpdate():
		return "before an update"
	}
	return ""
}

func sizeText(bytes uint64) string {
	if bytes < 1e6 {
		return fmt.Sprintf("%.0f KB", math.Ceil(float64(bytes)/1e3))
	}
	return fmt.Sprintf("%.1f MB", float64(bytes)/1e6)
}

func (t terminal) setFolder(ctx context.Context, folder string) error {
	if folder == "standard" {
		folder = ""
	} else {
		var err error
		if folder, err = filepath.Abs(folder); err != nil {
			return err
		}
	}
	response, err := t.SetBackupFolder(ctx, &controlv1.SetBackupFolderRequest{Folder: folder})
	if err != nil {
		return err
	}
	printBackupStatus(response.GetBackup())
	leftIn := response.GetBackupsLeftIn()
	if moved := response.GetBackupsMoved(); moved > 0 && leftIn == "" {
		fmt.Printf("Earlier backups moved there: %d\n", moved)
	}
	if leftIn != "" {
		fmt.Printf("Some earlier backups couldn't be moved, and are still in %s\n", leftIn)
	}
	return nil
}

func (t terminal) setSchedule(ctx context.Context, day, hour string) error {
	at, err := strconv.ParseUint(hour, 10, 32)
	if err != nil {
		return errors.New("the hour is a number from 0 to 23, such as 3 for 3 AM")
	}
	schedule := &controlv1.BackupSchedule{Hour: uint32(at)}
	if !strings.EqualFold(day, "daily") {
		weekday, ok := weekdayNamed(day)
		if !ok {
			return fmt.Errorf("%q isn't \"daily\" or a day of the week", day)
		}
		schedule.Weekly, schedule.Weekday = true, uint32(weekday)
	}
	response, err := t.SetBackupSchedule(ctx, &controlv1.SetBackupScheduleRequest{Schedule: schedule})
	if err != nil {
		return err
	}
	fmt.Println("Backing up", scheduleText(response.GetBackup().GetSchedule(), response.GetBackup().GetTimeZone()))
	return nil
}

func weekdayNamed(name string) (time.Weekday, bool) {
	for day := time.Sunday; day <= time.Saturday; day++ {
		if strings.EqualFold(day.String(), name) {
			return day, true
		}
	}
	return 0, false
}

func (t terminal) showKey(ctx context.Context) error {
	response, err := t.GetRecoveryKey(ctx, &controlv1.GetRecoveryKeyRequest{})
	if err != nil {
		return err
	}
	fmt.Printf("%s\n\nKeep a copy somewhere other than this computer, such as in a password manager. If this computer is lost, your\n"+
		"backups can only be opened with it. Whoever has both the key and a backup can read your records.\n\n", response.GetRecoveryKey())
	saved, err := t.confirm("Have you saved it?")
	if err != nil || !saved {
		return err
	}
	_, err = t.ConfirmRecoveryKey(ctx, &controlv1.ConfirmRecoveryKeyRequest{})
	return err
}

func (t terminal) restore(ctx context.Context, file string) error {
	path, err := filepath.Abs(file)
	if err != nil {
		return err
	}
	key := ""
	found, err := t.InspectBackup(ctx, &controlv1.InspectBackupRequest{Path: path})
	why := map[controlv1.Problem_Kind]string{
		controlv1.Problem_KIND_WRONG_KEY:       "This backup was made with another recovery key.",
		controlv1.Problem_KIND_OTHER_HOUSEHOLD: "This backup has another household's records. To use them here, you need its recovery key.",
	}[control.ProblemOf(err)]
	if why != "" {
		if key, err = t.ask(why + " Type or paste that key: "); err != nil {
			return err
		}
		found, err = t.InspectBackup(ctx, &controlv1.InspectBackupRequest{Path: path, RecoveryKey: key})
	}
	if err != nil {
		return err
	}
	fmt.Printf("This backup has %d accounts and %d transactions.\n", found.GetAccounts(), found.GetTransactions())
	if found.GetLastChangeAt() != nil {
		fmt.Printf("The last change in it is from %s.\n", moment(found.GetLastChangeAt()))
	}
	if found.GetOtherHousehold() {
		fmt.Printf("They're another household's. Yours keeps its members, roles and recovery key, but gets the backup's main currency (%s).\n", found.GetCurrency())
	}
	sure, err := t.confirm("Replace the household's records with these? The server first backs up any that it has now.")
	if err != nil || !sure {
		return err
	}
	if _, err := t.RestoreBackup(ctx, &controlv1.RestoreBackupRequest{Path: path, RecoveryKey: key}); err != nil {
		return err
	}
	fmt.Println("Restored. Open apps load the restored records by themselves.")
	return nil
}

func (t terminal) confirm(question string) (bool, error) {
	answer, err := t.ask(question + " (y/N) ")
	return strings.EqualFold(answer, "y") || strings.EqualFold(answer, "yes"), err
}

func (t terminal) ask(question string) (string, error) {
	fmt.Print(question)
	answer, err := t.in.ReadString('\n')
	if err != nil && answer == "" {
		return "", errors.New("this needs an answer")
	}
	return strings.TrimSpace(answer), nil
}
