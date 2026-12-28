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
	zone, err := Load(name)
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
		{"Asia/Kolkata", 5.5 * hour, "Asia/Kolkata"},
		{"America/St_Johns", -3.5 * hour, "-03:30"},
		{"Australia/Lord_Howe", 10.5 * hour, "+10:30"},
		{"Africa/Casablanca", hour, "Etc/GMT-1"}, // Its clocks change for Ramadan.
		{"", -5 * hour, "Etc/GMT+5"},
		{"", 0, "UTC"},
	} {
		got := withoutDaylightSaving(test.name, test.offset)
		if got != test.want {
			t.Errorf("%s at %d is %s, not %s", test.name, test.offset, got, test.want)
		}
		zone, err := Load(got)
		if err != nil {
			t.Fatal(err)
		}
		for month := range 12 {
			day := time.Now().AddDate(0, month, 0).In(zone)
			if _, offset := day.Zone(); offset != test.offset {
				t.Errorf("%s is %d on %s, not %d", got, offset, day.Format(time.DateOnly), test.offset)
			}
		}
	}
}

func TestWhenTheClocksChange(t *testing.T) {
	now := time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC)
	for zone, atLeast := range map[string]int{"America/Toronto": 20, "Australia/Sydney": 20, "America/Asuncion": 1, "-03:30": 1, "UTC": 1} {
		location, err := Load(zone)
		if err != nil {
			t.Fatal(err)
		}
		spans := Spans(location, now)
		if len(spans) < atLeast {
			t.Errorf("%s has %d spans", zone, len(spans))
		}
		for i, span := range spans[1:] {
			if span.Offset == spans[i].Offset {
				t.Errorf("%s changes nothing at %s", zone, span.Since)
			}
		}
		for day := time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC); day.Before(now.AddDate(10, 0, 0)); day = day.Add(6 * time.Hour) {
			for len(spans) > 1 && !spans[1].Since.After(day) {
				spans = spans[1:]
			}
			if _, want := day.In(location).Zone(); spans[0].Offset != want || spans[0].Since.After(day) {
				t.Fatalf("in %s it's %v at %s, not %d", zone, spans[0], day, want)
			}
		}
	}
}

func TestWhatIsATimeZone(t *testing.T) {
	for _, zone := range []string{"America/Toronto", "UTC", "Etc/GMT+5", "-03:30", "+10:30", "+23:59"} {
		if location, err := Load(zone); err != nil || location.String() != zone {
			t.Errorf("%s is %v (%v)", zone, location, err)
		}
	}
	for _, zone := range []string{"", "Local", "Nowhere", "-3:30", "-03:30 ", "+24:00", "-24:00", "+05:60", "+25:00"} {
		if location, err := Load(zone); err == nil {
			t.Errorf("%q is %v", zone, location)
		}
	}
}
