// Package timezone finds the time zone that this computer is set to.
package timezone

import (
	"fmt"
	"time"
	_ "time/tzdata" // Windows has no time zone database that Go can read.
)

// OfComputer looks again every time, because someone can change the setting while the server runs. It returns an IANA
// name, such as America/Toronto, or "" if it can't tell. On Windows, where one zone can have more than one of those, it
// returns last if that's one of them.
func OfComputer(last string) string {
	name := read(last)
	if _, err := time.LoadLocation(name); err != nil || name == "Local" {
		return ""
	}
	return name
}

// withoutDaylightSaving is for a computer that stays offset seconds east of UTC all year, although it's set to the named
// zone. No name stands for every such offset, so the name stays the same for one that isn't in whole hours.
func withoutDaylightSaving(name string, offset int) string {
	zone, err := time.LoadLocation(name)
	if err != nil || offset%3600 != 0 {
		return name
	}
	year := time.Now().Year()
	_, winter := time.Date(year, time.January, 1, 0, 0, 0, 0, zone).Zone()
	_, summer := time.Date(year, time.July, 1, 0, 0, 0, 0, zone).Zone()
	if winter == offset && summer == offset {
		return name
	}
	if offset == 0 {
		return "UTC"
	}
	// These names have the sign the other way around: Etc/GMT+5 is UTC−5. See https://data.iana.org/time-zones/tzdb/etcetera
	return fmt.Sprintf("Etc/GMT%+d", -offset/3600)
}
