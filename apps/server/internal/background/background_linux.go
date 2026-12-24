package background

import (
	"bytes"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"text/template"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

const (
	unit = "moneymap-server.service"
	// %h is the home folder in unit files. Written out, it could have characters that mean something else there.
	copyInUnit = "%h/.local/bin/moneymap-server"
)

//go:embed moneymap-server.service
var unitText string

var unitTemplate = template.Must(template.New(unit).Parse(unitText))

// The service runs as the person who installs it, so that it can write backups to any folder they can.
type files struct {
	program, unit, data string
}

func findFiles() (files, error) {
	if edition.Current.IsStaging {
		return files{}, errors.New("on Linux, " + edition.Current.Title + " can't be installed, and only runs in a terminal")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return files{}, err
	}
	// Not the XDG variables: systemd doesn't see the ones a terminal sets, and the unit file has the data folder too.
	return files{
		program: filepath.Join(home, ".local", "bin", "moneymap-server"),
		unit:    filepath.Join(home, ".config", "systemd", "user", unit),
		data:    filepath.Join(home, ".local", "share", "moneymap"),
	}, nil
}

// DataFolder is where the installed server keeps its records.
func DataFolder() (string, error) {
	f, err := findFiles()
	return f.data, err
}

// Run runs the server. systemd needs nothing more from it than a terminal does.
func Run(run Runner) error { return runInTerminal(run) }

// Install runs this program as a systemd service of the person who calls it. It runs a copy, unless this one came with
// a package, which updates it in place. If it's already installed, this replaces it and keeps its data. address is where
// the server listens unless told otherwise.
func Install(address string) error {
	f, err := prepare()
	if err != nil {
		return err
	}
	if err := stayOnAfterSignOut(); err != nil {
		return err
	}
	wasRunning := systemctl("is-active", unit) == nil
	if wasRunning {
		if err := systemctl("stop", unit); err != nil {
			return err
		}
	}
	programInUnit, err := putProgram(f, address)
	if err != nil {
		if wasRunning {
			err = errors.Join(err, systemctl("start", unit))
		}
		return err
	}
	if err := startService(f, programInUnit); err != nil {
		return err
	}
	if err := putUpdater(f, programInUnit); err != nil {
		return fmt.Errorf("the server is running, but it can't update itself: %w", err)
	}
	if err := waitUntilUp(address); err != nil {
		return fmt.Errorf("the server was installed but isn't answering; see journalctl --user -u %s: %w", unit, err)
	}
	printInstalled(address, f.data)
	return nil
}

// Uninstall removes the service and the program, and keeps the records. It leaves lingering on, because other programs
// may need it.
func Uninstall() error {
	f, err := prepare()
	if err != nil {
		return err
	}
	// First, because an update that's going on would start the server again.
	if err := removeUpdater(f); err != nil {
		return err
	}
	if _, err := os.Stat(f.unit); err == nil {
		if err := systemctl("disable", "--now", unit); err != nil {
			return err
		}
	}
	for _, path := range []string{f.unit, f.program} {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	if err := systemctl("daemon-reload"); err != nil {
		return err
	}
	printUninstalled(f.data)
	return nil
}

func prepare() (files, error) {
	// The check that systemd recommends: https://www.freedesktop.org/software/systemd/man/latest/sd_booted.html
	if _, err := os.Stat("/run/systemd/system"); err != nil {
		return files{}, errors.New("running in the background needs a Linux system that uses systemd")
	}
	if os.Geteuid() == 0 {
		return files{}, errors.New("run this as yourself, without sudo: the server runs as the person who installs it")
	}
	return findFiles()
}

// stayOnAfterSignOut also makes the person's services start with the computer.
func stayOnAfterSignOut() error {
	user := strconv.Itoa(os.Getuid())
	// Turning it on again can be refused even when an administrator already did it.
	if out, err := exec.Command("loginctl", "show-user", user, "--property=Linger", "--value").Output(); err == nil &&
		strings.TrimSpace(string(out)) == "yes" {
		return nil
	}
	if err := command("loginctl", "enable-linger"); err != nil {
		return fmt.Errorf("this computer doesn't let you keep programs running after you sign out; "+
			"run this, then install again:\n  sudo loginctl enable-linger %s\n%w", user, err)
	}
	return nil
}

// Linux lets a running program be replaced.
var replaceRunning = fileswap.Rename

func putProgram(f files, address string) (programInUnit string, err error) {
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	if !isPackaged(self) {
		return copyInUnit, replaceProgram(f.program, address)
	}
	if err := checkFree(address); err != nil {
		return "", err
	}
	// Terminals would find an older copy in the home folder first.
	if err := os.Remove(f.program); err != nil && !os.IsNotExist(err) {
		return "", err
	}
	return self, nil
}

func startService(f files, programInUnit string) error {
	if err := writeUnit(unitTemplate, f.unit, programInUnit); err != nil {
		return err
	}
	if err := systemctl("daemon-reload"); err != nil {
		return err
	}
	return systemctl("enable", "--now", unit)
}

func writeUnit(unit *template.Template, path, programInUnit string) error {
	var text bytes.Buffer
	if err := unit.Execute(&text, programInUnit); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return fileswap.Write(context.Background(), path, text.Bytes())
}

func systemctl(args ...string) error {
	_, err := askSystemd(args...)
	return err
}

func askSystemd(args ...string) (string, error) {
	// Terminals that didn't sign in, such as ones opened with su, don't have it, and systemctl needs it.
	if os.Getenv("XDG_RUNTIME_DIR") == "" {
		if err := os.Setenv("XDG_RUNTIME_DIR", "/run/user/"+strconv.Itoa(os.Getuid())); err != nil {
			return "", err
		}
	}
	return output("systemctl", append([]string{"--user"}, args...)...)
}

func command(name string, args ...string) error {
	_, err := output(name, args...)
	return err
}

func output(name string, args ...string) (string, error) {
	out, err := exec.Command(name, args...).CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("%s %s: %w: %s", name, strings.Join(args, " "), err, strings.TrimSpace(string(out)))
	}
	return string(out), nil
}
