package backup

import (
	"context"
	"errors"
	"testing"
	"time"

	"golang.org/x/sync/singleflight"
)

func TestADriveThatDoesntAnswerIsAskedOnce(t *testing.T) {
	var group singleflight.Group
	answer := make(chan struct{})
	asked := make(chan struct{}, 10)
	ask := func(limit time.Duration) (string, error) {
		ctx, cancel := context.WithTimeout(t.Context(), limit)
		defer cancel()
		return soon(ctx, &group, "drive", func() (string, error) {
			asked <- struct{}{}
			<-answer
			return "here", nil
		})
	}
	for range 3 {
		if _, err := ask(10 * time.Millisecond); !errors.Is(err, context.DeadlineExceeded) {
			t.Errorf("got %v", err)
		}
	}
	time.AfterFunc(10*time.Millisecond, func() { close(answer) })
	if got, err := ask(10 * time.Second); err != nil || got != "here" || len(asked) != 1 {
		t.Errorf("got %q and %v after asking %d times", got, err, len(asked))
	}
}
