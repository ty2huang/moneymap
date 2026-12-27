package background

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// checkNoMounts refuses a folder that has another drive or folder mounted in it, because deleting would empty that too.
func checkNoMounts(folder string) error {
	real, err := filepath.EvalSymlinks(folder)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	mounts, err := os.ReadFile("/proc/self/mountinfo")
	if err != nil {
		return err
	}
	if mount := mountIn(real, string(mounts)); mount != "" {
		return fmt.Errorf("another drive or folder is mounted at %s, and would be emptied; unmount it first", mount)
	}
	return nil
}

// These are how mountinfo writes characters that would break its lines apart.
var unescapeMount = strings.NewReplacer(`\040`, " ", `\011`, "\t", `\012`, "\n", `\134`, `\`)

// mountIn is the first of the mounts that's the folder or in it, or empty. mounts is the content of
// https://man7.org/linux/man-pages/man5/proc_pid_mountinfo.5.html
func mountIn(folder, mounts string) string {
	for line := range strings.Lines(mounts) {
		fields := strings.SplitN(line, " ", 6)
		if len(fields) < 6 {
			continue
		}
		mount := unescapeMount.Replace(fields[4])
		if relative, err := filepath.Rel(folder, mount); err == nil && filepath.IsLocal(relative) {
			return mount
		}
	}
	return ""
}
