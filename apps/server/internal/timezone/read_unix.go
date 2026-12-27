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
	if zone, isSet := os.LookupEnv("TZ"); isSet {
		zone = strings.TrimPrefix(zone, ":")
		if filepath.IsAbs(zone) {
			return nameIn(zone)
		}
		return cmp.Or(zone, "UTC")
	}
	if target, err := os.Readlink(filepath.Join(etc, "localtime")); err == nil {
		if name := nameIn(target); name != "" {
			return name
		}
	}
	// Some Linux systems copy the zone's file instead of linking to it, and write down its name here.
	name, _ := os.ReadFile(filepath.Join(etc, "timezone"))
	return strings.TrimSpace(string(name))
}
