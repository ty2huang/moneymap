package update

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/release/releasetest"
	"github.com/ty2huang/moneymap/apps/server/internal/updater"
)

const testPackage = "server.pkg"

type fake struct {
	*Updates
	releases *releasetest.Releases
	options  Options
	started  chan struct{}
	resumed  chan struct{}

	mu       sync.Mutex
	inUse    bool
	moving   bool
	noBackup error
	last     updater.State
	states   []State
}

func newFake(t *testing.T) *fake {
	t.Helper()
	dir := t.TempDir()
	f := &fake{releases: releasetest.New(t), started: make(chan struct{}, 10), resumed: make(chan struct{}, 1)}
	f.options = Options{
		Version: "1.0.0", Package: func() (string, error) { return testPackage, nil }, Source: f.releases.Source, Dir: dir, Inbox: filepath.Join(dir, "update"),
		BackUp:   func(context.Context) error { return f.noBackup },
		IsInUse:  func() bool { f.mu.Lock(); defer f.mu.Unlock(); return f.inUse },
		IsMoving: func() bool { f.mu.Lock(); defer f.mu.Unlock(); return f.moving },
		Start: func(context.Context, string) error {
			f.started <- struct{}{}
			return nil
		},
		Resume: func(context.Context) error {
			select {
			case f.resumed <- struct{}{}:
			default:
			}
			return nil
		},
		LastUpdate: func() (updater.State, error) { f.mu.Lock(); defer f.mu.Unlock(); return f.last, nil },
		OnChange: func(s Status) {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.states = append(f.states, s.State)
		},
	}
	f.restart()
	f.releases.Publish(t, "1.0.0", testPackage, "old")
	f.releases.Publish(t, "1.1.0", testPackage, "new")
	return f
}

func (f *fake) restart() {
	f.Updates = New(f.options)
	f.timing = timing{
		tick: 5 * time.Millisecond, look: 10 * time.Millisecond, mostDelay: time.Hour,
		retryDownload: time.Millisecond, retry: time.Hour, poll: 5 * time.Millisecond, answer: time.Minute, resume: 20 * time.Millisecond,
	}
}

func (f *fake) run(t *testing.T) (stop func()) {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = f.Run(ctx)
	}()
	stop = func() { cancel(); <-done }
	t.Cleanup(stop)
	return stop
}

func (f *fake) expectStart(t *testing.T, want bool) {
	t.Helper()
	wait := 200 * time.Millisecond
	if want {
		wait = 10 * time.Second
	}
	select {
	case <-f.started:
		if !want {
			t.Fatal("it updated")
		}
	case <-time.After(wait):
		if want {
			t.Fatal("it didn't update")
		}
	}
}

func (f *fake) expectState(t *testing.T, want State) Status {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if f.Status().State == want {
			return f.Status()
		}
	}
	t.Fatalf("the status is %+v", f.Status())
	return Status{}
}

func (f *fake) requestID(t *testing.T) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(f.options.Inbox, ".moneymap-download", "request.json"))
	if err != nil {
		t.Fatal(err)
	}
	return string(data[len(`{"id":"`) : len(data)-len(`"}`)])
}

