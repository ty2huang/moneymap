//go:build unix

package timezone

import (
	"cmp"
	"os"
	"path/filepath"
	"strings"
)

func read(string) string { return readFrom("/etc") }

func readFrom(etc string) string {
	localtime := filepath.Join(etc, "localtime")
	if zone, isSet := os.LookupEnv("TZ"); isSet {
		zone = strings.TrimPrefix(zone, ":")
		if !filepath.IsAbs(zone) {
			return cmp.Or(withoutCopy(zone), "UTC")
		}
		if filepath.Clean(zone) != localtime {
			return nameOfFile(zone)
		}
	}
	if name := nameOfFile(localtime); name != "" {
		return name
	}
	// Some Linux systems copy the zone's file instead of linking to it, and write down its name here.
	name, _ := os.ReadFile(filepath.Join(etc, "timezone"))
	return withoutCopy(strings.TrimSpace(string(name)))
}

// nameOfFile finds the name of a time zone in the path of its file, such as /usr/share/zoneinfo/America/Toronto, or else
// in what that links to.
func nameOfFile(path string) string {
	const mostLinks = 40 // as many as Linux follows, in case they go in a circle
	for range mostLinks {
		if _, name, _ := strings.Cut(path, "zoneinfo/"); name != "" {
			return withoutCopy(name)
		}
		target, err := os.Readlink(path)
		if err != nil {
			return ""
		}
		if !filepath.IsAbs(target) {
			target = filepath.Join(filepath.Dir(path), target)
		}
		path = target
	}
	return ""
}

// Some computers have two more copies of every zone, whose names browsers don't know.
func withoutCopy(name string) string {
	return strings.TrimPrefix(strings.TrimPrefix(name, "posix/"), "right/")
}
