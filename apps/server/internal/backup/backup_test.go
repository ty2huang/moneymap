package backup

import (
	"bytes"
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var (
	household = store.Household{ID: "0b9f3c52-5a0e-4a3e-9a43-0f3f5a3c7d11", Currency: "CAD", TimeZone: "America/Toronto"}
	owner     = member.Member{UserID: "jordan", HouseholdID: household.ID, Role: homev1.Role_ROLE_OWNER}
)

// oneStore is Records without any apps.
type oneStore struct {
	*store.Store
	path      string
	household *store.Household
}

func (r *oneStore) Household() (store.Household, bool) {
	if r.household == nil {
		return store.Household{}, false
	}
	return *r.household, true
}

func (r *oneStore) Replace(ctx context.Context, path string, keep func() error) (err error) {
	if err := keep(); err != nil {
		return err
	}
	if err := r.Close(); err != nil {
		return err
	}
	if err := os.Rename(path, r.path); err != nil {
		return err
	}
	r.Store, err = store.Open(ctx, r.path, *r.household)
	return err
}

type fixture struct {
	*Backups
	t       *testing.T
	dataDir string
	records *oneStore
	clock   time.Time
}

func (f *fixture) backUpAndList() []Backup {
	f.t.Helper()
	if err := f.BackUp(f.t.Context()); err != nil {
		f.t.Fatal(err)
	}
	return f.list()
}

func (f *fixture) list() []Backup {
	f.t.Helper()
	backups, err := f.List()
	if err != nil {
		f.t.Fatal(err)
	}
	return backups
}

func (f *fixture) status() Status {
	f.t.Helper()
	status, err := f.Status(f.t.Context())
	if err != nil {
		f.t.Fatal(err)
	}
	return status
}

func (f *fixture) inspect(path, key string) store.Contents {
	f.t.Helper()
	contents, err := f.Inspect(f.t.Context(), path, key)
	if err != nil {
		f.t.Fatal(err)
	}
	return contents
}

func (f *fixture) addSample() {
	f.t.Helper()
	if _, err := f.records.AddSample(f.t.Context(), owner); err != nil {
		f.t.Fatal(err)
	}
}

func setUp(t *testing.T) *fixture {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "household.db")
	records, err := store.Open(t.Context(), path, household)
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{
		t: t, dataDir: dir, records: &oneStore{Store: records, path: path, household: &household},
		clock: time.Date(2026, 6, 10, 16, 0, 0, 0, time.UTC),
	}
	t.Cleanup(func() { _ = f.records.Close() })
	f.reopen()
	return f
}

func (f *fixture) reopen() {
	f.t.Helper()
	backups, err := New(f.t.Context(), f.dataDir)
	if err != nil {
		f.t.Fatal(err)
	}
	backups.now = func() time.Time { return f.clock }
	backups.Use(f.records)
	f.Backups = backups
}

func wantProblem(t *testing.T, err error, want Problem) {
	t.Helper()
	if err == nil || ProblemOf(err) != want {
		t.Errorf("got %v (%v), not %v", err, ProblemOf(err), want)
	}
}

