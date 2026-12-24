package control

import (
	"context"
	"errors"
	"fmt"
	"time"

	"connectrpc.com/connect"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

const (
	// Changing a large database for a new version can take minutes, but then it isn't a person who starts the server.
	startLimit = time.Minute
	stopLimit  = 30 * time.Second
	poll       = 200 * time.Millisecond
)

// StartInstalled starts the installed server, and waits until it answers. Only for a Client of that server's data folder.
func (c Client) StartInstalled(ctx context.Context) error {
	if err := background.Start(); err != nil {
		return fmt.Errorf("starting %s: %w", edition.Current.Title, err)
	}
	ctx, cancel := context.WithTimeout(ctx, startLimit)
	defer cancel()
	return c.waitFor(ctx, "it was started but doesn't answer", func(err error) bool {
		// The server also runs if it turns this person away, who may start it all the same.
		return err == nil || connect.CodeOf(err) == connect.CodePermissionDenied
	})
}

// WaitUntilStopped is for after Stop, which answers before the server has stopped.
func (c Client) WaitUntilStopped(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, stopLimit)
	defer cancel()
	return c.waitFor(ctx, "it hasn't stopped", func(err error) bool {
		return errors.Is(err, ErrNotRunning) && background.InstalledState() != background.Stopping
	})
}

func (c Client) waitFor(ctx context.Context, problem string, isDone func(error) bool) error {
	for {
		_, err := c.GetStatus(ctx, &controlv1.GetStatusRequest{WithoutPairingCode: true})
		if isDone(err) {
			return nil
		}
		select {
		case <-ctx.Done():
			return errors.Join(errors.New(problem), err)
		case <-time.After(poll):
		}
	}
}
