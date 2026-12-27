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
