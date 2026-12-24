package background

import (
	"archive/zip"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
	"gopkg.in/natefinch/lumberjack.v2"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/updater"
)

var updaterName = edition.Current.Service + "Updater"

// UpdatePackage is the file of a release that installs this server the way that it's installed now. ok is false for a
// server that isn't installed.
func UpdatePackage() (name string, ok bool) {
	f, err := findFolders()
	if err != nil {
		return "", false
	}
	self, err := os.Executable()
	if err != nil || !(strings.EqualFold(self, f.exe()) || strings.EqualFold(self, f.updaterCopy())) {
		return "", false
	}
	if _, err := os.Stat(filepath.Join(f.program, edition.Current.DesktopFile)); err == nil {
		return edition.Current.SetupFile, true
	}
	return "moneymap-server-windows-amd64.zip", true
}

func installedProgram() (string, error) {
	f, err := findFolders()
	return f.exe(), err
}

// UpdaterFolder has the updater's state.
func UpdaterFolder() (string, error) {
	f, err := findFolders()
	return f.updater(), err
}

// StartUpdater has the updater install what's in the inbox, which stops this server. It returns before that.
func StartUpdater(context.Context, string) error {
	// Not with mgr, which asks for more rights than the server has.
	manager, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return err
	}
	defer func() { _ = windows.CloseServiceHandle(manager) }()
	name, err := windows.UTF16PtrFromString(updaterName)
	if err != nil {
		return err
	}
	service, err := windows.OpenService(manager, name, windows.SERVICE_START)
	if err != nil {
		return err
	}
	defer func() { _ = windows.CloseServiceHandle(service) }()
	return windows.StartService(service, 0, nil)
}

// ResumeUpdater has the updater finish an update that was cut off. It changes nothing if the updater is still at it.
func ResumeUpdater(ctx context.Context) error { return StartUpdater(ctx, "") }

// RunUpdater is what the updater's service runs.
//
// Windows can't replace a program that's running, so the service only starts a copy of itself, which does the work.
func RunUpdater(version, address string) error {
	f, err := findFolders()
	if err != nil {
		return err
	}
	log := &lumberjack.Logger{Filename: filepath.Join(f.updater(), "updater.log"), MaxSize: 1, MaxBackups: 1} // MaxSize is in MB
	defer func() { _ = log.Close() }()
	slog.SetDefault(slog.New(slog.NewTextHandler(log, nil)))

	inbox := updater.Inbox{Root: filepath.Dir(f.data), Path: filepath.Join(filepath.Base(f.data), inboxName)}
	u, err := newUpdater(f.updater(), inbox, version, address)
	if err != nil {
		return err
	}
	isService, err := svc.IsWindowsService()
	if err != nil {
		return err
	}
	if !isService {
		err := u.Run(context.Background())
		if err != nil {
			slog.Error("updating", "error", err)
		}
		return err
	}
	return svc.Run(updaterName, &updaterService{updater: u, copy: f.updaterCopy()})
}

func (f folders) updaterCopy() string {
	return filepath.Join(f.updater(), "run", edition.Current.Command+".exe")
}

type updaterService struct {
	updater *updater.Updater
	copy    string
}

func (s *updaterService) Execute(_ []string, _ <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	status <- svc.Status{State: svc.Running}
	if err := s.start(); err != nil {
		slog.Error("starting the updater", "error", err)
		return false, 1
	}
	return false, 0
}

func (s *updaterService) start() error {
	if hasWork, err := s.updater.HasWork(); err != nil || !hasWork {
		return err
	}
	// Fails while an earlier copy is still running, so there's never more than one.
	if err := copySelf(s.copy, fileswap.Rename); err != nil {
		return err
	}
	command := exec.Command(s.copy, "updater")
	command.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.DETACHED_PROCESS}
	if err := command.Start(); err != nil {
		return err
	}
	return command.Process.Release()
}

func installPackage(ctx context.Context, path string) error {
	if strings.HasSuffix(path, ".exe") {
		return runInstaller(exec.CommandContext(ctx, path, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/SP-",
			"/LOG="+filepath.Join(filepath.Dir(filepath.Dir(path)), "setup.log")))
	}
	archive, err := zip.OpenReader(path)
	if err != nil {
		return err
	}
	defer func() { _ = archive.Close() }()
	const exe = "moneymap-server.exe"
	program, err := archive.Open(exe)
	if err != nil {
		return err
	}
	defer func() { _ = program.Close() }()
	return installWith(ctx, filepath.Join(filepath.Dir(path), exe), program)
}

// putUpdater needs the server's service to be installed.
func putUpdater(f folders) error {
	if err := os.MkdirAll(f.updater(), 0o755); err != nil {
		return err
	}
	manager, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer func() { _ = manager.Disconnect() }()
	config := mgr.Config{
		DisplayName: edition.Current.Title + " Updater",
		Description: "Installs new versions of " + edition.Current.Title + ", and finishes updates that were cut off.",
		// It ends right away when there's nothing to finish.
		StartType: mgr.StartAutomatic,
	}
	service, err := manager.OpenService(updaterName)
	if errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		service, err = manager.CreateService(updaterName, f.exe(), config, "updater")
	}
	if err != nil {
		return err
	}
	defer func() { _ = service.Close() }()
	return letServerStart(service)
}

func letServerStart(updater *mgr.Service) error {
	server, err := ServiceAccount()
	if err != nil {
		return err
	}
	// What Windows gives every service, and then only starting it for the server.
	// The format: https://learn.microsoft.com/windows/win32/secauthz/security-descriptor-string-format
	rights, err := windows.SecurityDescriptorFromString("D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)" +
		"(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)(A;;RP;;;" + server.String() + ")")
	if err != nil {
		return err
	}
	list, _, err := rights.DACL()
	if err != nil {
		return err
	}
	return windows.SetSecurityInfo(updater.Handle, windows.SE_SERVICE, windows.DACL_SECURITY_INFORMATION, nil, nil, list, nil)
}

func removeUpdater(f folders) error {
	manager, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer func() { _ = manager.Disconnect() }()
	service, err := manager.OpenService(updaterName)
	if err == nil {
		err = errors.Join(service.Delete(), service.Close())
	}
	if err != nil && !errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		return fmt.Errorf("removing the updater: %w", err)
	}
	return fileswap.RemoveAll(context.Background(), f.updater())
}
