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
	// Install runs that file. It works for older versions too.
	Install func(ctx context.Context, path string) error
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
	if err != nil {
		return true, nil
	}
	if state.Phase == Installing || state.Phase == GoingBack {
		return true, nil
	}
	asked, err := u.asked()
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	return asked.ID != state.RequestID, err
}

func (u *Updater) asked() (asked request, err error) {
	data, err := u.Inbox.read(requestName)
	if err != nil {
		return asked, err
	}
	return asked, json.Unmarshal(data, &asked)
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
	}
	switch state.Phase {
	case Installing:
		return u.resume(ctx, state)
	case GoingBack:
		return u.goBack(ctx, state)
	}
	return u.answer(ctx, state)
}

// install gives up on an installer that hangs, such as one waiting for an answer that nobody can give.
func (u *Updater) install(ctx context.Context, folder string) error {
	ctx, cancel := context.WithTimeout(ctx, installLimit)
	defer cancel()
	return u.Install(ctx, u.packagePath(folder))
}

func (u *Updater) resume(ctx context.Context, state State) error {
	version, err := u.waitForServer(ctx, state.From, state.To)
	switch {
	case ctx.Err() != nil:
		return ctx.Err()
	case err != nil:
		state.Problem = "the update was cut off: " + err.Error()
		return u.goBack(ctx, state)
	case version == state.From:
		state.Phase, state.Problem = Failed, "the update was cut off"
	default:
		state.Phase = Updated
	}
	return u.finish(ctx, state)
}

func (u *Updater) answer(ctx context.Context, last State) error {
	asked, err := u.asked()
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if asked.ID == last.RequestID {
		return nil
	}
	state := State{RequestID: asked.ID, From: u.Version, To: last.To}
	if state.To, err = u.take(ctx); err != nil {
		state.Phase, state.Problem = Failed, err.Error()
		return errors.Join(err, u.finish(ctx, state))
	}

	state.Phase = Installing
	if err := state.save(ctx, u.Dir); err != nil {
		return err
	}
	slog.Info("updating", "from", state.From, "to", state.To)
	err = u.install(ctx, NewFolder)
	if err == nil {
		_, err = u.waitForServer(ctx, state.To)
	}
	if ctx.Err() != nil {
		// The computer is shutting down, and the update goes on once it's back.
		return ctx.Err()
	}
	if err != nil {
		state.Problem = err.Error()
		return u.goBack(ctx, state)
	}
	state.Phase = Updated
	return u.finish(ctx, state)
}

func (u *Updater) packagePath(folder string) string { return filepath.Join(u.Dir, folder, u.Package) }

// take copies the packages out of the inbox, and checks the copies, which the server can't change anymore.
func (u *Updater) take(ctx context.Context) (version string, err error) {
	newer, err := u.takeRelease(ctx, NewFolder)
	if err != nil {
		return "", err
	}
	if !release.IsNewer(newer.Version, u.Version) {
		return newer.Version, fmt.Errorf("version %s isn't newer than %s", newer.Version, u.Version)
	}
	old, err := u.takeRelease(ctx, OldFolder)
	if err != nil {
		return newer.Version, err
	}
	if old.Version != u.Version {
		return newer.Version, fmt.Errorf("the version to go back to is %s, and not %s", old.Version, u.Version)
	}
	return newer.Version, nil
}

func (u *Updater) takeRelease(ctx context.Context, folder string) (release.Manifest, error) {
	signed, err := u.Inbox.read(filepath.Join(folder, release.ManifestName))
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
	from, err := u.Inbox.open(filepath.Join(folder, u.Package))
	if err != nil {
		return m, err
	}
	defer func() { _ = from.Close() }()
	return m, file.CopyTo(filepath.Join(to, u.Package), from)
}

func (u *Updater) goBack(ctx context.Context, state State) error {
	slog.Error("the update didn't work, so going back", "to", state.From, "problem", state.Problem)
	state.Phase = GoingBack
	if err := state.save(ctx, u.Dir); err != nil {
		return err
	}
	for try := 1; ; try++ {
		err := u.install(ctx, OldFolder)
		if err == nil {
			_, err = u.waitForServer(ctx, state.From)
		}
		if err == nil {
			state.Phase = Failed
			return u.finish(ctx, state)
		}
		if ctx.Err() != nil || try == goBackTries {
			// The state stays as it is, so it's tried again when the computer restarts.
			return fmt.Errorf("going back to version %s: %w", state.From, err)
		}
		slog.Error("going back didn't work", "error", err, "retryIn", u.timing.retry)
		if err := sleep(ctx, u.timing.retry); err != nil {
			return err
		}
	}
}

func (u *Updater) finish(ctx context.Context, state State) error {
	if err := state.save(ctx, u.Dir); err != nil {
		return err
	}
	slog.Info("the update ended", "to", state.To, "result", state.Phase, "problem", state.Problem)
	return errors.Join(
		fileswap.RemoveAll(ctx, filepath.Join(u.Dir, NewFolder)),
		fileswap.RemoveAll(ctx, filepath.Join(u.Dir, OldFolder)),
	)
}

// waitForServer returns which of the versions is running, once it has worked for a while.
func (u *Updater) waitForServer(ctx context.Context, versions ...string) (string, error) {
	deadline := time.Now().Add(u.timing.start)
	var steady string
	var since time.Time
	for {
		version, err := u.runningVersion(ctx, versions)
		if version != steady {
			steady, since = version, time.Now()
		}
		if steady != "" && time.Since(since) >= u.timing.steady {
			return steady, nil
		}
		if steady == "" && time.Now().After(deadline) {
			return "", err
		}
		if err := sleep(ctx, u.timing.poll); err != nil {
			return "", err
		}
	}
}

func (u *Updater) runningVersion(ctx context.Context, wanted []string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, u.Health, nil)
	if err != nil {
		return "", err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return "", fmt.Errorf("the server doesn't answer: %w", err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("the server answers %s", response.Status)
	}
	var health struct{ Version string }
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<16)).Decode(&health); err != nil {
		return "", err
	}
	for _, version := range wanted {
		if health.Version == version {
			return version, nil
		}
	}
	return "", fmt.Errorf("version %q is running", health.Version)
}

func sleep(ctx context.Context, d time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}
