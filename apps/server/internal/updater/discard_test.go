package updater

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDiscardPreventsResumingAnOldInstaller(t *testing.T) {
	for _, phase := range []Phase{Installing, GoingBack} {
		t.Run(string(phase), func(t *testing.T) {
			root := t.TempDir()
			u := Updater{Dir: t.TempDir(), Inbox: Inbox{Root: root, Path: "update"}}
			inbox := filepath.Join(root, u.Inbox.Path)
			if err := os.Mkdir(inbox, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := Ask(t.Context(), inbox, firstRequest); err != nil {
				t.Fatal(err)
			}
			if err := (State{RequestID: firstRequest, Phase: phase}).save(t.Context(), u.Dir); err != nil {
				t.Fatal(err)
			}
			if pending, err := u.HasWork(); err != nil || !pending {
				t.Fatalf("before switching: %v, %v", pending, err)
			}
			for range 2 {
				if err := Discard(u.Dir, inbox); err != nil {
					t.Fatal(err)
				}
				if pending, err := u.HasWork(); err != nil || pending {
					t.Errorf("after switching: %v, %v", pending, err)
				}
			}
		})
	}
}
