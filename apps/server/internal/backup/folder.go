package backup

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

const (
	extension        = ".db.gz.age"
	partialExtension = ".partial"
	timeInName       = "20060102T150405Z"
	// beforeRestore marks a backup of the records that a restore replaced.
	beforeRestore = "before-restore-"

	keepNewest = 30
	keepMonths = 12

	noteName = "About these MoneyMap backups.txt"
	note     = `MoneyMap Server keeps encrypted backups of your household's records in this folder.

To get them back, open MoneyMap Server on your home computer and choose a backup to restore. A new computer also needs
your recovery key.

Keep this file here. MoneyMap Server looks for it to be sure that it found the right folder.
`
)

// Backup is a file in a backup folder.
type Backup struct {
	Path   string
	MadeAt time.Time
	Size   int64
	// IsBeforeRestore is whether it has the records that a restore replaced.
	IsBeforeRestore bool
}

// fileName has the household's id, because several households can back up to the same folder. It's different each time,
// even within the same second, so that no backup can replace another. mark is beforeRestore or empty.
func fileName(householdID string, at time.Time, mark string) string {
	return prefix(householdID) + at.UTC().Format(timeInName) + "-" + mark + rand.Text() + extension
}

func prefix(householdID string) string { return "moneymap-" + householdID + "-" }

func madeAt(name, householdID string) (at time.Time, ok bool) {
	at, _, ok = parseName(name, householdID)
	return at, ok
}

func parseName(name, householdID string) (at time.Time, isBeforeRestore, ok bool) {
	rest, ours := strings.CutPrefix(name, prefix(householdID))
	rest, whole := strings.CutSuffix(rest, extension)
	timestamp, ending, unique := strings.Cut(rest, "-")
	at, err := time.Parse(timeInName, timestamp)
	return at, strings.HasPrefix(ending, beforeRestore), ours && whole && unique && err == nil
}

// list returns the household's backups, newest first.
func list(folder, householdID string) ([]Backup, error) {
	entries, err := os.ReadDir(folder)
	if err != nil {
		return nil, err
	}
	var backups []Backup
	for _, entry := range entries {
		at, isBeforeRestore, ok := parseName(entry.Name(), householdID)
		if !ok {
			continue
		}
		info, err := entry.Info()
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		backups = append(backups, Backup{
			Path: filepath.Join(folder, entry.Name()), MadeAt: at, Size: info.Size(), IsBeforeRestore: isBeforeRestore,
		})
	}
	newestFirst(backups)
	return backups, nil
}

func newestFirst(backups []Backup) {
	slices.SortFunc(backups, func(a, b Backup) int { return b.MadeAt.Compare(a.MadeAt) })
}

// extra picks the backups to delete. It counts them and doesn't look at their age, so that a computer with the wrong date
// can't lose them all.
func extra(newestFirst []Backup) []Backup {
	var picked []Backup
	months := map[string]bool{}
	for i, backup := range newestFirst {
		month := backup.MadeAt.Format("2006-01")
		isMonthly := !months[month] && len(months) < keepMonths
		if isMonthly {
			months[month] = true
		}
		if i >= keepNewest && !isMonthly {
			picked = append(picked, backup)
		}
	}
	return picked
}

func prune(ctx context.Context, folder, householdID string) error {
	backups, err := list(folder, householdID)
	if err != nil {
		return err
	}
	for _, backup := range extra(backups) {
		if err := fileswap.Remove(ctx, backup.Path); err != nil {
			return err
		}
	}
	return removePartial(ctx, folder, householdID)
}

// removePartial deletes what a power cut left behind. Only one backup runs at a time, so none of these is being written.
func removePartial(ctx context.Context, folder, householdID string) error {
	entries, err := os.ReadDir(folder)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		name, isPartial := strings.CutSuffix(entry.Name(), partialExtension)
		if _, ours := madeAt(name, householdID); !isPartial || !ours {
			continue
		}
		if err := fileswap.Remove(ctx, filepath.Join(folder, entry.Name())); err != nil {
			return err
		}
	}
	return nil
}

// useFolder checks that the server can write to a folder someone chose, and leaves its note there.
func useFolder(ctx context.Context, folder string) error {
	info, err := os.Stat(folder)
	if err != nil {
		return folderError(err)
	}
	if !info.IsDir() {
		return &Error{FolderMissing, fmt.Errorf("%s isn't a folder", folder)}
	}
	return folderError(fileswap.Write(ctx, filepath.Join(folder, noteName), []byte(strings.ReplaceAll(note, "\n", "\r\n"))))
}

// recogniseFolder stops backups from filling the computer's own drive when the drive they belong on isn't connected but
// its empty folder is still there.
func recogniseFolder(folder string) error {
	if _, err := os.Stat(folder); err != nil {
		return folderError(err)
	}
	_, err := os.Stat(filepath.Join(folder, noteName))
	if errors.Is(err, fs.ErrNotExist) {
		return &Error{FolderUnknown, fmt.Errorf("%s doesn't have the note that MoneyMap left in it; is its drive connected?", folder)}
	}
	return folderError(err)
}
