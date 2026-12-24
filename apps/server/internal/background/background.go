// Package background runs the server as a service, which starts with the computer, before anyone signs in.
package background

import (
	"context"
	"os/signal"
	"syscall"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/updater"
)

// Runner does the server's work until ctx is done. stop makes that happen, and then the server stays stopped until a
// person starts it or the computer restarts.
type Runner func(ctx context.Context, stop func() error) error

// State is what an installed server that doesn't answer is doing.
type State int

const (
	// Down is while it starts, or if something is wrong.
	Down State = iota
	NotInstalled
	Stopping
	// Stopped is after a person stopped it.
	Stopped
	Updating
)

// The updater gives an installer 30 minutes, and the new server 5 to start.
const updateLimit = 35 * time.Minute

// isUpdating is whether the updater is replacing the server. An updater that was cut off doesn't count forever.
func isUpdating() bool {
	folder, err := UpdaterFolder()
	if err != nil {
		return false
	}
	state, err := updater.ReadState(folder)
	return err == nil && (state.Phase == updater.Installing || state.Phase == updater.GoingBack) &&
		time.Since(state.SavedAt) < updateLimit
}

func runInTerminal(run Runner) error {
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	return run(ctx, func() error {
		cancel()
		return nil
	})
}
