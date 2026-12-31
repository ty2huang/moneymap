// Package tray is what the icon in the Windows taskbar shows.
package tray

import (
	"errors"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

type Mark int

const (
	NoMark Mark = iota
	NeedsAttention
	IsStopped
)

type Health struct {
	Mark              Mark
	Text              string
	CanStop, CanStart bool
}

// How long the server can be starting or connecting before it needs attention.
const patience = time.Minute

// Watcher remembers since when something that often passes by itself is wrong.
type Watcher struct{ since time.Time }

// Look takes the answer to a GetStatus call. installed is only used if no server answered.
func (w *Watcher) Look(now time.Time, status *controlv1.GetStatusResponse, err error, installed background.State) Health {
	switch {
	case errors.Is(err, control.ErrNotRunning) && installed == background.Down:
		return w.wait(now, Health{Text: "Starting…"}, "Not running")
	case err == nil && !status.GetConnected() && status.GetWebOrigin() != "" && !isUpdating(status):
		return w.wait(now, Health{Text: "Connecting…", CanStop: canStop(status)}, "Can’t reach MoneyMap")
	}
	w.since = time.Time{}
	switch {
	case errors.Is(err, control.ErrNotRunning):
		return withoutServer(installed)
	case err != nil:
		return Health{Mark: NeedsAttention, Text: "Something went wrong"}
	}
	return withServer(status)
}

func (w *Watcher) wait(now time.Time, meanwhile Health, problem string) Health {
	if w.since.IsZero() {
		w.since = now
	}
	if now.Sub(w.since) >= patience {
		meanwhile.Mark, meanwhile.Text = NeedsAttention, problem
	}
	return meanwhile
}

func withoutServer(installed background.State) Health {
	switch installed {
	case background.Stopped:
		return Health{Mark: IsStopped, Text: "Stopped", CanStart: true}
	case background.Stopping:
		return Health{Mark: IsStopped, Text: "Stopping…"}
	case background.Updating:
		return Health{Text: "Updating…"}
	default:
		return Health{Mark: NeedsAttention, Text: "Not set up"}
	}
}

func withServer(status *controlv1.GetStatusResponse) Health {
	health := Health{CanStop: canStop(status)}
	switch {
	case isUpdating(status):
		health.Text = "Updating…"
	case status.GetMoveCode() != "":
		health.Mark, health.Text = NeedsAttention, "Waiting for you to type its code"
	case status.GetMovingIn():
		health.Text = "Your household is moving here"
	case !status.GetPaired():
		health.Mark, health.Text = NeedsAttention, "Not paired yet"
	case status.GetBackup().GetProblem() != nil:
		health.Mark, health.Text = NeedsAttention, "The last backup failed"
	case status.GetUpdate().GetState() == controlv1.UpdateState_UPDATE_STATE_FAILED:
		health.Mark, health.Text = NeedsAttention, "The update didn’t work"
	default:
		health.Text = "Your records are online"
	}
	return health
}

func canStop(status *controlv1.GetStatusResponse) bool {
	return !status.GetBackup().GetBusy() && !isUpdating(status)
}

func isUpdating(status *controlv1.GetStatusResponse) bool {
	state := status.GetUpdate().GetState()
	return state != controlv1.UpdateState_UPDATE_STATE_UNSPECIFIED && state != controlv1.UpdateState_UPDATE_STATE_FAILED
}
