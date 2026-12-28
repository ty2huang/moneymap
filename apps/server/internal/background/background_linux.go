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

var (
	unit = edition.Current.Command + ".service"
	// %h is the home folder in unit files. Written out, it could have characters that mean something else there.
	copyInUnit = "%h/.local/bin/" + edition.Current.Command
)

//go:embed moneymap-server.service
var unitText string

var unitTemplate = template.Must(template.New(unit).Parse(unitText))

// The service runs as the person who installs it, so that it can write backups to any folder they can.
type files struct {
	program, unit, data string
}

func findFiles() (files, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return files{}, err
	}
	// Not the XDG variables: systemd doesn't see the ones a terminal sets, and the unit file has the data folder too.
	return files{
		program: filepath.Join(home, ".local", "bin", edition.Current.Command),
		unit:    filepath.Join(home, ".config", "systemd", "user", unit),
		data:    filepath.Join(home, ".local", "share", edition.Current.LinuxFolder),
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
	if !isPackaged(programInUnit) {
		if err := putUpdater(f, programInUnit); err != nil {
			return fmt.Errorf("the server is running, but it can't update itself: %w", err)
		}
	}
	if err := waitUntilUp(address); err != nil {
		return fmt.Errorf("the server was installed but isn't answering; see journalctl --user -u %s: %w", unit, err)
	}
	printInstalled(address, f.data)
	return nil
}

// Uninstall removes the service and the program. It leaves lingering on, because other programs may need it.
func Uninstall(o UninstallOptions) error {
	deleteData := o.DeleteData
	f, err := prepare()
	if err != nil {
		return err
	}
	if deleteData != nil {
		if err := deleteData.approve(foldersWith(f.data, "")); err != nil {
			return err
		}
	} else if _, err := os.Stat(f.updaterUnit()); err == nil {
		if _, err := checkUpdaterUninstall(f.data, filepath.Join(f.data, "updater")); err != nil {
			return err
		}
	}
	// First, because an update that's going on would start the server again.
	hadUpdater, err := disableUpdater(f)
	if err != nil {
		return err
	}
	if _, err := os.Stat(f.unit); err == nil {
		if err := systemctl("disable", "--now", unit); err != nil {
			return err
		}
	}
	// Before the program is gone, so that this can be tried again.
	if deleteData != nil {
		if err := deleteData.delete(foldersWith(f.data, "")); err != nil {
			return err
		}
	} else if hadUpdater {
		if err := o.removeUpdaterFiles(f.data, filepath.Join(f.data, "updater")); err != nil {
			return err
		}
	}
	if hadUpdater {
		if err := os.Remove(f.updaterUnit()); err != nil {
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
	if deleteData == nil {
		printUninstalled(f.data)
		return nil
	}
	printDeleted(f.data)
	printLeftOnSystem()
	return nil
}

func printLeftOnSystem() {
	if self, err := os.Executable(); err == nil && isPackaged(self) {
		fmt.Printf("To remove its desktop app too, run: sudo apt purge %s\n", edition.Current.Command)
	}
	if staysOnAfterSignOut() {
		fmt.Println("Your programs can still run while you're signed out. If nothing else needs that, run: loginctl disable-linger")
	}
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
	// Turning it on again can be refused even when an administrator already did it.
	if staysOnAfterSignOut() {
		return nil
	}
	if err := command("loginctl", "enable-linger"); err != nil {
		return fmt.Errorf("this computer doesn't let you keep programs running after you sign out; "+
			"run this, then install again:\n  sudo loginctl enable-linger %d\n%w", os.Getuid(), err)
	}
	return nil
}

func staysOnAfterSignOut() bool {
	out, err := exec.Command("loginctl", "show-user", strconv.Itoa(os.Getuid()), "--property=Linger", "--value").Output()
	return err == nil && strings.TrimSpace(string(out)) == "yes"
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
	// The package uses a different updater, but both servers use the same inbox.
	if err := retireUserInstall(f); err != nil {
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
	values := struct {
		edition.Edition
		Program string
	}{edition.Current, programInUnit}
	if err := unit.Execute(&text, values); err != nil {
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
