package background

import (
	"archive/tar"
	"compress/gzip"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"text/template"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/updater"
)

var (
	updaterUnit = edition.Current.Command + "-updater.service"
	// The package's updater runs as root, so the server reaches it through this socket. Its units are in
	// installers/linux, which have these paths too.
	updaterSocket = "/run/" + edition.Current.Command + "-updater.sock"
	updaterState  = "/var/lib/" + edition.Current.Command + "-updater"
)

const receiveLimit = 10 * time.Minute

//go:embed moneymap-server-updater.service
var updaterUnitText string

var updaterUnitTemplate = template.Must(template.New(updaterUnit).Parse(updaterUnitText))

func isPackaged(program string) bool { return strings.HasPrefix(program, "/usr/") }

// UpdatePackage is the file of a release that installs this server the way that it's installed now. ok is false for a
// server that isn't installed.
func UpdatePackage() (name string, ok bool) {
	self, err := os.Executable()
	if err != nil {
		return "", false
	}
	if isPackaged(self) {
		return edition.Current.Command + "-linux-" + runtime.GOARCH + ".deb", true
	}
	f, err := findFiles()
	if err != nil {
		return "", false
	}
	installed, err := isThisProgram(f.program)
	return edition.Current.Command + "-linux-" + runtime.GOARCH + ".tar.gz", installed && err == nil
}

func installedProgram() (string, error) {
	self, err := os.Executable()
	if err != nil || isPackaged(self) {
		return self, err
	}
	f, err := findFiles()
	return f.program, err
}

// UpdaterFolder has the updater's state.
func UpdaterFolder() (string, error) {
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	if isPackaged(self) {
		return updaterState, nil
	}
	f, err := findFiles()
	return filepath.Join(f.data, "updater"), err
}

// StartUpdater has the updater install what's in the inbox, which stops this server. It returns before that.
func StartUpdater(ctx context.Context, inbox string) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	if !isPackaged(self) {
		return systemctl("start", "--no-block", updaterUnit)
	}
	file, _ := UpdatePackage()
	conn, err := (&net.Dialer{}).DialContext(ctx, "unix", updaterSocket)
	if err != nil {
		return err
	}
	defer func() { _ = conn.Close() }()
	if err := conn.SetDeadline(time.Now().Add(receiveLimit)); err != nil {
		return err
	}
	if err := updater.Send(conn, inbox, file); err != nil {
		return err
	}
	// The updater says something once it has everything.
	_, err = io.ReadFull(conn, make([]byte, 1))
	return err
}

// ResumeUpdater has the updater finish an update that was cut off. It changes nothing if the updater is still at it.
func ResumeUpdater(ctx context.Context) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	if !isPackaged(self) {
		return systemctl("start", "--no-block", updaterUnit)
	}
	// Connecting starts it, and it finishes the last update whatever it receives.
	conn, err := (&net.Dialer{}).DialContext(ctx, "unix", updaterSocket)
	if err != nil {
		return err
	}
	return conn.Close()
}

// RunUpdater is what the updater's service runs.
func RunUpdater(version, address string) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	dir, err := UpdaterFolder()
	if err != nil {
		return err
	}
	if dir != updaterState {
		u, err := newUpdater(dir, updater.Inbox{Root: filepath.Dir(dir), Path: inboxName}, version, address)
		if err != nil {
			return err
		}
		return u.Run(ctx)
	}

	// systemd stops listening for good if this ends 20 times in 2 seconds, which any account could cause:
	// https://www.freedesktop.org/software/systemd/man/latest/systemd.socket.html#TriggerLimitIntervalSec=
	earliestEnd := time.After(time.Second)
	defer func() { <-earliestEnd }()
	u, err := newUpdater(dir, updater.Inbox{Root: dir, Path: inboxName}, version, address)
	if err != nil {
		return err
	}
	// First what was cut off, because any account can connect and then send nothing for long.
	err = u.Run(ctx)
	if err == nil {
		if err := receive(ctx, u); err != nil {
			slog.Error("receiving an update from the server", "error", err)
		}
		err = u.Run(ctx)
	}
	return errors.Join(err, os.RemoveAll(filepath.Join(dir, inboxName)))
}

