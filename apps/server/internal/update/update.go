// Package update looks for newer releases of the server that's running, and hands them to the updater.
package update

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"math/rand/v2"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/release"
	"github.com/ty2huang/moneymap/apps/server/internal/updater"
)

type State int

const (
	Idle State = iota
	BackingUp
	Installing
	// Restarting is once the updater has the new version, until it has decided if that one stays. So both the old server and
	// the one after it can be in this state.
	Restarting
	Failed
)

type Status struct {
	// Latest is the newest release, or this version if that's newer. It's empty until the server has looked.
	Latest string
	State  State
	// Problem is why the latest update failed.
	Problem string
}

type Options struct {
	Version string
	// Package is the file of a release to install. It's asked for each update, because the setup program for Windows starts
	// the server before it has installed everything that this depends on.
	Package func() (string, error)
	Source  release.Source
	// Dir is the server's data folder, and Inbox a folder in it that's only used for updates.
	Dir, Inbox string

	// BackUp backs up the household's records, if there are any.
	BackUp func(context.Context) error
	// IsInUse is whether apps are connected. An update that nobody asked for waits until they aren't, but not forever.
	IsInUse func() bool
	// IsMoving is whether the household is moving to or from this computer, which no update may interrupt.
	IsMoving func() bool

	// Start has the updater install what's in the inbox.
	Start func(ctx context.Context, inbox string) error
	// Resume has the updater finish an update that was cut off. It changes nothing if the updater is still at it.
	Resume func(context.Context) error
	// LastUpdate is what the updater did last.
	LastUpdate func() (updater.State, error)

	OnChange func(Status)
	// IsStaging is for a server that should have each new version within minutes.
	IsStaging bool
}

// Updates installs new releases by itself while Run runs.
type Updates struct {
	options Options
	timing  timing
	asked   chan chan<- error
	// Closed once the updater has finished the update that this server was started by, if any.
	decided chan struct{}

	mu     sync.Mutex
	status Status
	isHeld bool
	// Held from reading the status until it's reported, so that an older one can't be reported last.
	reporting sync.Mutex

	// Only Run uses these.
	plan     plan
	latest   release.Release
	lastUsed time.Time
}

type timing struct {
	tick, firstLook, look time.Duration
	quiet                 time.Duration // how long nobody has to have used the server
	mostDelay             time.Duration // before an update no longer waits for that
	retryDownload, retry  time.Duration
	poll, answer          time.Duration // of the updater
	resume                time.Duration // before an updater that hasn't finished counts as stopped
}

var defaultTiming = timing{
	tick: time.Minute, firstLook: 2 * time.Minute, look: 6 * time.Hour,
	quiet: 10 * time.Minute, mostDelay: 24 * time.Hour,
	retryDownload: time.Hour, retry: 24 * time.Hour,
	poll: 2 * time.Second, answer: 45 * time.Minute, resume: 10 * time.Minute,
}

var stagingTiming = func() timing {
	t := defaultTiming
	t.firstLook, t.look = time.Minute, 5*time.Minute
	t.quiet, t.mostDelay = time.Minute, 10*time.Minute
	return t
}()

// After this many tries, a version is only installed if someone asks.
const mostTries = 3

// plan is kept in a file, because trying a version restarts the server.
type plan struct {
	Version string    `json:"version"`
	SeenAt  time.Time `json:"seenAt"`
	Tries   int       `json:"tries"`
	// Stumbles counts the tries that never got as far as the updater, such as because the download failed.
	Stumbles int       `json:"stumbles"`
	NextTry  time.Time `json:"nextTry"`
}

var errMoving = errors.New("the household is moving to another computer")

func New(options Options) *Updates {
	u := &Updates{options: options, timing: defaultTiming, asked: make(chan chan<- error), decided: make(chan struct{}), lastUsed: time.Now()}
	if options.IsStaging {
		u.timing = stagingTiming
	}
	data, err := os.ReadFile(u.planPath())
	if err == nil {
		err = json.Unmarshal(data, &u.plan)
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		slog.Warn("forgetting which updates were tried", "error", err)
		u.plan = plan{}
	}
	u.status, _ = u.lastUpdate()
	return u
}

func (u *Updates) planPath() string { return filepath.Join(u.options.Dir, "update-plan.json") }

func (u *Updates) savePlan(ctx context.Context) error {
	data, err := json.Marshal(u.plan)
	if err != nil {
		return err
	}
	return fileswap.Write(ctx, u.planPath(), data)
}

func (u *Updates) Status() Status {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.status
}

// isUpdating is whether an update is being prepared or installed, or was installed and may still be undone.
func (s Status) isUpdating() bool { return s.State != Idle && s.State != Failed }

// Hold keeps updates from starting until Release. It does nothing and returns false during an update.
func (u *Updates) Hold() bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.status.isUpdating() {
		return false
	}
	u.isHeld = true
	return true
}

