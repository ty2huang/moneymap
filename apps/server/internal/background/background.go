// Package background runs the server as a service, which starts with the computer, before anyone signs in.
package background

import (
	"context"
	"os/signal"
	"syscall"
)

// Runner does the server's work until ctx is done.
type Runner func(ctx context.Context) error

func runInTerminal(run Runner) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	return run(ctx)
}
