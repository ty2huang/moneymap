// Package background runs the server as a service, which starts with the computer, before anyone signs in.
package background

import (
	"context"
	"errors"
	"os/signal"
	"syscall"
)

var errUnsupported = errors.New("running in the background only works on Windows so far")

// Runner does the server's work until ctx is done.
type Runner func(ctx context.Context) error

func runInTerminal(run Runner) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	return run(ctx)
}