func (u *Updates) Release() {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.isHeld = false
}

// begin returns false if no update may start now.
func (u *Updates) begin() bool {
	canStart := false
	u.change(func(s *Status) {
		if canStart = !u.isHeld; canStart {
			s.State, s.Problem = BackingUp, ""
		}
	})
	return canStart
}

func (u *Updates) change(do func(*Status)) {
	u.mu.Lock()
	before := u.status
	do(&u.status)
	after := u.status
	u.mu.Unlock()
	if after != before {
		u.Report()
	}
}

// Report calls OnChange with the status, even if it hasn't changed.
func (u *Updates) Report() {
	u.reporting.Lock()
	defer u.reporting.Unlock()
	u.options.OnChange(u.Status())
}

func (u *Updates) lastUpdate() (status Status, isDecided bool) {
	last, err := u.options.LastUpdate()
	switch {
	case err != nil:
		// The updater may be writing it.
		return Status{State: Restarting}, false
	case last.Phase == updater.Installing, last.Phase == updater.GoingBack:
		return Status{Latest: last.To, State: Restarting}, false
	case last.Phase == updater.Failed && last.From == u.options.Version:
		return Status{Latest: last.To, State: Failed, Problem: last.Problem}, true
	default:
		return Status{}, true
	}
}

// WaitUntilDecided returns once the updater can't replace this version with the one before it anymore. Run has to run
// meanwhile. There's no limit, because the updater goes on with an update even if it was stopped for days.
func (u *Updates) WaitUntilDecided(ctx context.Context) error {
	select {
	case <-u.decided:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (u *Updates) finishLast(ctx context.Context) error {
	var status Status
	if err := u.waitForUpdater(ctx, func() (isDone bool) {
		status, isDone = u.lastUpdate()
		return isDone
	}); err != nil {
		return err
	}
	u.change(func(s *Status) { *s = status })
	close(u.decided)
	return nil
}

// waitForUpdater starts the updater again if it seems to have stopped.
func (u *Updates) waitForUpdater(ctx context.Context, isDone func() bool) error {
	poll, resume := time.NewTicker(u.timing.poll), time.NewTicker(u.timing.resume)
	defer poll.Stop()
	defer resume.Stop()
	for !isDone() {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-poll.C:
		case <-resume.C:
			slog.Warn("the updater hasn't finished, so starting it again")
			if err := u.options.Resume(ctx); err != nil {
				slog.Error("starting the updater again", "error", err)
			}
		}
	}
	return nil
}

// Now looks for a newer release and installs it. It returns once it has looked, and Status says how the rest goes.
func (u *Updates) Now(ctx context.Context) error {
	if u.Status().isUpdating() {
		return nil
	}
	looked := make(chan error, 1)
	select {
	case u.asked <- looked:
	case <-ctx.Done():
		return ctx.Err()
	}
	select {
	case err := <-looked:
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Run is called once. It never fails, because the server is useful without updates too.
func (u *Updates) Run(ctx context.Context) error {
	if err := u.finishLast(ctx); err != nil {
		return nil
	}
	if err := u.cleanInbox(ctx); err != nil {
		slog.Error("deleting the last update's files", "error", err)
	}
	ticker := time.NewTicker(u.timing.tick)
	defer ticker.Stop()
	nextLook := time.Now().Add(u.timing.firstLook)
	for {
		var looked chan<- error
		select {
		case <-ctx.Done():
			return nil
		case looked = <-u.asked:
		case <-ticker.C:
		}
		now := time.Now()
		if u.options.IsInUse() {
			u.lastUsed = now
		}
		if looked != nil {
			err := u.look(ctx)
			if err == nil && u.options.IsMoving() {
				err = errMoving
			}
			if err != nil {
				u.failed(err)
			}
			// Before answering, so that whoever asked doesn't see how the last one ended.
			willInstall := err == nil && u.hasNewer() && u.begin()
			looked <- err
			if willInstall {
				u.install(ctx, true)
			}
			continue
		}
		if !now.Before(nextLook) {
			// The randomness keeps every server from downloading a release at the same moment.
			nextLook = now.Add(u.timing.look/2 + rand.N(u.timing.look))
			if err := u.look(ctx); err != nil && ctx.Err() == nil {
				slog.Warn("looking for a newer version", "error", err)
			}
		}
		if u.isDue(now) && u.begin() {
			u.install(ctx, false)
		}
	}
}

func (u *Updates) look(ctx context.Context) error {
	latest, err := u.options.Source.Latest(ctx)
	if err != nil {
		return fmt.Errorf("the newest version couldn't be looked up: %w", err)
	}
	u.latest = latest
	if latest.Version != u.plan.Version {
		u.plan = plan{Version: latest.Version, SeenAt: time.Now()}
		if err := u.savePlan(ctx); err != nil {
			return err
		}
	}
	u.change(func(s *Status) {
		if s.Latest = latest.Version; !u.hasNewer() {
			*s = Status{Latest: u.options.Version}
		}
	})
	return nil
}

func (u *Updates) hasNewer() bool {
	return u.latest.Version != "" && release.IsNewer(u.latest.Version, u.options.Version)
}

func (u *Updates) isDue(now time.Time) bool {
	if !u.hasNewer() || u.plan.Tries >= mostTries || now.Before(u.plan.NextTry) || u.options.IsMoving() {
		return false
	}
	return now.Sub(u.lastUsed) >= u.timing.quiet || now.Sub(u.plan.SeenAt) >= u.timing.mostDelay
}

func (u *Updates) failed(err error) {
	u.change(func(s *Status) { s.State, s.Problem = Failed, err.Error() })
}

func (u *Updates) enter(state State) {
	u.change(func(s *Status) { s.State, s.Problem = state, "" })
}

// install is for after begin.
func (u *Updates) install(ctx context.Context, isAsked bool) {
	slog.Info("updating", "to", u.latest.Version)
	id, err := u.prepare(ctx)
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		slog.Error("preparing an update", "error", err)
		u.stumble(ctx)
		if isAsked {
			u.failed(err)
		} else {
			// It's tried again soon, and nobody is waiting for it.
			u.enter(Idle)
		}
		return
	}
	if err := u.handOver(ctx, id); err != nil && ctx.Err() == nil {
		slog.Error("updating", "error", err)
		u.failed(err)
		if err := u.cleanInbox(ctx); err != nil {
			slog.Error("deleting an update that didn't work", "error", err)
		}
	}
}

// stumble waits longer each time, because a try can make a backup, and new backups replace old ones.
func (u *Updates) stumble(ctx context.Context) {
	wait := u.timing.retryDownload
	for range u.plan.Stumbles {
		wait = min(2*wait, u.timing.retry)
	}
	u.plan.Stumbles++
	u.plan.NextTry = time.Now().Add(wait)
	if err := errors.Join(u.savePlan(ctx), u.cleanInbox(ctx)); err != nil {
		slog.Error("preparing an update", "error", err)
	}
}

func (u *Updates) cleanInbox(ctx context.Context) error {
	last, err := u.options.LastUpdate()
	if err != nil {
		return err
	}
	if err := backup.CheckRemoval(ctx, u.options.Dir, u.options.Inbox); err != nil {
		return err
	}
	return updater.Clean(ctx, u.options.Inbox, last)
}

// prepare fills the inbox.
func (u *Updates) prepare(ctx context.Context) (id string, err error) {
	if err := u.options.BackUp(ctx); err != nil {
		return "", fmt.Errorf("backing up the records: %w", err)
	}
	u.enter(Installing)
	if err := backup.CheckRemoval(ctx, u.options.Dir, u.options.Inbox); err != nil {
		return "", err
	}
	if err := fileswap.RemoveAll(ctx, u.options.Inbox); err != nil {
		return "", err
	}
	current, err := u.options.Source.Version(ctx, u.options.Version)
	if err != nil {
		return "", fmt.Errorf("finding this version, to go back to if the new one doesn't work: %w", err)
	}
	file, err := u.options.Package()
	if err != nil {
		return "", err
	}
	for folder, r := range map[string]release.Release{updater.NewFolder: u.latest, updater.OldFolder: current} {
		if err := r.Download(ctx, file, filepath.Join(u.options.Inbox, folder)); err != nil {
			return "", err
		}
	}
	// One may have started during the download.
	if u.options.IsMoving() {
		return "", errMoving
	}
	id = uuid.NewString()
	return id, updater.Ask(ctx, u.options.Inbox, id)
}

// handOver only returns if the update fails or ctx is done, because an update that works ends this server.
func (u *Updates) handOver(ctx context.Context, id string) error {
	u.plan.Tries++
	u.plan.NextTry = time.Now().Add(u.timing.retry)
	if err := u.savePlan(ctx); err != nil {
		return err
	}
	u.enter(Restarting)
	if err := u.options.Start(ctx, u.options.Inbox); err != nil {
		return fmt.Errorf("starting the updater: %w", err)
	}
	waiting, cancel := context.WithTimeout(ctx, u.timing.answer)
	defer cancel()
	var last updater.State
	err := u.waitForUpdater(waiting, func() bool {
		var err error
		last, err = u.options.LastUpdate()
		// The updater may be writing it.
		return err == nil && last.RequestID == id && last.Phase == updater.Failed
	})
	switch {
	case err == nil:
		return errors.New(last.Problem)
	case ctx.Err() != nil:
		return ctx.Err()
	default:
		return errors.New("the updater didn't do anything")
	}
}