func TestABackupIsEncryptedAndRestores(t *testing.T) {
	f := setUp(t)
	f.addSample()
	backups := f.backUpAndList()
	if len(backups) != 1 || !backups[0].MadeAt.Equal(f.clock) {
		t.Fatalf("got %v", backups)
	}
	data, err := os.ReadFile(backups[0].Path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(data, []byte("age-encryption.org/v1\n")) || bytes.Contains(data, []byte("SQLite")) {
		t.Error("it isn't encrypted")
	}

	want := f.inspect(backups[0].Path, "")
	if want.Accounts == 0 || want.Transactions == 0 || want.LastChange.IsZero() {
		t.Fatalf("got %+v", want)
	}
	if err := f.Restore(t.Context(), backups[0].Path, ""); err != nil {
		t.Fatal(err)
	}
	f.clock = f.clock.Add(time.Hour)
	if got := f.inspect(f.backUpAndList()[0].Path, ""); got != want {
		t.Errorf("got %+v after restoring, not %+v", got, want)
	}
	if left, err := os.ReadDir(f.workFolder()); err != nil || len(left) > 0 {
		t.Errorf("unencrypted copies are left: %v, %v", left, err)
	}
}

func TestRestoringFirstBacksUpWhatItReplaces(t *testing.T) {
	f := setUp(t)
	empty := f.backUpAndList()[0]
	f.addSample()
	f.clock = f.clock.Add(time.Hour)
	if err := f.Restore(t.Context(), empty.Path, ""); err != nil {
		t.Fatal(err)
	}
	replaced := f.list()[0]
	if !replaced.MadeAt.Equal(f.clock) || f.inspect(replaced.Path, "").Transactions == 0 {
		t.Errorf("the replaced records aren't in %v", replaced)
	}
}

func TestBackupsInTheSameSecondDontReplaceEachOther(t *testing.T) {
	f := setUp(t)
	empty := f.backUpAndList()[0]
	f.addSample()
	if err := f.Restore(t.Context(), empty.Path, ""); err != nil {
		t.Fatal(err)
	}
	made := f.backUpAndList()
	withRecords := 0
	for _, backup := range made {
		if f.inspect(backup.Path, "").Transactions > 0 {
			withRecords++
		}
	}
	if len(made) != 3 || withRecords != 1 {
		t.Errorf("%d of %d have the replaced records", withRecords, len(made))
	}
}

func TestRestoringThinsOutWhatEarlierRestoresKept(t *testing.T) {
	f := setUp(t)
	if err := f.SetFolder(t.Context(), t.TempDir()); err != nil {
		t.Fatal(err)
	}
	made := f.backUpAndList()[0]
	for i := range keepNewest + 5 {
		name := filepath.Join(f.standardFolder(), fileName(household.ID, f.clock.Add(-time.Duration(i)*time.Minute)))
		if err := os.WriteFile(name, nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := f.Restore(t.Context(), made.Path, ""); err != nil {
		t.Fatal(err)
	}
	if left, err := list(f.standardFolder(), household.ID); err != nil || len(left) != keepNewest {
		t.Errorf("%d are left, %v", len(left), err)
	}
}

func TestANewComputerNeedsTheRecoveryKey(t *testing.T) {
	old, replacement := setUp(t), setUp(t)
	old.addSample()
	made := old.backUpAndList()[0]

	_, err := replacement.Inspect(t.Context(), made.Path, "")
	wantProblem(t, err, WrongKey)
	_, err = replacement.Inspect(t.Context(), made.Path, replacement.RecoveryKey())
	wantProblem(t, err, WrongKey)
	_, err = replacement.Inspect(t.Context(), made.Path, old.RecoveryKey()[:60])
	wantProblem(t, err, BadKey)

	key := old.RecoveryKey()
	typed := strings.ToLower(key[:20] + "\n  " + key[20:])
	if replacement.inspect(made.Path, typed).Transactions == 0 {
		t.Error("nothing in it")
	}
	first := replacement.backUpAndList()[0]
	if err := replacement.Restore(t.Context(), made.Path, typed); err != nil {
		t.Fatal(err)
	}
	replacement.reopen()
	if replacement.RecoveryKey() != key || !replacement.status().KeyConfirmed {
		t.Error("it doesn't use the key that the person has")
	}
	replacement.inspect(first.Path, "") // made with the key it had before
}

func TestOnlyAWholeBackupOfTheSameHouseholdRestores(t *testing.T) {
	f := setUp(t)
	f.addSample()
	made := f.backUpAndList()[0]
	data, err := os.ReadFile(made.Path)
	if err != nil {
		t.Fatal(err)
	}
	changed := slices.Clone(data)
	changed[len(changed)-100] ^= 1
	for name, content := range map[string][]byte{"cut": data[:len(data)-100], "changed": changed, "not ours": []byte("hello"), "empty": nil} {
		path := filepath.Join(t.TempDir(), "backup")
		if err := os.WriteFile(path, content, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := f.Restore(t.Context(), path, ""); ProblemOf(err) != Damaged {
			t.Errorf("%s: got %v", name, err)
		}
	}
	wantProblem(t, f.Restore(t.Context(), filepath.Join(t.TempDir(), "none"), ""), BackupMissing)
	wantProblem(t, f.Restore(t.Context(), "relative", ""), BackupMissing)

	f.records.household = &store.Household{ID: "another", Currency: "CAD", TimeZone: "America/Toronto"}
	_, err = f.Inspect(t.Context(), made.Path, "")
	wantProblem(t, err, OtherHousehold)
	f.records.household = nil
	wantProblem(t, f.Restore(t.Context(), made.Path, ""), NotPaired)
	wantProblem(t, f.BackUp(t.Context()), NotPaired)
}

func TestASyncedFolderIsSafeOnTheSameDrive(t *testing.T) {
	f := setUp(t)
	synced := t.TempDir()
	folder := filepath.Join(synced, "Apps", "MoneyMap")
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := f.SetFolder(t.Context(), folder); err != nil {
		t.Fatal(err)
	}
	if !f.status().OnSameDrive {
		t.Error("an ordinary folder isn't on the same drive")
	}
	syncFolder(t, synced)
	if f.status().OnSameDrive {
		t.Error("a synced folder counts as on the same drive")
	}
}

func TestAFolderHasToBeTheOneThatWasChosen(t *testing.T) {
	f := setUp(t)
	drive := filepath.Join(t.TempDir(), "USB drive")
	wantProblem(t, f.SetFolder(t.Context(), drive), FolderMissing)
	wantProblem(t, f.SetFolder(t.Context(), "relative"), FolderMissing)
	if err := os.Mkdir(drive, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := f.SetFolder(t.Context(), drive); err != nil {
		t.Fatal(err)
	}
	if made := f.backUpAndList(); len(made) != 1 || filepath.Dir(made[0].Path) != drive {
		t.Fatalf("got %v", made)
	}
	if status := f.status(); status.LatestAt.IsZero() || status.IsStandardFolder || !status.OnSameDrive {
		t.Errorf("got %+v", status)
	}

	if err := os.RemoveAll(drive); err != nil {
		t.Fatal(err)
	}
	wantProblem(t, f.BackUp(t.Context()), FolderMissing)
	wantProblem(t, f.status().Problem, FolderMissing)
	if err := os.Mkdir(drive, 0o700); err != nil {
		t.Fatal(err)
	}
	wantProblem(t, f.BackUp(t.Context()), FolderUnknown)

	if err := f.SetFolder(t.Context(), ""); err != nil {
		t.Fatal(err)
	}
	if status := f.status(); !status.LatestAt.IsZero() || !status.IsStandardFolder || status.Problem != nil {
		t.Errorf("got %+v", status)
	}
}

func TestChoosingTheStandardFolderChangesNothing(t *testing.T) {
	f := setUp(t)
	f.backUpAndList()
	before := f.status()
	choose := func(folder string) {
		t.Helper()
		if err := f.SetFolder(t.Context(), folder); err != nil {
			t.Fatal(err)
		}
		if after := f.status(); !after.IsStandardFolder || after.LatestAt.IsZero() || !after.LatestAt.Equal(before.LatestAt) {
			t.Errorf("%s: got %+v", folder, after)
		}
	}
	choose(before.Folder)
	// As version 0.3.0 saves it.
	if err := f.change(t.Context(), func(s *settings) { s.Folder = before.Folder }); err != nil {
		t.Fatal(err)
	}
	choose(before.Folder)
	if runtime.GOOS == "windows" {
		choose(strings.ToUpper(before.Folder))
	}
}

func TestTheStandardFolderHasToWorkToBeChosen(t *testing.T) {
	f := setUp(t)
	standard, chosen := f.status().Folder, t.TempDir()
	if err := f.SetFolder(t.Context(), chosen); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(standard); err != nil {
		t.Fatal(err)
	}
	wantProblem(t, f.SetFolder(t.Context(), standard), FolderMissing)
	if got := f.status().Folder; got != chosen {
		t.Errorf("backups go to %s", got)
	}
}

func TestAFolderThatCantBeWrittenTo(t *testing.T) {
	if runtime.GOOS == "windows" || os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	f := setUp(t)
	folder := t.TempDir()
	if err := os.Chmod(folder, 0o500); err != nil {
		t.Fatal(err)
	}
	wantProblem(t, f.SetFolder(t.Context(), folder), FolderNotAllowed)
}

func TestWhenABackupIsDue(t *testing.T) {
	f := setUp(t)
	due := func(want bool, when string) {
		t.Helper()
		if got := f.isDue(t.Context()); got != want {
			t.Errorf("%s: got %v", when, got)
		}
	}
	due(false, "while nothing was ever saved")
	f.addSample()
	due(true, "before the first")
	f.backUpAndList()
	due(false, "right after")
	f.clock = f.clock.Add(24 * time.Hour)
	due(true, "a day later")
	f.reopen()
	due(true, "after starting again")
	if err := f.SetSchedule(t.Context(), Schedule{Weekly: true, Weekday: time.Sunday}); err != nil {
		t.Fatal(err)
	}
	due(false, "with a weekly schedule")
	f.backUpAndList()
	f.clock = f.clock.Add(-30 * 24 * time.Hour)
	due(true, "once a wrong clock is put right")
}

func TestRunBacksUpAndRetriesInAFolderChosenLater(t *testing.T) {
	f := setUp(t)
	f.addSample()
	ctx, stop := context.WithCancel(t.Context())
	ended := make(chan error, 1)
	go func() { ended <- f.Run(ctx) }()
	wait := func(what string, done func() bool) {
		t.Helper()
		for deadline := time.Now().Add(10 * time.Second); !done(); time.Sleep(10 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatal(what)
			}
		}
	}
	wait("no first backup", func() bool { return !f.status().LatestAt.IsZero() })
	folder := t.TempDir()
	if err := f.SetFolder(ctx, folder); err != nil {
		t.Fatal(err)
	}
	wait("no backup in the new folder", func() bool {
		made, _ := list(folder, household.ID)
		return len(made) == 1 && !f.status().LatestAt.IsZero()
	})
	stop()
	if err := <-ended; err != nil {
		t.Error(err)
	}
}

func TestOldBackupsAreThinnedOut(t *testing.T) {
	newest := time.Date(2026, 12, 23, 8, 0, 0, 0, time.UTC)
	var backups []Backup
	for day := range 800 {
		backups = append(backups, Backup{MadeAt: newest.AddDate(0, 0, -day)})
	}
	deleted := map[time.Time]bool{}
	for _, backup := range extra(backups) {
		deleted[backup.MadeAt] = true
	}
	var kept []string
	for i, backup := range backups {
		if deleted[backup.MadeAt] {
			continue
		}
		if i >= keepNewest {
			kept = append(kept, backup.MadeAt.Format(time.DateOnly))
		}
	}
	want := []string{
		"2026-10-31", "2026-09-30", "2026-08-31", "2026-07-31", "2026-06-30", "2026-05-31", "2026-04-30", "2026-03-31",
		"2026-02-28", "2026-01-31",
	}
	if !slices.Equal(kept, want) {
		t.Errorf("besides the newest, kept %v", kept)
	}
	if extra(backups[:keepNewest]) != nil {
		t.Error("deleted some of the newest")
	}
}

func TestOnlyTheHouseholdsOwnOldBackupsAreDeleted(t *testing.T) {
	f := setUp(t)
	folder := f.standardFolder()
	mine := func(at time.Time) string { return fileName(household.ID, at) }
	old := f.clock.AddDate(-5, 0, 0)
	keep := []string{fileName("another", old), "holiday.jpg", mine(old) + ".txt"}
	gone := []string{mine(old) + partialExtension, mine(old)}
	for _, name := range append(append([]string{}, keep...), gone...) {
		if err := os.WriteFile(filepath.Join(folder, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for month := range keepMonths {
		for day := range 3 {
			name := mine(f.clock.AddDate(0, -month, -day))
			if err := os.WriteFile(filepath.Join(folder, name), nil, 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	f.backUpAndList()
	for _, name := range keep {
		if _, err := os.Stat(filepath.Join(folder, name)); err != nil {
			t.Error(err)
		}
	}
	for _, name := range gone {
		if _, err := os.Stat(filepath.Join(folder, name)); err == nil {
			t.Errorf("%s is still there", name)
		}
	}
}

func TestALinkInTheFolderIsntFollowed(t *testing.T) {
	f := setUp(t)
	other := filepath.Join(t.TempDir(), "other")
	if err := os.WriteFile(other, []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	planted := filepath.Join(f.standardFolder(), "planted")
	if err := os.Symlink(other, planted); err != nil {
		t.Skip("this account can't make links:", err)
	}
	if _, err := write(t.Context(), other, planted, f.keys.current().Recipient()); !errors.Is(err, fs.ErrExist) {
		t.Errorf("got %v", err)
	}
	if data, err := os.ReadFile(other); err != nil || string(data) != "mine" {
		t.Errorf("got %q, %v", data, err)
	}
}

func TestBackingUpBeforeAnUpdateDoesntNeedTheChosenFolder(t *testing.T) {
	f := setUp(t)
	if err := f.BackUpHere(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := f.list(); len(got) != 0 {
		t.Fatalf("backed up records that nobody has changed: %v", got)
	}

	f.addSample()
	chosen := filepath.Join(t.TempDir(), "usb")
	if err := os.Mkdir(chosen, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := f.SetFolder(t.Context(), chosen); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(chosen); err != nil {
		t.Fatal(err)
	}
	if err := f.BackUpHere(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := f.list(); len(got) != 1 || filepath.Dir(got[0].Path) != f.standardFolder() {
		t.Fatalf("got %v", got)
	}
	if got := f.status(); !got.LatestAt.IsZero() {
		t.Fatal("it counted as a backup to the chosen folder")
	}

	f.records.household = nil
	if err := f.BackUpHere(t.Context()); err != nil {
		t.Fatal(err)
	}
}
