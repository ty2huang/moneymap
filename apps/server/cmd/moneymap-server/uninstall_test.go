package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/home"
)

func TestDeletesDataOnlyWhenTold(t *testing.T) {
	for _, args := range [][]string{nil, {}} {
		if o, err := parseUninstall(args); err != nil || o.deleteData {
			t.Errorf("%q: %+v, %v", args, o, err)
		}
	}
	for _, args := range [][]string{{"--yes"}, {"--dry-run"}, {"delete-data"}, {"--delete-data=false", "--yes"}, {"--delete-data", "--plan", "file"}} {
		if o, err := parseUninstall(args); err == nil {
			t.Errorf("%q is accepted: %+v", args, o)
		}
	}
	if o, err := parseUninstall([]string{"--delete-data", "--yes"}); err != nil || o != (uninstallOptions{deleteData: true, yes: true}) {
		t.Errorf("got %+v, %v", o, err)
	}
	for _, args := range [][]string{{"--yes", "--plan", ""}, {"--dry-run", "--plan="}, {"--yes", "--plan= "}} {
		if _, err := parseUninstall(append([]string{"--delete-data"}, args...)); err == nil {
			t.Errorf("accepted an empty plan with %q", args)
		}
	}
}

func TestDeletingNeedsTheTypedWord(t *testing.T) {
	dir := t.TempDir()
	approve := func(o uninstallOptions, typed string) error {
		return (&deletion{uninstallOptions: o, in: bufio.NewReader(strings.NewReader(typed))}).approve(background.Folders{Data: dir})
	}
	for _, typed := range []string{"", "\n", "y\n", "yes\n", "delete it\n"} {
		if err := approve(uninstallOptions{deleteData: true}, typed); !errors.Is(err, errNotDeleted) {
			t.Errorf("%q: %v", typed, err)
		}
	}
	if err := approve(uninstallOptions{deleteData: true}, "delete\n"); err != nil {
		t.Error(err)
	}
	if err := approve(uninstallOptions{deleteData: true, yes: true}, ""); err != nil {
		t.Error(err)
	}
	if err := approve(uninstallOptions{deleteData: true, yes: true, dryRun: true}, "delete\n"); !errors.Is(err, errOnlyShown) {
		t.Errorf("a dry run ended with %v", err)
	}
	// Not even without questions.
	if err := os.WriteFile(filepath.Join(dir, "backup-settings.json"), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := approve(uninstallOptions{deleteData: true, yes: true}, ""); err == nil {
		t.Error("it deletes without knowing where the backups are")
	}
}

func TestDeletesOnlyWhatWasShown(t *testing.T) {
	folders := background.Folders{Data: t.TempDir()}
	file := filepath.Join(t.TempDir(), "plan.json")
	run := func(o uninstallOptions) (*deletion, error) {
		o.deleteData, o.plan = true, file
		d := &deletion{uninstallOptions: o}
		return d, d.approve(folders)
	}
	if _, err := run(uninstallOptions{yes: true}); err == nil {
		t.Error("it deletes although nothing was shown")
	}
	if _, err := run(uninstallOptions{dryRun: true}); !errors.Is(err, errOnlyShown) {
		t.Fatal(err)
	}
	approved, err := run(uninstallOptions{yes: true})
	if err != nil {
		t.Fatal(err)
	}
	if err := approved.recheck(folders); err != nil {
		t.Errorf("without a change: %v", err)
	}
	original := folders
	folders.Data = t.TempDir()
	if _, err := run(uninstallOptions{yes: true}); !errors.Is(err, errChanged) {
		t.Errorf("a plan for another server: %v", err)
	}
	folders = original
	folders.App = []string{t.TempDir()}
	if err := approved.recheck(folders); !errors.Is(err, errChanged) {
		t.Errorf("with a new desktop folder: %v", err)
	}
	folders = original
	settings, err := json.Marshal(map[string]string{"folder": t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folders.Data, "backup-settings.json"), settings, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := approved.recheck(folders); !errors.Is(err, errChanged) {
		t.Errorf("once the server has stopped: %v", err)
	}
	if _, err := run(uninstallOptions{yes: true}); !errors.Is(err, errChanged) {
		t.Errorf("after the uninstaller asked: %v", err)
	}
}

func TestPreviewNeverReplacesAFile(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "recovery-keys.txt")
	if err := os.WriteFile(file, []byte("keep me"), 0o600); err != nil {
		t.Fatal(err)
	}
	d := deletion{uninstallOptions: uninstallOptions{deleteData: true, dryRun: true, plan: file}}
	if err := d.approve(background.Folders{Data: dir}); !errors.Is(err, os.ErrExist) {
		t.Errorf("writing over a file: %v", err)
	}
	if got, err := os.ReadFile(file); err != nil || string(got) != "keep me" {
		t.Errorf("the file now has %q, %v", got, err)
	}
}

func TestRechecksRecoveryWarnings(t *testing.T) {
	const id = "1b4e28ba-2fa1-41d2-883f-0016d3cca427"
	dir := filepath.Join(t.TempDir(), "data")
	folders := background.Folders{Data: dir}
	if err := os.MkdirAll(filepath.Join(dir, "backups"), 0o700); err != nil {
		t.Fatal(err)
	}
	write := func(file, text string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, file), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("household-"+id+".db", "")
	d := deletion{uninstallOptions: uninstallOptions{deleteData: true, yes: true}}
	check := func(change func()) {
		t.Helper()
		if err := d.approve(folders); err != nil {
			t.Fatal(err)
		}
		change()
		if err := d.recheck(folders); !errors.Is(err, errChanged) {
			t.Errorf("after the warning changed: %v", err)
		}
	}
	check(func() { write("backups/moneymap-"+id+"-20261220T210000Z-before-restore-copy.db.gz.age", "") })
	check(func() { write("backups/moneymap-"+id+"-20261221T210000Z-before-restore-copy.db.gz.age", "") })
	check(func() { write("backup-settings.json", `{"keyConfirmed":true}`) })
	check(func() { write("recovery-keys.txt", "unreadable") })
	check(func() {
		if err := os.Mkdir(dir+".deleting", 0o700); err != nil {
			t.Fatal(err)
		}
	})
}

func TestUpdaterCannotDeleteAChosenBackupFolder(t *testing.T) {
	dir, updater := t.TempDir(), t.TempDir()
	data, err := json.Marshal(map[string]string{"folder": updater})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "backup-settings.json"), data, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := backup.CheckRemoval(t.Context(), dir, updater); err == nil {
		t.Error("uninstalling just the program could delete the backups")
	}
	d := deletion{uninstallOptions: uninstallOptions{deleteData: true, yes: true}}
	if err := d.approve(background.Folders{Data: dir, Updater: updater}); err == nil {
		t.Error("deleting the data could delete the backups")
	}
}

