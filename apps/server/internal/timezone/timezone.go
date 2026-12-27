// Package timezone finds the time zone that this computer is set to.
package timezone

import (
	"strings"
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

// nameIn finds the name in the path of a time zone's file, such as /usr/share/zoneinfo/America/Toronto.
func nameIn(path string) string {
	_, name, _ := strings.Cut(path, "zoneinfo/")
	// Some computers have two more copies of every zone, whose names browsers don't know.
	for _, folder := range []string{"posix/", "right/"} {
		name = strings.TrimPrefix(name, folder)
	}
	return name
}
