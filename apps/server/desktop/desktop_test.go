package main

import (
	"path/filepath"
	"testing"
)

func TestDialogsStartInTheBackupFolderIfItOpens(t *testing.T) {
	home, backups := t.TempDir(), t.TempDir()
	missing := filepath.Join(backups, "missing")
	for _, test := range []struct{ backups, home, want string }{
		{backups, home, backups}, {missing, home, home}, {missing, missing, ""}, {missing, "", ""},
	} {
		t.Setenv("HOME", test.home)
		t.Setenv("USERPROFILE", test.home)
		if got := (&Desktop{}).StartFolder(test.backups); got != test.want {
			t.Errorf("StartFolder(%q) with the home folder %q = %q; want %q", test.backups, test.home, got, test.want)
		}
	}
}
