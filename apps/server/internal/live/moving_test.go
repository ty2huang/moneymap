package live

import (
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func TestAMoveThatDoesntEndLetsAnOwnerBackIn(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var move moveOut
		change := func() error { return nil }
		if err := move.beforeSending(change); err != nil {
			t.Errorf("got %v before there's a copy", err)
		}
		// A computer that can't use its copy asks for another every now and then.
		for range 10 {
			move.setSent()
			if err := move.beforeSending(change); !errors.Is(err, errBusy) {
				t.Errorf("got %v for a change that the new computer wouldn't hear of", err)
			}
			time.Sleep(takesOverWithin / 10)
		}
		move.setSent()
		if err := move.beforeSending(change); err != nil {
			t.Errorf("got %v from a move that doesn't end", err)
		}
	})
}
