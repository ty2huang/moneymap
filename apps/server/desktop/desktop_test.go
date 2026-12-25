package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestAnotherServersAppHasItsOwnName(t *testing.T) {
	if one := suffixFor("/a"); one == suffixFor("/b") || one != suffixFor("/a") {
		t.Errorf("got %q for /a and %q for /b", one, suffixFor("/b"))
	}
}

func TestDialogsStartInTheBackupFolderIfItOpens(t *testing.T) {
	home, backups := t.TempDir(), t.TempDir()
	missing, file := filepath.Join(backups, "missing"), filepath.Join(backups, "file")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct{ backups, home, want string }{
		{backups, home, backups}, {missing, home, home}, {file, home, home}, {missing, missing, ""}, {missing, "", ""},
	} {
		t.Setenv("HOME", test.home)
		t.Setenv("USERPROFILE", test.home)
		if got := (&Desktop{}).StartFolder(test.backups); got != test.want {
			t.Errorf("StartFolder(%q) with the home folder %q = %q; want %q", test.backups, test.home, got, test.want)
		}
	}
}
