package store

import "time"

// These take dates that have already been checked.

func dateOf(on string) time.Time {
	date, _ := time.Parse(time.DateOnly, on)
	return date
}

func dayBefore(on string) string { return dateOf(on).AddDate(0, 0, -1).Format(time.DateOnly) }

func daysBetween(from, to string) int64 { return int64(dateOf(to).Sub(dateOf(from)).Hours() / 24) }