func TestSaysWhatDeletingLoses(t *testing.T) {
	at := time.Date(2026, 12, 26, 12, 0, 0, 0, time.Local)
	const used, moved = "used", "moved"
	one := home.Stored{Households: []home.StoredHousehold{{ID: used, LastUsed: at}}}
	two := home.Stored{Households: append(one.Households, home.StoredHousehold{ID: moved, LastUsed: at.AddDate(0, -1, 0)})}
	made, older := map[string]time.Time{used: at}, map[string]time.Time{used: at.AddDate(0, 0, -1)}
	for name, c := range map[string]struct {
		stored     home.Stored
		left       backup.Leftover
		want, lack []string
	}{
		"never paired": {want: []string{"doesn't have any household's records"}, lack: []string{"recovery key"}},
		"never paired, but with backups": {
			left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{HasOthers: true}, DeletedFolder: "/data/backups", Deleted: backup.Newest{HasOthers: true}},
			want: []string{"Backups in /usb stay.", "/data/backups also has backups", "haven't saved yet"},
		},
		"unreadable backups without records": {
			left: backup.Leftover{DeletedFolder: "/data/backups", Deleted: backup.Newest{Err: os.ErrPermission}},
			want: []string{"/data/backups couldn't be looked at", "are deleted"},
		},
		"other backups need older keys": {
			stored: one, left: backup.Leftover{Deleted: backup.Newest{HasOthers: true}, KeysFile: "/data/keys"},
			want: []string{"copy them somewhere else", "copy /data/keys"},
		},
		"only other backups stay": {
			stored: one, left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{HasOthers: true}, KeysFile: "/data/keys"},
			want: []string{"Backups in /usb stay", "copy /data/keys"}, lack: []string{"There's no backup in /usb"},
		},
		"no backup": {stored: one, want: []string{"can't be undone", "There's no backup, so"}, lack: []string{"stay."}},
		"one broken link beside a local backup": {
			stored: one, left: backup.Leftover{DeletedFolder: "/data/backups", Deleted: backup.Newest{At: made, Unchecked: []string{"broken"}}},
			want: []string{"December 26, 2026", "Some files in /data/backups couldn't be checked", "copy anything you need first"},
			lack: []string{"There's no backup"},
		},
		"one broken link beside an older surviving backup": {
			stored: one, left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{At: older, Unchecked: []string{"broken"}}, DeletedFolder: "/data/backups", Deleted: backup.Newest{At: made}},
			want: []string{"December 25, 2026", "December 26, 2026", "Some files in /usb couldn't be checked"},
		},
		"backups beside the records": {
			stored: one, left: backup.Leftover{Deleted: backup.Newest{At: made}},
			want: []string{"December 26, 2026", "Backups are deleted too"}, lack: []string{"stay.", "only open"},
		},
		"backups elsewhere": {
			stored: one, left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{At: made}, Deleted: backup.Newest{At: older}, KeyConfirmed: true},
			want: []string{"December 26, 2026", "Backups in /usb stay.", "still have your copy"}, lack: []string{"haven't saved", "Backups in /data", "Newer"},
		},
		"standard backups linked to a disconnected drive": {
			stored: one, left: backup.Leftover{DeletedFolder: "/data/backups", LinkedFolder: "/data/backups", Linked: backup.Newest{Err: os.ErrNotExist}},
			want: []string{"can't be checked now", "disconnected drive stay", "haven't saved yet"},
			lack: []string{"There's no backup", "Backups are deleted too"},
		},
		"standard backups linked elsewhere": {
			stored: one, left: backup.Leftover{LinkedFolder: "/elsewhere", Linked: backup.Newest{At: made}, Folder: "/usb", Kept: backup.Newest{At: older}},
			want: []string{"Backups in /elsewhere stay.", "December 26, 2026", "Backups in /usb stay.", "haven't saved yet"},
			lack: []string{"Newer backups", "Backups are deleted too"},
		},
		"key not saved": {
			stored: one, left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{At: made}},
			want: []string{"haven't saved yet"},
		},
		"several keys": {
			stored: one, left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{At: made}, KeyConfirmed: true, KeysFile: "/data/keys"},
			want: []string{"more than one, so copy /data/keys"}, lack: []string{"still have your copy"},
		},
		"the newest backup is deleted": {
			stored: one, left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{At: older}, DeletedFolder: "/data/backups", Deleted: backup.Newest{At: made}},
			want: []string{"from Friday, December 25, 2026", "Newer backups in /data/backups are deleted, the last one from Saturday, December 26, 2026"},
		},
		"the only backup is deleted": {
			stored: one, left: backup.Leftover{Folder: "/usb", DeletedFolder: "/data/backups", Deleted: backup.Newest{At: made}},
			want: []string{"There's no backup in /usb.", "Backups in /data/backups are deleted", "haven't saved yet"},
		},
		"drive gone": {
			stored: one, left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{Err: errors.New("gone")}},
			want: []string{"can't be checked now", "haven't saved yet"}, lack: []string{"no backup"},
		},
		"another household without a backup": {
			stored: two, left: backup.Leftover{Folder: "/usb", Kept: backup.Newest{At: made}},
			want: []string{"2 households", "November 26, 2026: none"},
		},
		"moving": {
			stored: home.Stored{Households: one.Households, IsMovingOut: true}, want: []string{"still moving"},
		},
		"moving in": {
			stored: home.Stored{IsMovingIn: true}, want: []string{"moving to this computer"}, lack: []string{"any household's records"},
		},
	} {
		got := deletionText(background.Folders{Data: "/data", App: []string{"/cache"}}, c.stored, c.left)
		c.want = append(c.want, "The desktop app's settings are deleted too")
		for _, text := range c.want {
			if !strings.Contains(got, text) {
				t.Errorf("%s: %q is missing from:\n%s", name, text, got)
			}
		}
		for _, text := range c.lack {
			if strings.Contains(got, text) {
				t.Errorf("%s: %q is in:\n%s", name, text, got)
			}
		}
	}
}

type changeOnRead struct{ change func() }

func (c changeOnRead) Read(p []byte) (int, error) {
	c.change()
	return copy(p, "delete\n"), nil
}

func TestDeletesNothingIfItChangedWhileAsking(t *testing.T) {
	dir := t.TempDir()
	d := &deletion{uninstallOptions: uninstallOptions{deleteData: true}, in: bufio.NewReader(changeOnRead{func() {
		if err := os.WriteFile(filepath.Join(dir, "household-1b4e28ba-2fa1-41d2-883f-0016d3cca427.db"), nil, 0o600); err != nil {
			t.Error(err)
		}
	}})}
	if err := d.approve(background.Folders{Data: dir}); !errors.Is(err, errChanged) {
		t.Errorf("got %v", err)
	}
}
