package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/release"
)

type Updater struct {
	// Dir is the updater's own folder. Accounts with fewer rights than the updater must not be able to change it.
	Dir   string
	Inbox Inbox
	Keys  release.Keys
	// Version is the one that's installed, which this program has to be too.
	Version string
	// Package is the name of the file in a release that installs this kind of server.
	Package string
	// Install runs that file. It works for older versions too, and for one that was installed halfway.
	Install func(ctx context.Context, path string) error
	// Installed is the version of the program that's installed, whether or not it's running.
	Installed func(ctx context.Context) (string, error)
	// Health is the address that answers with the version of the server that's running, once it works.
	Health string

	timing timing
}

type timing struct {
	start  time.Duration // for the server to work after it's installed
	steady time.Duration // for it to keep working
	poll   time.Duration
	retry  time.Duration
}

// A new version can take a while to change a large database before it answers.
var defaultTiming = timing{start: 5 * time.Minute, steady: 20 * time.Second, poll: time.Second, retry: 15 * time.Second}

const (
	mostStarts   = 3
	goBackTries  = 3
	installLimit = 30 * time.Minute
)

func New(u Updater) *Updater {
	u.timing = defaultTiming
	return &u
}

// HasWork is whether Run would do anything.
func (u *Updater) HasWork() (bool, error) {
	state, err := ReadState(u.Dir)
	if err != nil || state.Phase == Installing || state.Phase == GoingBack {
		return true, nil
	}
	_, isNew, err := u.asked(state)
	return isNew, err
}

func (u *Updater) asked(last State) (asked request, isNew bool, err error) {
	downloads, err := u.Inbox.downloads()
	if err != nil {
		return asked, false, err
	}
	data, err := downloads.read(requestName)
	if errors.Is(err, fs.ErrNotExist) {
		return asked, false, nil
	}
	asked = parseRequest(data)
	return asked, err == nil && asked.ID != "" && asked.ID != last.RequestID, err
}

// Run finishes an update that was cut off, such as by a power cut, and then does what the inbox asks. Only one can run at
// a time.
func (u *Updater) Run(ctx context.Context) error {
	if err := os.MkdirAll(u.Dir, 0o755); err != nil {
		return err
	}
	state, err := ReadState(u.Dir)
	if err != nil {
		// Without it, nothing says that an update was going on.
		slog.Error("ignoring the state of the last update", "error", err)
		state = State{}
		// The server waits until it can read it.
		if err := state.save(ctx, u.Dir); err != nil {
			return err
		}
	}
	switch state.Phase {
	case Installing:
		state, err = u.update(ctx, state)
	case GoingBack:
		state, err = u.goBack(ctx, state)
	default:
		err = nil
	}
	// The server can ask again as soon as it runs, which is before this is done.
	for err == nil {
		asked, isNew, askedErr := u.asked(state)
		if askedErr != nil || !isNew {
			return askedErr
		}
		state, err = u.answer(ctx, asked, state)
	}
	return err
}

func (u *Updater) answer(ctx context.Context, asked request, last State) (State, error) {
	state := State{RequestID: asked.ID, From: u.Version, To: last.To, Package: u.Package}
	var err error
	if state.To, err = u.take(ctx); err != nil {
		state.Phase, state.Problem = Failed, err.Error()
		return state, errors.Join(err, u.finish(ctx, state))
	}
	return u.update(ctx, state)
}

// update starts from the beginning if it was cut off, because an installer that was stopped halfway can leave a server
// that works without everything else that it installs.
func (u *Updater) update(ctx context.Context, state State) (State, error) {
	if state.Phase, state.Starts = Installing, state.Starts+1; state.Starts > mostStarts {
		state.Problem = fmt.Sprintf("the update was cut off %d times", mostStarts)
		return u.goBack(ctx, state)
	}
	if err := state.save(ctx, u.Dir); err != nil {
		return state, err
	}
	slog.Info("updating", "from", state.From, "to", state.To)
	err := u.install(ctx, NewFolder, state)
	if err == nil {
		err = u.waitForServer(ctx, state.To)
	}
	if ctx.Err() != nil {
		// The computer is shutting down, and the update starts again once it's back.
		return state, ctx.Err()
	}
	if err != nil {
		state.Problem = err.Error()
		if u.isUntouched(ctx, state.From) {
			state.Phase = Failed
			return state, u.finish(ctx, state)
		}
		return u.goBack(ctx, state)
	}
	state.Phase = Updated
	return state, u.finish(ctx, state)
}

// install gives up on an installer that hangs, such as one waiting for an answer that nobody can give.
func (u *Updater) install(ctx context.Context, folder string, state State) error {
	ctx, cancel := context.WithTimeout(ctx, installLimit)
	defer cancel()
	return u.Install(ctx, filepath.Join(u.Dir, folder, state.Package))
}

