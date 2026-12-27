package timezone

import (
	"testing"
	"time"
)

func TestTheComputersTimeZoneIsFound(t *testing.T) {
	name := OfComputer("")
	zone, err := time.LoadLocation(name)
	if name == "" || err != nil {
		t.Fatalf("got %q, %v", name, err)
	}
	now := time.Now()
	if got, want := now.In(zone).Format(time.DateTime), now.Format(time.DateTime); got != want {
		t.Errorf("it's %s in %s, but the computer's clock says %s", got, name, want)
	}
}
