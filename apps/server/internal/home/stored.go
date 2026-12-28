package home

import (
	"cmp"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"google.golang.org/protobuf/encoding/protojson"

	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
)

// Stored is what a data folder has, read without starting its server.
type Stored struct {
	// Households are all whose records are there, also ones that were deleted or moved away. The last used comes first.
	Households []StoredHousehold
	// IsMovingOut is whether a move to another computer hasn't finished, as far as this one knows.
	IsMovingOut bool
	// IsMovingIn is the same for a move to this computer, whose records Households doesn't have yet.
	IsMovingIn bool
}

type StoredHousehold struct {
	ID       string
	LastUsed time.Time
}

func ReadStored(dir string) (Stored, error) {
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return Stored{}, nil
	}
	if err != nil {
		return Stored{}, err
	}
	var stored Stored
	for _, entry := range entries {
		id, isRecords := strings.CutPrefix(entry.Name(), "household-")
		// A household can have both, or only the older ones if a move here was cut off.
		id, isDatabase := strings.CutSuffix(strings.TrimSuffix(id, beforeMove), ".db")
		if !isRecords || !isDatabase || !isUUID(id) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return Stored{}, err
		}
		household := StoredHousehold{id, info.ModTime()}
		// SQLite first saves changes there.
		if log, err := os.Stat(filepath.Join(dir, entry.Name()+"-wal")); err == nil && log.ModTime().After(household.LastUsed) {
			household.LastUsed = log.ModTime()
		}
		if at := slices.IndexFunc(stored.Households, func(other StoredHousehold) bool { return other.ID == id }); at < 0 {
			stored.Households = append(stored.Households, household)
		} else if household.LastUsed.After(stored.Households[at].LastUsed) {
			stored.Households[at] = household
		}
	}
	slices.SortFunc(stored.Households, func(a, b StoredHousehold) int {
		return cmp.Or(b.LastUsed.Compare(a.LastUsed), strings.Compare(a.ID, b.ID))
	})
	data, err := os.ReadFile(filepath.Join(dir, "assignment.json"))
	if errors.Is(err, fs.ErrNotExist) {
		return stored, nil
	}
	if err != nil {
		return Stored{}, err
	}
	saved := &cloudv1.Assignment{}
	// The server ignores a damaged one too.
	if (protojson.UnmarshalOptions{DiscardUnknown: true}).Unmarshal(data, saved) == nil {
		stored.IsMovingOut, stored.IsMovingIn = saved.GetMovingOut() != nil, saved.GetMovingIn() != nil
	}
	return stored, nil
}