// receive waits only a moment, because the service also starts with the computer, when nobody has asked for anything.
func receive(ctx context.Context, u *updater.Updater) error {
	// How systemd passes on a socket: https://www.freedesktop.org/software/systemd/man/latest/sd_listen_fds.html
	const firstPassed = 3
	if os.Getenv("LISTEN_PID") != strconv.Itoa(os.Getpid()) || os.Getenv("LISTEN_FDS") == "0" {
		return nil
	}
	file := os.NewFile(firstPassed, updaterSocket)
	defer func() { _ = file.Close() }()
	listener, err := net.FileListener(file)
	if err != nil {
		return err
	}
	defer func() { _ = listener.Close() }()
	unix, ok := listener.(*net.UnixListener)
	if !ok {
		return fmt.Errorf("systemd passed a %T", listener)
	}
	unix.SetUnlinkOnClose(false)
	if err := unix.SetDeadline(time.Now().Add(time.Second)); err != nil {
		return err
	}
	conn, err := unix.Accept()
	if errors.Is(err, os.ErrDeadlineExceeded) {
		return nil
	}
	if err != nil {
		return err
	}
	defer func() { _ = conn.Close() }()
	if err := conn.SetDeadline(time.Now().Add(receiveLimit)); err != nil {
		return err
	}
	if err := u.Receive(ctx, conn); err != nil {
		return errors.Join(err, os.RemoveAll(filepath.Join(u.Inbox.Root, u.Inbox.Path)))
	}
	_, err = conn.Write([]byte{1})
	return err
}

func installPackage(ctx context.Context, path string) error {
	if strings.HasSuffix(path, ".deb") {
		return installDeb(ctx, path)
	}
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer func() { _ = file.Close() }()
	unzipped, err := gzip.NewReader(file)
	if err != nil {
		return err
	}
	for archive := tar.NewReader(unzipped); ; {
		header, err := archive.Next()
		if errors.Is(err, io.EOF) {
			return fmt.Errorf("%s has no program", path)
		}
		if err != nil {
			return err
		}
		if header.Name == "moneymap-server" {
			return installWith(ctx, filepath.Join(filepath.Dir(path), "moneymap-server"), archive)
		}
	}
}

func installDeb(ctx context.Context, path string) error {
	// Stopping apt halfway leaves packages broken, so it may finish while the computer shuts down.
	deadline, _ := ctx.Deadline()
	ctx, cancel := context.WithDeadline(context.WithoutCancel(ctx), deadline)
	defer cancel()
	install := func() error {
		return runInstaller(aptCommand(ctx, "apt-get", "install", "--yes", "--allow-downgrades", "--no-remove",
			"--option=DPkg::Lock::Timeout=600", "--option=Dpkg::Options::=--force-confold", path))
	}
	err := install()
	if err == nil {
		return nil
	}
	// apt refuses to do anything after an install that was cut off, until this finishes it. It isn't done first, because it
	// fails while another package manager is busy, which apt waits for.
	if repairErr := runInstaller(aptCommand(ctx, "dpkg", "--configure", "-a")); repairErr != nil {
		return errors.Join(err, repairErr)
	}
	return install()
}

func aptCommand(ctx context.Context, name string, args ...string) *exec.Cmd {
	command := exec.CommandContext(ctx, name, args...)
	// needrestart would restart other services too, which isn't this updater's business.
	command.Env = append(os.Environ(), "DEBIAN_FRONTEND=noninteractive", "NEEDRESTART_SUSPEND=1")
	command.Cancel = func() error { return command.Process.Signal(syscall.SIGTERM) }
	command.WaitDelay = time.Minute
	return command
}

func putUpdater(f files, programInUnit string) error {
	if err := writeUnit(updaterUnitTemplate, f.updaterUnit(), programInUnit); err != nil {
		return err
	}
	if err := systemctl("daemon-reload"); err != nil {
		return err
	}
	return systemctl("enable", updaterUnit)
}

func (f files) updaterUnit() string { return filepath.Join(filepath.Dir(f.unit), updaterUnit) }

func disableUpdater(f files) (bool, error) {
	if _, err := os.Stat(f.updaterUnit()); errors.Is(err, fs.ErrNotExist) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	if err := systemctl("disable", "--now", updaterUnit); err != nil {
		return false, err
	}
	return true, nil
}

func retireUserInstall(f files) (err error) {
	// Terminals would find an older copy in the home folder first.
	removeProgram := func() error {
		if err := os.Remove(f.program); !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		return nil
	}
	unit, err := os.ReadFile(f.updaterUnit())
	if errors.Is(err, fs.ErrNotExist) {
		return removeProgram()
	}
	if err != nil {
		return err
	}
	dir := filepath.Join(f.data, "updater")
	if err := checkUpdateFolders(f.data, dir); err != nil {
		return err
	}
	enabled := systemctl("is-enabled", updaterUnit) == nil
	running := systemctl("is-active", updaterUnit) == nil
	defer func() {
		if err == nil {
			return
		}
		if enabled {
			err = errors.Join(err, systemctl("enable", updaterUnit))
		}
		if running {
			err = errors.Join(err, systemctl("start", "--no-block", updaterUnit))
		}
	}()
	if _, err := disableUpdater(f); err != nil {
		return err
	}
	if err := checkUpdateFolders(f.data, dir); err != nil {
		return err
	}
	if err := updater.Discard(dir, UpdateInbox(f.data)); err != nil {
		return err
	}
	if err := os.Remove(f.updaterUnit()); err != nil {
		return err
	}
	if err := removeProgram(); err != nil {
		return errors.Join(err, fileswap.Write(context.Background(), f.updaterUnit(), unit))
	}
	return nil
}