// isUntouched is whether the installer failed before it changed anything, such as when another one was busy.
func (u *Updater) isUntouched(ctx context.Context, version string) bool {
	installed, err := u.Installed(ctx)
	return err == nil && installed == version && u.isRunning(ctx, version) == nil
}

// take copies the packages out of the inbox, and checks the copies, which the server can't change anymore.
func (u *Updater) take(ctx context.Context) (version string, err error) {
	downloads, err := u.Inbox.downloads()
	if err != nil {
		return "", err
	}
	newer, err := u.takeRelease(ctx, downloads, NewFolder)
	if err != nil {
		return "", err
	}
	if !release.IsNewer(newer.Version, u.Version) {
		return newer.Version, fmt.Errorf("version %s isn't newer than %s", newer.Version, u.Version)
	}
	old, err := u.takeRelease(ctx, downloads, OldFolder)
	if err != nil {
		return newer.Version, err
	}
	if old.Version != u.Version {
		return newer.Version, fmt.Errorf("the version to go back to is %s, and not %s", old.Version, u.Version)
	}
	return newer.Version, nil
}

func (u *Updater) takeRelease(ctx context.Context, downloads Inbox, folder string) (release.Manifest, error) {
	signed, err := downloads.read(filepath.Join(folder, release.ManifestName))
	if err != nil {
		return release.Manifest{}, err
	}
	m, err := u.Keys.Read(signed)
	if err != nil {
		return release.Manifest{}, err
	}
	file, err := m.File(u.Package)
	if err != nil {
		return m, err
	}
	to := filepath.Join(u.Dir, folder)
	if err := errors.Join(fileswap.RemoveAll(ctx, to), os.MkdirAll(to, 0o755)); err != nil {
		return m, err
	}
	from, err := downloads.open(filepath.Join(folder, u.Package))
	if err != nil {
		return m, err
	}
	defer func() { _ = from.Close() }()
	return m, file.CopyTo(filepath.Join(to, u.Package), from)
}

func (u *Updater) goBack(ctx context.Context, state State) (State, error) {
	slog.Error("the update didn't work, so going back", "to", state.From, "problem", state.Problem)
	state.Phase = GoingBack
	if err := state.save(ctx, u.Dir); err != nil {
		return state, err
	}
	for try := 1; ; try++ {
		err := u.install(ctx, OldFolder, state)
		if err == nil {
			err = u.waitForServer(ctx, state.From)
		}
		if err == nil {
			state.Phase = Failed
			return state, u.finish(ctx, state)
		}
		if ctx.Err() != nil || try == goBackTries {
			// The state stays as it is, so it's tried again when the computer restarts.
			return state, fmt.Errorf("going back to version %s: %w", state.From, err)
		}
		slog.Error("going back didn't work", "error", err, "retryIn", u.timing.retry)
		if err := sleep(ctx, u.timing.retry); err != nil {
			return state, err
		}
	}
}

func (u *Updater) finish(ctx context.Context, state State) error {
	if err := state.save(ctx, u.Dir); err != nil {
		return err
	}
	if state.Phase == Updated {
		u.Version = state.To
	} else {
		u.Version = state.From
	}
	slog.Info("the update ended", "to", state.To, "result", state.Phase, "problem", state.Problem)
	return errors.Join(
		fileswap.RemoveAll(ctx, filepath.Join(u.Dir, NewFolder)),
		fileswap.RemoveAll(ctx, filepath.Join(u.Dir, OldFolder)),
	)
}

// waitForServer returns once the version has worked for a while.
func (u *Updater) waitForServer(ctx context.Context, version string) error {
	deadline := time.Now().Add(u.timing.start)
	var since time.Time
	for {
		err := u.isRunning(ctx, version)
		switch {
		case err != nil && time.Now().After(deadline):
			return err
		case err != nil:
			since = time.Time{}
		case since.IsZero():
			since = time.Now()
		case time.Since(since) >= u.timing.steady:
			return nil
		}
		if err := sleep(ctx, u.timing.poll); err != nil {
			return err
		}
	}
}

func (u *Updater) isRunning(ctx context.Context, version string) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, u.Health, nil)
	if err != nil {
		return err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return fmt.Errorf("the server doesn't answer: %w", err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("the server answers %s", response.Status)
	}
	var health struct{ Version string }
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<16)).Decode(&health); err != nil {
		return err
	}
	if health.Version != version {
		return fmt.Errorf("version %q is running", health.Version)
	}
	return nil
}

func sleep(ctx context.Context, d time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}
