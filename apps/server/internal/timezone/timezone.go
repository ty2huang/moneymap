// Package timezone finds the time zone that this computer is set to.
package timezone

import (
	"fmt"
	"time"
	_ "time/tzdata" // Windows has no time zone database that Go can read.
)

const offsetLayout = "-07:00"

// Offset is at's from UTC, such as -03:30.
func Offset(at time.Time) string { return at.Format(offsetLayout) }

// Load takes an IANA name, such as America/Toronto, or an Offset.
func Load(zone string) (*time.Location, error) {
	// Parse also takes 24 hours and 60 minutes.
	if at, err := time.Parse(offsetLayout, zone); err == nil && Offset(at) == zone && zone[1:] < "24:00" {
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
	if zone, err := time.LoadLocation(name); err == nil {
		_, current := now.In(zone).Zone()
		if _, nextChange := now.In(zone).ZoneBounds(); current == offset && nextChange.IsZero() {
			return name
		}
	}
	switch {
	case offset == 0:
		return "UTC"
	case offset%3600 != 0:
		return Offset(now.In(time.FixedZone("", offset)))
	}
	// These names have the sign the other way around: Etc/GMT+5 is UTC−5. See https://data.iana.org/time-zones/tzdb/etcetera
	return fmt.Sprintf("Etc/GMT%+d", -offset/3600)
}
