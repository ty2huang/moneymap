package main

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestHiddenIconMovesFromRoamingToLocal(t *testing.T) {
	roaming, local := t.TempDir(), t.TempDir()
	t.Setenv("APPDATA", roaming)
	t.Setenv("LOCALAPPDATA", local)
	old := filepath.Join(roaming, folderName, "tray-hidden")
	if err := os.MkdirAll(filepath.Dir(old), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(old, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if !isTrayHidden() {
		t.Fatal("updating showed the icon again")
	}
	if _, err := os.Stat(old); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the old setting is still there: %v", err)
	}
	if _, err := os.Stat(filepath.Join(local, folderName, "tray-hidden")); err != nil {
		t.Fatal(err)
	}
	if err := setTrayHidden(false); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(old), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(old, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if isTrayHidden() {
		t.Error("showing the icon didn't last")
	}
	t.Setenv("APPDATA", old)
	for _, hide := range []bool{true, false} {
		if err := setTrayHidden(hide); err != nil || isTrayHidden() != hide {
			t.Errorf("with inaccessible roaming settings: hidden = %v, %v", hide, err)
		}
	}
}
