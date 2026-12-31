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

func TestAnApprovalEndsOnceItsAppHeardThatItFailed(t *testing.T) {
	given := func() *approval { return &approval{outcome: make(chan error, 1)} }
	var move moveOut
	late := given()
	move.put(late)
	if move.take() != late || move.take() != nil {
		t.Fatal("two computers could try it")
	}
	if err := move.giveUp(late); !errors.Is(err, errNoComputer) {
		t.Errorf("got %v", err)
	}
	if move.giveBack(late) || move.take() != nil {
		t.Error("a computer could still use it")
	}

	used := given()
	move.put(used)
	if !move.giveBack(move.take()) {
		t.Error("it didn't count")
	}
	// The time ran out just as a computer used it.
	if err := move.giveUp(used); err != nil || move.take() != used {
		t.Errorf("got %v, or it can't be used again after a lost connection", err)
	}

	same, other := given(), given()
	move.giveBack(used)
	move.put(same)
	if err := <-same.outcome; err != nil || move.take() != used {
		t.Errorf("got %v for the code that a computer has used, or it doesn't count any more", err)
	}
	// While that computer copies them again.
	other.code = "222222"
	move.put(other)
	if !move.giveBack(used) || move.take() != other {
		t.Error("the newest code doesn't count")
	}

	first, second := given(), given()
	move.put(first)
	move.put(second)
	if err := <-first.outcome; !errors.Is(err, errNoComputer) || move.take() != second {
		t.Errorf("got %v, or the first one stays", err)
	}
}
