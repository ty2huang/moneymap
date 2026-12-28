package home

import (
	"crypto/ed25519"
	"os"
	"path/filepath"
	"testing"
	"time"

	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
)

func readStored(t *testing.T, dir string) Stored {
	t.Helper()
	stored, err := ReadStored(dir)
	if err != nil {
		t.Fatal(err)
	}
	return stored
}

func TestStoredHouseholdsAreAlsoOnesThatLeft(t *testing.T) {
	dir := t.TempDir()
	if stored := readStored(t, filepath.Join(dir, "missing")); len(stored.Households) != 0 {
		t.Errorf("a folder that isn't there has %+v", stored)
	}
	key, _, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	h := open(t, dir)
	if stored := readStored(t, dir); len(stored.Households) != 0 {
		t.Errorf("a server that was never paired has %+v", stored)
	}
	assign(t, h, assignment(key, oneHousehold))
	assign(t, h, &cloudv1.Assignment{})
	leaving := assignment(key, anotherHousehold)
	leaving.MovingOut = &cloudv1.MovingOut{MoveId: oneMove}
	assign(t, h, leaving)
	if err := h.Close(); err != nil {
		t.Fatal(err)
	}
	longAgo := time.Now().Add(-time.Hour)
	if err := os.Chtimes(filepath.Join(dir, "household-"+oneHousehold+".db"), longAgo, longAgo); err != nil {
		t.Fatal(err)
	}

	stored := readStored(t, dir)
	if len(stored.Households) != 2 || stored.Households[0].ID != anotherHousehold || stored.Households[1].ID != oneHousehold {
		t.Errorf("got %+v, want both, the last used first", stored.Households)
	}
	if !stored.IsMovingOut {
		t.Error("it doesn't say that the household is moving")
	}
}

func TestStoredHouseholdsAreAlsoOnesWhoseMoveWasCutOff(t *testing.T) {
	dir := t.TempDir()
	now := time.Now().Truncate(time.Second)
	for name, at := range map[string]time.Time{
		"household-" + oneHousehold + ".db.before-move":     now,
		"household-" + anotherHousehold + ".db":             now.Add(-time.Hour),
		"household-" + anotherHousehold + ".db.before-move": now.Add(-2 * time.Hour),
	} {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, nil, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, at, at); err != nil {
			t.Fatal(err)
		}
	}
	stored := readStored(t, dir)
	if len(stored.Households) != 2 || stored.Households[0].ID != oneHousehold || !stored.Households[1].LastUsed.Equal(now.Add(-time.Hour)) {
		t.Errorf("got %+v, want each once, with when it was last used", stored.Households)
	}
}
