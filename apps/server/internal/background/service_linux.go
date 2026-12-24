package background

import (
	"os/exec"
	"strings"
)

// Start starts the installed server, and returns before it answers.
func Start() error { return systemctl("start", unit) }

// InstalledState is for when the installed server doesn't answer.
func InstalledState() State {
	out, err := exec.Command("systemctl", "--user", "show", "--property=LoadState,ActiveState,Result", unit).Output()
	if err != nil {
		return Down
	}
	return stateFrom(string(out), isUpdating())
}

func stateFrom(shown string, isUpdating bool) State {
	unit := map[string]string{}
	for line := range strings.Lines(shown) {
		name, value, _ := strings.Cut(strings.TrimSpace(line), "=")
		unit[name] = value
	}
	switch {
	case unit["LoadState"] == "not-found":
		return NotInstalled
	case isUpdating:
		return Updating
	case unit["ActiveState"] == "deactivating":
		return Stopping
	case unit["ActiveState"] == "inactive" && unit["Result"] == "success":
		return Stopped
	}
	return Down
}
