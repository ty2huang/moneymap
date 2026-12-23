package backup

import (
	"errors"
	"time"
)

type Schedule struct {
	Weekly  bool         `json:"weekly"`
	Weekday time.Weekday `json:"weekday"` // only for Weekly
	Hour    int          `json:"hour"`
}

var defaultSchedule = Schedule{Hour: 3}

var ErrBadSchedule = errors.New("the schedule needs an hour from 0 to 23 and a weekday from 0 to 6")

func (s Schedule) check() error {
	if s.Hour < 0 || s.Hour > 23 || s.Weekday < time.Sunday || s.Weekday > time.Saturday {
		return ErrBadSchedule
	}
	return nil
}

func (s Schedule) days() int {
	if s.Weekly {
		return 7
	}
	return 1
}

// next is the first time after now, in now's time zone.
func (s Schedule) next(now time.Time) time.Time {
	year, month, day := now.Date()
	if s.Weekly {
		day += int(s.Weekday - now.Weekday())
	}
	at := time.Date(year, month, day, s.Hour, 0, 0, 0, now.Location())
	for !at.After(now) {
		day += s.days()
		at = time.Date(year, month, day, s.Hour, 0, 0, 0, now.Location())
	}
	return at
}

// latest is the last time that isn't after now.
func (s Schedule) latest(now time.Time) time.Time {
	year, month, day := s.next(now).Date()
	return time.Date(year, month, day-s.days(), s.Hour, 0, 0, 0, now.Location())
}
