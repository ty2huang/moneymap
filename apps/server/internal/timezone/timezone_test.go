package timezone

import (
	"testing"
	"time"
)

func TestTheComputersTimeZoneIsFound(t *testing.T) {
	name := OfComputer("")
	if name == "" {
		t.Skip("this computer doesn't say")
	}
	zone, err := time.LoadLocation(name)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if got, want := now.In(zone).Format(time.DateTime), now.Format(time.DateTime); got != want {
		t.Errorf("it's %s in %s, but the computer's clock says %s", got, name, want)
	}
}

func TestAComputerWithoutDaylightSaving(t *testing.T) {
	const hour = 3600
	for _, test := range []struct {
		name   string
		offset int
		want   string
	}{
		{"America/Toronto", -5 * hour, "Etc/GMT+5"},
		{"Australia/Sydney", 10 * hour, "Etc/GMT-10"},
		{"Europe/London", 0, "UTC"},
		{"America/Regina", -6 * hour, "America/Regina"},
		{"America/St_Johns", -3.5 * hour, "America/St_Johns"},
		{"Nowhere", -5 * hour, "Nowhere"},
	} {
		got := withoutDaylightSaving(test.name, test.offset)
		if got != test.want {
			t.Errorf("%s at %d is %s, not %s", test.name, test.offset, got, test.want)
		}
		if zone, err := time.LoadLocation(got); err == nil && test.offset%hour == 0 {
			if _, offset := time.Now().In(zone).Zone(); offset != test.offset {
				t.Errorf("%s is %d, not %d", got, offset, test.offset)
			}
		}
	}
}
