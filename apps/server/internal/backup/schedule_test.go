package backup

import (
	"testing"
	"time"
)

func TestSchedule(t *testing.T) {
	zone, err := time.LoadLocation("America/Toronto")
	if err != nil {
		t.Fatal(err)
	}
	at := func(text string) time.Time {
		parsed, err := time.ParseInLocation("2006-01-02 15:04", text, zone)
		if err != nil {
			t.Fatal(err)
		}
		return parsed
	}
	daily, fridays := Schedule{Hour: 3}, Schedule{Weekly: true, Weekday: time.Friday, Hour: 22}
	for name, c := range map[string]struct {
		schedule          Schedule
		now, latest, next string
	}{
		"before today's":        {daily, "2026-06-10 02:59", "2026-06-09 03:00", "2026-06-10 03:00"},
		"exactly then":          {daily, "2026-06-10 03:00", "2026-06-10 03:00", "2026-06-11 03:00"},
		"over a new year":       {daily, "2027-01-01 01:00", "2026-12-31 03:00", "2027-01-01 03:00"},
		"earlier in the week":   {fridays, "2026-06-10 12:00", "2026-06-05 22:00", "2026-06-12 22:00"},
		"later in the week":     {fridays, "2026-06-13 12:00", "2026-06-12 22:00", "2026-06-19 22:00"},
		"that day":              {fridays, "2026-06-12 21:00", "2026-06-05 22:00", "2026-06-12 22:00"},
		"the clocks go forward": {daily, "2026-03-08 12:00", "2026-03-08 03:00", "2026-03-09 03:00"},
	} {
		t.Run(name, func(t *testing.T) {
			now := at(c.now)
			if got := c.schedule.latest(now); !got.Equal(at(c.latest)) {
				t.Errorf("latest is %v, not %s", got, c.latest)
			}
			if got := c.schedule.next(now); !got.Equal(at(c.next)) {
				t.Errorf("next is %v, not %s", got, c.next)
			}
		})
	}
}
