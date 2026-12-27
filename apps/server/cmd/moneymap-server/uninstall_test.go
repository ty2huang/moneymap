package main

import (
	"bufio"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/home"
)

func TestDeletesDataOnlyWhenTold(t *testing.T) {
	for _, args := range [][]string{nil, {}} {
		if o, err := parseUninstall(args); err != nil || o.deleteData {
			t.Errorf("%q: %+v, %v", args, o, err)
		}
	}
	for _, args := range [][]string{{"--yes"}, {"--dry-run"}, {"delete-data"}, {"--delete-data=false", "--yes"}} {
		if o, err := parseUninstall(args); err == nil {
			t.Errorf("%q is accepted: %+v", args, o)
		}
	}
	if o, err := parseUninstall([]string{"--delete-data", "--yes"}); err != nil || o != (uninstallOptions{deleteData: true, yes: true}) {
		t.Errorf("got %+v, %v", o, err)
	}
}

func TestDeletingNeedsTheTypedWord(t *testing.T) {
	dir := t.TempDir()
	approve := func(o uninstallOptions, typed string) error {
		return o.approve(dir, bufio.NewReader(strings.NewReader(typed)))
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

func TestSaysWhatDeletingLoses(t *testing.T) {
	at := time.Date(2026, 12, 26, 12, 0, 0, 0, time.Local)
	const used, moved = "used", "moved"
	one := home.Stored{Households: []home.StoredHousehold{{ID: used, LastUsed: at}}}
	two := home.Stored{Households: append(one.Households, home.StoredHousehold{ID: moved, LastUsed: at.AddDate(0, -1, 0)})}
	made := map[string]time.Time{used: at}
	for name, c := range map[string]struct {
		stored     home.Stored
		left       backup.Leftover
		want, lack []string
	}{
		"never paired": {want: []string{"doesn't have any household's records"}, lack: []string{"recovery key"}},
		"no backup":    {stored: one, want: []string{"can't be undone", "There's no backup, so"}, lack: []string{"stay."}},
		"backups beside the records": {
			stored: one, left: backup.Leftover{Newest: made},
			want: []string{"December 26, 2026", "Backups are deleted too"}, lack: []string{"stay.", "only open"},
		},
		"backups elsewhere": {
			stored: one, left: backup.Leftover{Folder: "/usb", Newest: made, KeyConfirmed: true},
			want: []string{"December 26, 2026", "Backups in /usb stay.", "still have your copy"}, lack: []string{"haven't saved"},
		},
		"key not saved": {
			stored: one, left: backup.Leftover{Folder: "/usb", Newest: made},
			want: []string{"haven't saved yet"},
		},
		"drive gone": {
			stored: one, left: backup.Leftover{Folder: "/usb", FolderErr: errors.New("gone")},
			want: []string{"can't be checked now", "haven't saved yet"}, lack: []string{"no backup"},
		},
		"another household without a backup": {
			stored: two, left: backup.Leftover{Folder: "/usb", Newest: made},
			want: []string{"2 households", "November 26, 2026: none"},
		},
		"moving": {
			stored: home.Stored{Households: one.Households, IsMovingOut: true}, want: []string{"still moving"},
		},
		"moving in": {
			stored: home.Stored{IsMovingIn: true}, want: []string{"moving to this computer"}, lack: []string{"any household's records"},
		},
	} {
		got := deletionText("/data", c.stored, c.left)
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
