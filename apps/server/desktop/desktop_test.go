package main

import (
	"path/filepath"
	"testing"
)

func TestDialogsStartInTheBackupFolderIfItOpens(t *testing.T) {
	home, backups := t.TempDir(), t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	for folder, want := range map[string]string{backups: backups, filepath.Join(backups, "unplugged"): home} {
		if got, err := (&Desktop{}).StartFolder(folder); err != nil || got != want {
			t.Errorf("StartFolder(%q) = %q, %v; want %q", folder, got, err, want)
		}
	}
}