func TestCleaningTheInboxPreservesChosenBackups(t *testing.T) {
	f := newFake(t)
	folder := filepath.Join(f.options.Inbox, updater.NewFolder, "mine")
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	settings, err := json.Marshal(map[string]string{"folder": folder})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(f.options.Dir, "backup-settings.json"), settings, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := f.cleanInbox(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(f.options.Dir, "backup-settings.json"), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	f.run(t)
	f.expectStart(t, true)
	if _, err := os.Stat(folder); err != nil {
		t.Error(err)
	}
}

func TestUpdatingByItself(t *testing.T) {
	f := newFake(t)
	f.run(t)
	f.expectStart(t, true)
	if status := f.expectState(t, Restarting); status.Latest != "1.1.0" {
		t.Fatalf("got %+v", status)
	}
	for file, want := range map[string]string{"new": "new", "old": "old"} {
		if got, err := os.ReadFile(filepath.Join(f.options.Inbox, ".moneymap-download", file, testPackage)); string(got) != want {
			t.Errorf("the package in %s is %q, %v", file, got, err)
		}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	want := []State{Idle, BackingUp, Installing, Restarting}
	if len(f.states) != len(want) {
		t.Fatalf("it went through %v", f.states)
	}
	for i := range want {
		if f.states[i] != want[i] {
			t.Fatalf("it went through %v", f.states)
		}
	}
}

func TestNoUpdateStartsWhileTheServerStops(t *testing.T) {
	f := newFake(t)
	if !f.Hold() {
		t.Fatal("it's updating")
	}
	f.run(t)
	f.expectStart(t, false)
	if err := f.Now(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.expectStart(t, false)
	f.Release()
	f.expectStart(t, true)
	if f.Hold() {
		t.Error("the server could stop during an update")
	}
}

func TestWaitingUntilNobodyUsesTheServer(t *testing.T) {
	f := newFake(t)
	f.timing.quiet = 50 * time.Millisecond
	f.inUse = true
	stop := f.run(t)
	f.expectStart(t, false)
	stop()

	f.restart()
	f.timing.quiet, f.timing.mostDelay = 50*time.Millisecond, 0
	f.run(t)
	f.expectStart(t, true)
}

func TestAnOwnerDoesNotHaveToWait(t *testing.T) {
	f := newFake(t)
	f.timing.quiet = time.Hour
	f.run(t)
	f.expectStart(t, false)
	if err := f.Now(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.expectStart(t, true)
	// While it's updating, asking again changes nothing.
	f.expectState(t, Restarting)
	if err := f.Now(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.expectStart(t, false)
}

func TestTheNewestVersionStays(t *testing.T) {
	f := newFake(t)
	f.options.Version = "1.1.0"
	f.restart()
	f.run(t)
	if err := f.Now(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.expectStart(t, false)
	if status := f.Status(); status != (Status{Latest: "1.1.0"}) {
		t.Fatalf("got %+v", status)
	}
}

func TestAReleaseThatIsOlderIsNotOffered(t *testing.T) {
	f := newFake(t)
	f.options.Version = "1.2.0"
	f.restart()
	f.run(t)
	if err := f.Now(t.Context()); err != nil {
		t.Fatal(err)
	}
	if status := f.Status(); status != (Status{Latest: "1.2.0"}) {
		t.Fatalf("got %+v", status)
	}
}

func TestTheLastReportIsTheNewest(t *testing.T) {
	f := newFake(t)
	var reported Status
	f.options.OnChange = func(s Status) {
		time.Sleep(time.Duration(len(s.Latest)%3) * time.Millisecond)
		reported = s
	}
	f.restart()
	var group sync.WaitGroup
	for i := range 50 {
		group.Go(func() { f.change(func(s *Status) { s.Latest = strings.Repeat("1", i) }) })
		group.Go(f.Report)
	}
	group.Wait()
	if reported != f.Status() {
		t.Fatalf("reported %+v last, but it's %+v", reported, f.Status())
	}
}

func TestNotUpdatingWithoutABackup(t *testing.T) {
	f := newFake(t)
	f.timing.quiet = time.Hour
	f.noBackup = errors.New("the disk is full")
	f.run(t)
	if err := f.Now(t.Context()); err != nil {
		t.Fatal(err)
	}
	if status := f.expectState(t, Failed); status.Problem != "backing up the records: the disk is full" {
		t.Fatalf("got %+v", status)
	}
	f.expectStart(t, false)
}

func TestNotUpdatingWithoutAWayBack(t *testing.T) {
	f := newFake(t)
	f.timing.quiet = time.Hour
	f.options.Version = "0.9.0"
	f.restart()
	f.timing.quiet = time.Hour
	f.run(t)
	if err := f.Now(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.expectState(t, Failed)
	f.expectStart(t, false)
}

func TestNotInterruptingAMove(t *testing.T) {
	f := newFake(t)
	f.moving = true
	f.run(t)
	f.expectStart(t, false)
	if err := f.Now(t.Context()); !errors.Is(err, errMoving) {
		t.Fatalf("got %v", err)
	}
	f.expectState(t, Failed)
	f.expectStart(t, false)
}

func TestNotInterruptingAMoveThatStartedDuringTheDownload(t *testing.T) {
	f := newFake(t)
	f.options.BackUp = func(context.Context) error {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.moving = true
		return nil
	}
	f.restart()
	f.run(t)
	f.expectStart(t, false)
	f.expectState(t, Idle)
	if _, err := os.Stat(f.options.Inbox); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("the download is still there: %v", err)
	}
}

func TestWaitingLongerAfterEachTryThatMadeABackupForNothing(t *testing.T) {
	f := newFake(t)
	f.timing = defaultTiming
	for _, want := range []time.Duration{1, 2, 4, 8, 16, 24, 24} {
		f.stumble(t.Context())
		if wait := time.Until(f.plan.NextTry).Round(time.Minute); wait != want*time.Hour {
			t.Fatalf("got %v, want %d hours", wait, want)
		}
		f.restart()
		f.timing = defaultTiming
	}
}

func TestAnUpdateThatFailed(t *testing.T) {
	f := newFake(t)
	stop := f.run(t)
	f.expectStart(t, true)
	f.expectState(t, Restarting)
	select {
	case <-f.resumed:
	case <-time.After(10 * time.Second):
		t.Fatal("the updater, which could have been stopped, wasn't started again")
	}
	f.mu.Lock()
	f.last = updater.State{RequestID: f.requestID(t), From: "1.0.0", To: "1.1.0", Phase: updater.Failed, Problem: "it broke"}
	f.mu.Unlock()
	if status := f.expectState(t, Failed); status.Problem != "it broke" {
		t.Fatalf("got %+v", status)
	}
	stop()

	// The old server says so too once it's installed again, and doesn't try right away.
	f.restart()
	if status := f.Status(); status != (Status{Latest: "1.1.0", State: Failed, Problem: "it broke"}) {
		t.Fatalf("got %+v", status)
	}
	stop = f.run(t)
	f.expectStart(t, false)
	stop()

	for try := 2; try <= mostTries+1; try++ {
		f.restart()
		f.plan.NextTry = time.Time{}
		stop := f.run(t)
		f.expectStart(t, try <= mostTries)
		stop()
	}

	f.releases.Publish(t, "1.2.0", testPackage, "newer")
	f.restart()
	f.run(t)
	f.expectStart(t, true)
}

func TestWaitingUntilTheUpdaterIsSure(t *testing.T) {
	for name, test := range map[string]struct {
		version string
		phase   updater.Phase
		want    Status
	}{
		"the new version stays":   {version: "1.1.0", phase: updater.Updated},
		"the old version is back": {version: "1.0.0", phase: updater.Failed, want: Status{Latest: "1.1.0", State: Failed, Problem: "it broke"}},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			f.options.Version = test.version
			f.last = updater.State{From: "1.0.0", To: "1.1.0", Phase: updater.Installing}
			f.restart()
			f.timing.tick = time.Hour
			f.run(t)
			// Not once, because the updater can be stopped again.
			for range 2 {
				select {
				case <-f.resumed:
				case <-time.After(10 * time.Second):
					t.Fatal("the updater wasn't started again")
				}
			}
			if status := f.Status(); status != (Status{Latest: "1.1.0", State: Restarting}) {
				t.Fatalf("got %+v", status)
			}
			waiting, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
			defer cancel()
			if err := f.WaitUntilDecided(waiting); err == nil {
				t.Fatal("it didn't wait")
			}

			f.mu.Lock()
			f.last.Phase = test.phase
			if test.phase == updater.Failed {
				f.last.Problem = "it broke"
			}
			f.mu.Unlock()
			decided, cancel := context.WithTimeout(t.Context(), 10*time.Second)
			defer cancel()
			if err := f.WaitUntilDecided(decided); err != nil {
				t.Fatal(err)
			}
			if status := f.Status(); status != test.want {
				t.Fatalf("got %+v", status)
			}
		})
	}
}

func TestAStagingServerUpdatesWithinMinutes(t *testing.T) {
	f := newFake(t)
	f.options.IsStaging = true
	if got := New(f.options).timing; got.look+got.mostDelay > 15*time.Minute || got.retry != defaultTiming.retry {
		t.Fatalf("got %+v", got)
	}
}
