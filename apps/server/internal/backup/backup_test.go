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
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"

	"filippo.io/age"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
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
	// onDescribe runs after the next Describe.
	onDescribe func()
	// replaceError is why Replace fails once it has called keep.
	replaceError error
}

func (r *oneStore) Describe(ctx context.Context) (store.Description, error) {
	records, err := r.Store.Describe(ctx)
	if do := r.onDescribe; do != nil {
		r.onDescribe = nil
		do()
	}
	return records, err
}

func (r *oneStore) Household() (store.Household, bool) {
	if r.household == nil {
		return store.Household{}, false
	}
	return *r.household, true
}

func (r *oneStore) Replace(ctx context.Context, path string, keep func() error) (err error) {
	if err := errors.Join(keep(), r.replaceError); err != nil {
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
	if _, err := f.BackUp(f.t.Context()); err != nil {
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

// edit saves a new account.
func (f *fixture) edit() {
	f.t.Helper()
	answer, err := f.records.Commit(f.t.Context(), owner, &homev1.CommitRequest{
		CommitId: uuid.NewString(),
		Changes: []*homev1.Change{{
			Operation: homev1.Operation_OPERATION_CREATE,
			Record: &homev1.Record{Id: uuid.NewString(), Kind: &homev1.Record_Account{Account: &homev1.Account{
				Name: "Chequing", Type: homev1.AccountType_ACCOUNT_TYPE_CHEQUING,
				Currency: homev1.Currency_CURRENCY_CAD, StartOn: "2026-01-01",
			}}},
		}},
	})
	if err != nil || len(answer.GetResults()[0].GetErrors()) > 0 {
		f.t.Fatal(answer, err)
	}
}

// addOldFiles puts one empty file a day in a folder, up to now.
func (f *fixture) addOldFiles(folder string, days int) {
	f.t.Helper()
	for day := range days {
		name := filepath.Join(folder, fileName(household.ID, f.clock.AddDate(0, 0, -day), ""))
		if err := os.WriteFile(name, nil, 0o600); err != nil {
			f.t.Fatal(err)
		}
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

// Older servers appended a key when restoring a backup from another computer.
func (f *fixture) addOlderServerKey(key string) {
	f.t.Helper()
	if err := os.WriteFile(f.keysPath(), []byte(f.RecoveryKey()+"\n"+key+"\n"), 0o600); err != nil {
		f.t.Fatal(err)
	}
	f.reopen()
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

func wantBackUpProblem(t *testing.T, f *fixture, want Problem) {
	t.Helper()
	_, err := f.BackUp(t.Context())
	wantProblem(t, err, want)
}

func wantFolderProblem(t *testing.T, f *fixture, folder string, want Problem) {
	t.Helper()
	_, err := f.SetFolder(t.Context(), folder)
	wantProblem(t, err, want)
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
	f.edit()
	before := f.backUpAndList()[0]
	f.edit()
	f.clock = f.clock.Add(time.Hour)
	if err := f.Restore(t.Context(), before.Path, ""); err != nil {
		t.Fatal(err)
	}
	replaced := f.list()[0]
	if !replaced.MadeAt.Equal(f.clock) || f.inspect(replaced.Path, "").Accounts != 2 {
		t.Errorf("the replaced records aren't in %v", replaced)
	}
}

func TestBackupsAtTheSameTimeDontReplaceEachOther(t *testing.T) {
	f := setUp(t)
	f.edit()
	before := f.backUpAndList()[0]
	f.edit()
	if err := f.Restore(t.Context(), before.Path, ""); err != nil {
		t.Fatal(err)
	}
	made := f.backUpAndList()
	withRecords := 0
	for _, backup := range made {
		if f.inspect(backup.Path, "").Accounts == 2 {
			withRecords++
		}
	}
	if len(made) != 3 || withRecords != 1 {
		t.Errorf("%d of %d have the replaced records", withRecords, len(made))
	}
}

func TestFailedRestoresDontPileUpBackups(t *testing.T) {
	f := setUp(t)
	f.addSample()
	old := f.backUpAndList()[0]
	f.edit()
	f.addOldFiles(f.standardFolder(), keep)
	f.records.replaceError = errors.New("it's moving")
	for range 3 {
		f.clock = f.clock.Add(time.Hour)
		if err := f.Restore(t.Context(), old.Path, ""); !errors.Is(err, f.records.replaceError) {
			t.Fatal(err)
		}
	}
	if made := f.list(); len(made) != keep+2 {
		t.Errorf("got %d, or the one to restore is gone", len(made))
	}
	f.wantNew(false, "after the restores")
}

func TestTheStandardFolderIsMadeAgain(t *testing.T) {
	f := setUp(t)
	f.addSample()
	standard, chosen := f.standardFolder(), t.TempDir()
	remove := func() {
		if err := os.RemoveAll(standard); err != nil {
			t.Fatal(err)
		}
	}
	f.setFolder(chosen)
	remove()
	if made := f.backUpAndList(); len(made) != 1 {
		t.Errorf("got %v", made)
	}
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Error(err)
	}
	remove()
	f.setFolder("")
	if made := f.list(); len(made) != 1 || filepath.Dir(made[0].Path) != standard {
		t.Errorf("got %v", made)
	}
}

func TestRestoringThinsOutWhatEarlierRestoresKept(t *testing.T) {
	f := setUp(t)
	f.addSample()
	if _, err := f.SetFolder(t.Context(), t.TempDir()); err != nil {
		t.Fatal(err)
	}
	made := f.backUpAndList()[0]
	f.addOldFiles(f.standardFolder(), 40)
	if err := f.Restore(t.Context(), made.Path, ""); err != nil {
		t.Fatal(err)
	}
	if left, err := list(f.standardFolder(), household.ID, f.clock); err != nil || len(left) != keep {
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
	replacement.edit()
	first := replacement.backUpAndList()[0]
	local := replacement.RecoveryKey()
	if err := replacement.Restore(t.Context(), made.Path, typed); err != nil {
		t.Fatal(err)
	}
	replacement.reopen()
	if replacement.RecoveryKey() != local || replacement.status().KeyConfirmed {
		t.Error("restoring changed or confirmed the new computer's key")
	}
	_, err = replacement.Inspect(t.Context(), made.Path, "")
	wantProblem(t, err, WrongKey)
	replacement.inspect(first.Path, "")
	replacement.clock = replacement.clock.Add(time.Hour)
	next := replacement.backUpAndList()[0]
	if replacement.inspect(next.Path, "").Transactions == 0 {
		t.Error("missing restored records")
	}
	_, err = old.Inspect(t.Context(), next.Path, "")
	wantProblem(t, err, WrongKey)
}

func TestRestoringOnAComputerWithASavedKey(t *testing.T) {
	old, replacement := setUp(t), setUp(t)
	old.edit()
	made := old.backUpAndList()[0]
	local := replacement.RecoveryKey()
	if err := replacement.ConfirmKey(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := replacement.Restore(t.Context(), made.Path, old.RecoveryKey()); err != nil {
		t.Fatal(err)
	}
	replacement.reopen()
	if replacement.RecoveryKey() != local || !replacement.status().KeyConfirmed {
		t.Error("restoring changed the saved recovery key")
	}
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
	wantBackUpProblem(t, f, NotPaired)
	wantBackUpProblem(t, setUp(t), NothingSaved)
}

func TestAnotherHouseholdsBackupNeedsItsRecoveryKey(t *testing.T) {
	const newID = "7c1d2c1c-3f0b-4d55-8a0a-2f1b8f1e9a22"
	old, elsewhere := setUp(t), setUp(t)
	old.addSample()
	made, key := old.backUpAndList()[0], old.RecoveryKey()

	pairAgain := func(f *fixture) {
		t.Helper()
		if err := f.records.Close(); err != nil {
			t.Fatal(err)
		}
		f.records.household = &store.Household{ID: newID, Currency: "USD", TimeZone: "America/Vancouver"}
		f.records.path = filepath.Join(t.TempDir(), "new.db")
		var err error
		if f.records.Store, err = store.Open(t.Context(), f.records.path, *f.records.household); err != nil {
			t.Fatal(err)
		}
	}
	for name, f := range map[string]*fixture{"the same computer": old, "another computer": elsewhere} {
		pairAgain(f)
		if _, err := f.records.AddSample(t.Context(), member.Member{UserID: "sam", HouseholdID: newID, Role: homev1.Role_ROLE_OWNER}); err != nil {
			t.Fatal(err)
		}
		own, needed := f.RecoveryKey(), WrongKey
		if own == key {
			needed = OtherHousehold
		}
		wantProblem(t, f.Restore(t.Context(), made.Path, ""), needed)
		renamed := filepath.Join(f.standardFolder(), fileName(newID, f.clock.Add(-time.Hour), ""))
		if err := os.Link(made.Path, renamed); err != nil {
			t.Fatal(err)
		}
		_, err := f.restoreByID(t.Context(), Task{HouseholdID: newID, Restore: filepath.Base(renamed)})
		wantProblem(t, err, needed)
		stranger, err := age.GenerateHybridIdentity()
		if err != nil {
			t.Fatal(err)
		}
		wantProblem(t, f.Restore(t.Context(), made.Path, stranger.String()), WrongKey)

		if contents := f.inspect(made.Path, key); !contents.WasOtherHousehold || contents.Transactions == 0 || contents.Currency != "CAD" {
			t.Errorf("%s: got %v", name, contents)
		}
		if err := f.Restore(t.Context(), made.Path, key); err != nil {
			t.Fatal(err)
		}
		member := member.Member{UserID: "sam", HouseholdID: newID, Role: homev1.Role_ROLE_EDITOR}
		if state, err := f.records.State(t.Context(), member); err != nil || state.Seq == 0 {
			t.Errorf("%s: a member of the new household got %v, %v", name, state, err)
		}
		inZone := func(want string) {
			t.Helper()
			if records, err := f.records.Describe(t.Context()); err != nil || records.TimeZone.String() != want {
				t.Errorf("%s: the records are in time zone %v, %v", name, records.TimeZone, err)
			}
		}
		inZone(household.TimeZone)
		if f.RecoveryKey() != own {
			t.Errorf("%s: it took over the other household's key", name)
		}
		before := f.list()[0]
		if before.Reason != BeforeRestore {
			t.Fatalf("%s: got %v", name, before)
		}
		if _, err := f.restoreByID(t.Context(), Task{HouseholdID: newID, Restore: before.ID()}); err != nil {
			t.Fatal(err)
		}
		inZone("America/Vancouver")
	}
}

func TestASyncedFolderIsSafeOnTheSameDrive(t *testing.T) {
	f := setUp(t)
	synced := t.TempDir()
	folder := filepath.Join(synced, "Apps", "MoneyMap")
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := f.SetFolder(t.Context(), folder); err != nil {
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
	f.addSample()
	drive := filepath.Join(t.TempDir(), "USB drive")
	wantFolderProblem(t, f, drive, FolderMissing)
	wantFolderProblem(t, f, "relative", FolderMissing)
	if err := os.Mkdir(drive, 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := f.SetFolder(t.Context(), drive); err != nil {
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
	wantBackUpProblem(t, f, FolderMissing)
	wantProblem(t, f.status().Problem, FolderMissing)
	if err := os.Mkdir(drive, 0o700); err != nil {
		t.Fatal(err)
	}
	wantBackUpProblem(t, f, FolderUnknown)

	if _, err := f.SetFolder(t.Context(), ""); err != nil {
		t.Fatal(err)
	}
	if status := f.status(); !status.LatestAt.IsZero() || !status.IsStandardFolder || status.Problem != nil {
		t.Errorf("got %+v", status)
	}
}

func TestChoosingTheStandardFolderByItsPath(t *testing.T) {
	f := setUp(t)
	standard := f.status().Folder
	paths := []string{standard}
	if runtime.GOOS == "windows" {
		paths = append(paths, strings.ToUpper(standard))
	}
	for _, path := range paths {
		if _, err := f.SetFolder(t.Context(), t.TempDir()); err != nil {
			t.Fatal(err)
		}
		if _, err := f.SetFolder(t.Context(), path); err != nil {
			t.Fatal(err)
		}
		if got := f.status(); !got.IsStandardFolder || got.Folder != standard {
			t.Errorf("%s: got %+v", path, got)
		}
	}
}

func TestAStandardFolderOnAnotherDriveKeepsItsNote(t *testing.T) {
	f := setUp(t)
	f.addSample()
	drive := t.TempDir()
	if err := os.Remove(f.standardFolder()); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(drive, f.standardFolder()); err != nil {
		t.Skip("this account can't make links:", err)
	}
	if _, err := f.SetFolder(t.Context(), drive); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(drive, noteName)); err != nil {
		t.Fatal(err)
	}
	wantBackUpProblem(t, f, FolderUnknown)
}

func TestAChosenFolderShowsTheBackupsItAlreadyHas(t *testing.T) {
	f := setUp(t)
	f.addSample()
	folder := t.TempDir()
	made := f.backUpAndList()[0]
	data, err := os.ReadFile(made.Path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(made.Path); err != nil {
		t.Fatal(err)
	}
	for at, content := range map[time.Time][]byte{
		f.clock:                   nil, // damaged
		f.clock.AddDate(0, 0, -1): data,
		f.clock.AddDate(0, 0, -2): data,
		f.clock.AddDate(1, 0, 0):  data,
	} {
		if err := os.WriteFile(filepath.Join(folder, fileName(household.ID, at, "")), content, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	f.setFolder(folder)
	if got, want := f.status(), f.clock.AddDate(0, 0, -1); !got.FileAt.Equal(want) || !got.LatestAt.Equal(want) {
		t.Errorf("got %+v", got)
	}
	f.wantNew(true, "with one that's newer but damaged")
}

func TestTheStandardFolderHasToWorkToBeChosen(t *testing.T) {
	f := setUp(t)
	standard, chosen := f.status().Folder, t.TempDir()
	if _, err := f.SetFolder(t.Context(), chosen); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(standard); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(standard, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	wantFolderProblem(t, f, standard, FolderMissing)
	wantFolderProblem(t, f, "", FolderMissing)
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
	wantFolderProblem(t, f, folder, FolderNotAllowed)
}

func TestWhenABackupIsDue(t *testing.T) {
	f := setUp(t)
	due := func(want bool, when string) {
		t.Helper()
		if got := f.isDue(t.Context()); got != want {
			t.Errorf("%s: got %v", when, got)
		}
	}
	day := 24 * time.Hour
	due(false, "while nothing was ever saved")
	f.addSample()
	due(false, "before the first scheduled time")
	f.clock = f.clock.Add(day)
	due(true, "at the first scheduled time")
	f.backUpAndList()
	due(false, "right after")
	f.clock = f.clock.Add(day)
	due(true, "a day later")
	f.reopen()
	due(true, "after starting again")

	if _, err := f.SetFolder(t.Context(), t.TempDir()); err != nil {
		t.Fatal(err)
	}
	due(false, "in a folder that was just chosen")
	f.clock = f.clock.Add(day)
	due(true, "in that folder a day later")
	f.backUpAndList()
	// It's noon in Toronto, and the backup before this one was made then too.
	f.clock = f.clock.Add(6 * time.Hour)
	if err := f.SetSchedule(t.Context(), Schedule{Hour: 15}); err != nil {
		t.Fatal(err)
	}
	due(false, "with a new time that was earlier today")
	f.clock = f.clock.Add(day)
	due(true, "at the new time a day later")

	f.backUpAndList()
	f.records.household = &store.Household{ID: "another", Currency: "CAD", TimeZone: "America/Toronto"}
	f.clock = f.clock.Add(day)
	due(false, "right after another household moved in")
	f.clock = f.clock.Add(day)
	due(true, "for the other household a day later")
	f.records.household = &household

	f.backUpAndList()
	f.clock = f.clock.Add(-30 * day)
	due(true, "once a wrong clock is put right")
}

func TestAWrongClockDoesntStopTheFirstBackup(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.clock = f.clock.AddDate(1, 0, 0)
	f.isDue(t.Context())
	f.clock = f.clock.AddDate(-1, 0, 0)
	if f.isDue(t.Context()) {
		t.Error("due right away")
	}
	f.clock = f.clock.AddDate(0, 0, 1)
	if !f.isDue(t.Context()) {
		t.Error("not due a day later")
	}
}

func TestRunOnlyBacksUpOnSchedule(t *testing.T) {
	f := setUp(t)
	f.addSample()
	var hours atomic.Int64
	start := f.clock
	f.now = func() time.Time { return start.Add(time.Duration(hours.Load()) * time.Hour) }
	ctx, stop := context.WithCancel(t.Context())
	ended := make(chan error, 1)
	go func() { ended <- f.Run(ctx) }()

	folder := t.TempDir()
	if _, err := f.SetFolder(ctx, folder); err != nil {
		t.Fatal(err)
	}
	hasStarted := func() bool {
		f.mu.Lock()
		defer f.mu.Unlock()
		return f.settings.StartedFor != ""
	}
	for deadline := time.Now().Add(10 * time.Second); !hasStarted(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("it didn't start")
		}
	}
	// Long enough to notice a backup that shouldn't be there.
	time.Sleep(200 * time.Millisecond)
	if made := f.list(); len(made) != 0 {
		t.Errorf("choosing a folder made %v", made)
	}
	hours.Store(24)
	f.checkSoon()
	for deadline := time.Now().Add(10 * time.Second); f.status().LatestAt.IsZero(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("no backup at the scheduled time")
		}
	}
	if made, err := list(folder, household.ID, start.AddDate(1, 0, 0)); err != nil || len(made) != 1 {
		t.Errorf("got %v, %v", made, err)
	}
	stop()
	if err := <-ended; err != nil {
		t.Error(err)
	}
}

func TestTheNewest10AreKept(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.addOldFiles(f.standardFolder(), 9)
	if made := f.backUpAndList(); len(made) != 10 {
		t.Errorf("%d are left of 10", len(made))
	}
	f.edit()
	f.clock = f.clock.AddDate(0, 0, 1)
	made := f.backUpAndList()
	if len(made) != 10 || !made[0].MadeAt.Equal(f.clock) || !made[9].MadeAt.Equal(f.clock.AddDate(0, 0, -8)) {
		t.Errorf("got %v", made)
	}
}

func TestOnlyTheHouseholdsOwnOldBackupsAreDeleted(t *testing.T) {
	f := setUp(t)
	f.addSample()
	folder := f.standardFolder()
	f.addOldFiles(folder, keep)
	mine := func(at time.Time) string { return fileName(household.ID, at, "") }
	old := f.clock.AddDate(-5, 0, 0)
	keep := []string{fileName("another", old, ""), "holiday.jpg", mine(old) + ".txt"}
	gone := []string{mine(old) + partialExtension, mine(old)}
	for _, name := range append(append([]string{}, keep...), gone...) {
		if err := os.WriteFile(filepath.Join(folder, name), nil, 0o600); err != nil {
			t.Fatal(err)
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

func (f *fixture) commitArrival() string {
	f.t.Helper()
	ctx := f.t.Context()
	id := uuid.NewString()
	snapshot := filepath.Join(f.dataDir, "arrival.db")
	stage := snapshot + ".backup"
	if err := f.records.Snapshot(ctx, snapshot); err != nil {
		f.t.Fatal(err)
	}
	if err := f.StageArrival(ctx, household.ID, snapshot, stage); err != nil {
		f.t.Fatal(err)
	}
	if err := f.CommitArrival(ctx, household.ID, id, snapshot, stage); err != nil {
		f.t.Fatal(err)
	}
	if err := os.Remove(snapshot); err != nil {
		f.t.Fatal(err)
	}
	return id
}

func TestArrivalRetryStaysLocalAfterChangingFoldersAndRestarting(t *testing.T) {
	ctx := t.Context()
	f := setUp(t)
	f.edit()
	f.setFolder(t.TempDir())
	id := f.commitArrival()
	if !f.Hold() {
		t.Fatal("already busy")
	}
	f.PublishArrival(ctx, id)
	f.Release()
	drive := t.TempDir()
	f.setFolder(drive)
	if !errors.Is(f.status().Problem, ErrBusy) {
		t.Error("choosing a folder cleared the move failure")
	}
	if err := os.RemoveAll(drive); err != nil {
		t.Fatal(err)
	}
	f.edit()
	f.reopen()
	if ProblemOf(f.status().Problem) != controlv1.Problem_KIND_BUSY {
		t.Fatal("the pending move is not visible after restarting")
	}
	if err := f.retryArrival(ctx); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	files := f.list()
	if len(files) != 1 || filepath.Dir(files[0].Path) != f.standardFolder() || f.inspect(files[0].Path, "").Accounts != 1 {
		t.Fatalf("expected only the original account in the local backup, got %v", files)
	}
	if status := f.status(); status.Problem != nil || !status.LatestAt.IsZero() || len(f.arrivals) != 0 {
		t.Errorf("got %+v after retrying", status)
	}
}

func TestArrivalSurvivesUnwritableSettingsAndRestart(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := setUp(t)
		f.addSample()
		id := f.commitArrival()
		f.blockSettings()
		f.PublishArrival(t.Context(), id)
		if len(f.list()) != 1 || f.status().Problem == nil {
			t.Fatal("expected a verified file with unsaved settings")
		}
		if err := os.RemoveAll(f.settingsPath()); err != nil {
			t.Fatal(err)
		}
		f.reopen()
		if len(f.arrivals) != 1 {
			t.Fatal("lost the retry on restart")
		}
		if err := f.retryArrival(t.Context()); err != nil {
			t.Fatal(err)
		}
		if files := f.list(); len(files) != 1 || f.inspect(files[0].Path, "").Transactions == 0 {
			t.Fatalf("expected the original records exactly once: %v", files)
		}
	})
}

func TestLocalArrivalFailureDoesNotBlockScheduledBackups(t *testing.T) {
	ctx := t.Context()
	f := setUp(t)
	f.addSample()
	drive := t.TempDir()
	f.setFolder(drive)
	if f.isDue(ctx) {
		t.Fatal("due right after choosing a folder")
	}
	id := f.commitArrival()
	local := f.standardFolder()
	if err := os.Remove(local); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(local, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	f.PublishArrival(ctx, id)
	f.reopen()
	f.clock = f.clock.Add(24 * time.Hour)
	if err := f.retryArrival(ctx); err == nil {
		t.Fatal("backed up to a file")
	}
	if err := f.backUpIfDue(ctx); err != nil {
		t.Fatal(err)
	}
	if f.countIn(drive) != 1 || ProblemOf(f.status().Problem) != FolderMissing || len(f.arrivals) != 1 {
		t.Fatalf("scheduled backup did not leave the local one pending: %+v", f.status())
	}
	if err := os.Remove(local); err != nil {
		t.Fatal(err)
	}
	if err := f.retryArrival(ctx); err != nil {
		t.Fatal(err)
	}
	if f.countIn(local) != 1 || f.status().Problem != nil || len(f.arrivals) != 0 {
		t.Errorf("after retry: %+v", f.status())
	}
}

func TestBackingUpBeforeAnUpdateDoesntNeedTheChosenFolder(t *testing.T) {
	f := setUp(t)
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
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
	if _, err := f.SetFolder(t.Context(), chosen); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(chosen); err != nil {
		t.Fatal(err)
	}
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := f.list(); len(got) != 1 || filepath.Dir(got[0].Path) != f.standardFolder() {
		t.Fatalf("got %v", got)
	}
	if got := f.status(); !got.LatestAt.IsZero() {
		t.Fatal("it counted as a backup to the chosen folder")
	}
	for _, want := range []int{1, 2} {
		for range 2 {
			f.clock = f.clock.Add(time.Hour)
			if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
				t.Fatal(err)
			}
			if got := f.countIn(f.standardFolder()); got != want {
				t.Errorf("got %d backups, not %d", got, want)
			}
		}
		f.edit()
	}

	f.records.household = nil
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
}
