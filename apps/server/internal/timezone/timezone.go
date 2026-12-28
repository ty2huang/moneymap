// Package timezone finds the time zone that this computer is set to.
package timezone

import (
	"fmt"
	"time"
	_ "time/tzdata" // Windows has no time zone database that Go can read.
)

const offsetLayout = "-07:00"

// Load takes an IANA name, such as America/Toronto, or how far a zone always is from UTC, such as -03:30.
func Load(zone string) (*time.Location, error) {
	// Parse also takes 24 hours and 60 minutes.
	if at, err := time.Parse(offsetLayout, zone); err == nil && at.Format(offsetLayout) == zone && zone[1:] < "24:00" {
		_, offset := at.Zone()
		return time.FixedZone(zone, offset), nil
	}
	location, err := time.LoadLocation(zone)
	// Go also accepts "" for UTC, and "Local".
	if err != nil || zone == "" || zone == "Local" {
		return nil, fmt.Errorf("%q isn't a time zone, such as America/Toronto", zone)
	}
	return location, nil
}

// A Span is a time in which a zone's clocks don't change.
type Span struct {
	Since  time.Time
	Offset int // seconds east of UTC
}

func (s Span) Equal(other Span) bool { return s.Since.Equal(other.Since) && s.Offset == other.Offset }

// Spans gives the zone's from 2026, before which MoneyMap recorded nothing, until years ahead. It's for clients, whose own
// rules for the zone can be old or missing.
func Spans(zone *time.Location, now time.Time) []Span {
	since, last := time.Date(2026, 1, 1, 0, 0, 0, 0, zone), now.AddDate(10, 0, 0)
	var spans []Span
	for {
		// Go also ends its bounds at some new years, when the offset stays the same.
		if _, offset := since.Zone(); len(spans) == 0 || spans[len(spans)-1].Offset != offset {
			spans = append(spans, Span{since, offset})
		}
		_, next := since.ZoneBounds()
		if next.IsZero() || next.After(last) {
			return spans
		}
		if !next.After(since) {
			// Go 1.27.0 gives this for the last day of a leap year.
			next = since.AddDate(0, 0, 1)
		}
		since = next
	}
}

// OfComputer looks again every time, because someone can change the setting while the server runs. It returns what Load
// takes, or "" if it can't tell. On Windows, where one zone can have more than one IANA name, it returns last if that's
// one of them.
func OfComputer(last string) string {
	zone := read(last)
	if _, err := Load(zone); err != nil {
		return ""
	}
	return zone
}

// withoutDaylightSaving is for a computer that stays offset seconds east of UTC all year, although it's set to the named
// zone.
func withoutDaylightSaving(name string, offset int) string {
	now := time.Now()
	if zone, err := Load(name); err == nil {
		_, current := now.In(zone).Zone()
		if _, nextChange := now.In(zone).ZoneBounds(); current == offset && nextChange.IsZero() {
			return name
		}
	}
	switch {
	case offset == 0:
		return "UTC"
	case offset%3600 != 0:
		return now.In(time.FixedZone("", offset)).Format(offsetLayout)
	}
	// These names have the sign the other way around: Etc/GMT+5 is UTC−5. See https://data.iana.org/time-zones/tzdb/etcetera
	return fmt.Sprintf("Etc/GMT%+d", -offset/3600)
}
