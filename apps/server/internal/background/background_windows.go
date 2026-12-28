package background

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"

	"github.com/kardianos/service"
	"golang.org/x/sys/windows"
	"gopkg.in/natefinch/lumberjack.v2"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// Windows makes this account for the service and gives it no other rights, so that no other service can read the
// household's records.
var account = `NT SERVICE\` + edition.Current.Service

type folders struct {
	program, data string
}

func (f folders) exe() string { return filepath.Join(f.program, edition.Current.Command+".exe") }
func (f folders) log() string { return filepath.Join(f.data, "logs", "server.log") }

// updater is in Program Files, so that only administrators can change what's in it.
func (f folders) updater() string { return filepath.Join(f.program, "updater") }

func findFolders() (folders, error) {
	programs, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, 0)
	if err != nil {
		return folders{}, err
	}
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		return folders{}, err
	}
	return folders{program: filepath.Join(programs, edition.Current.Folder), data: filepath.Join(data, edition.Current.Folder)}, nil
}

// DataFolder is where the installed server keeps its records.
func DataFolder() (string, error) {
	f, err := findFolders()
	return f.data, err
}

type program struct {
	run     Runner
	stop    context.CancelFunc
	stopped chan struct{}
}

func (p *program) Start(service.Service) error {
	ctx, cancel := context.WithCancel(context.Background())
	p.stop, p.stopped = cancel, make(chan struct{})
	go func() {
		defer close(p.stopped)
		err := p.run(ctx, stopThisService)
		if err != nil {
			slog.Error("server stopped", "error", err)
		}
		if ctx.Err() == nil {
			// Windows restarts a service that disappears, but not one that says it stopped.
			os.Exit(1)
		}
	}()
	return nil
}

func (p *program) Stop(service.Service) error {
	p.stop()
	<-p.stopped
	return nil
}

func newService(f folders, p *program) (service.Service, error) {
	return service.New(p, &service.Config{
		Name:        edition.Current.Service,
		DisplayName: edition.Current.Title,
		Description: "Keeps your household's MoneyMap records on this computer, and lets your apps reach them.",
		Executable:  f.exe(),
		Arguments:   []string{"-data", f.data},
		UserName:    account,
		Option: service.KeyValue{
			service.OnFailure:              service.OnFailureRestart,
			service.OnFailureDelayDuration: "5s",
		},
	})
}

// Run runs the server, whether Windows started it as a service or someone started it in a terminal.
func Run(run Runner) error {
	if service.Interactive() {
		return runInTerminal(run)
	}
	f, err := findFolders()
	if err != nil {
		return err
	}
	log := &lumberjack.Logger{Filename: f.log(), MaxSize: 10, MaxBackups: 3} // MaxSize is in MB
	defer func() { _ = log.Close() }()
	slog.SetDefault(slog.New(slog.NewTextHandler(log, nil)))
	s, err := newService(f, &program{run: run})
	if err != nil {
		return err
	}
	return s.Run()
}

// Install copies this program to Program Files and runs it as a service. If it's already installed, this replaces it
// and keeps its data. address is where the server listens unless told otherwise.
func Install(address string) error {
	f, s, err := prepare()
	if err != nil {
		return err
	}
	before, err := stop(s)
	if err != nil {
		return err
	}
	if err := replaceProgram(f.exe(), address); err != nil {
		if before == service.StatusRunning {
			err = errors.Join(err, s.Start())
		}
		return err
	}
	installed := before != service.StatusUnknown
	if !installed {
		if err := s.Install(); err != nil {
			return errors.Join(err, removeProgram(f.exe()))
		}
	}
	if err := prepareDataForService(f.data); err != nil {
		err = fmt.Errorf("preparing %s: %w", f.data, err)
		if !installed {
			// Otherwise Windows would start it with the computer, and it would use the folder as it is.
			err = errors.Join(err, s.Uninstall(), removeProgram(f.exe()))
		}
		return err
	}
	if err := letPeopleStart(edition.Current.Service); err != nil {
		return err
	}
	if err := Start(); err != nil {
		return err
	}
	if err := waitUntilUp(address); err != nil {
		return fmt.Errorf("the server was installed but isn't answering; see %s: %w", f.log(), err)
	}
	if err := putUpdater(f); err != nil {
		return fmt.Errorf("the server is running, but it can't update itself: %w", err)
	}
	if err := addToSearchPath(f.program); err != nil {
		return fmt.Errorf("the server is running, but terminals won't find the %s command: %w", edition.Current.Command, err)
	}
	printInstalled(address, f.data)
	return nil
}

// Uninstall removes the service and the program.
func Uninstall(o UninstallOptions) error {
	deleteData := o.DeleteData
	f, s, err := prepare()
	if err != nil {
		return err
	}
	if deleteData != nil {
		if err := deleteData.approve(foldersWith(f.data, f.updater())); err != nil {
			return err
		}
	} else if err := checkUpdateFolders(f.data, f.updater()); err != nil {
		return err
	}
	// Windows won't delete it while it's running.
	if err := fileswap.Remove(context.Background(), f.updaterCopy()); err != nil {
		return fmt.Errorf("the server is being updated, so try again in a few minutes: %w", err)
	}
	before, err := stop(s)
	if err != nil {
		return err
	}
	if before != service.StatusUnknown {
		if err := s.Uninstall(); err != nil {
			return err
		}
	}
	if err := removeUpdaterService(); err != nil {
		return err
	}
	// Before the program is gone, so that this can be tried again.
	if deleteData != nil {
		if err := deleteData.delete(foldersWith(f.data, f.updater())); err != nil {
			return err
		}
	} else if err := o.removeUpdaterFiles(f.data, f.updater()); err != nil {
		return err
	}
	if err := removeProgram(f.exe()); err != nil {
		return err
	}
	if err := removeFromSearchPath(f.program); err != nil {
		return err
	}
	if deleteData == nil {
		printUninstalled(f.data)
		return nil
	}
	printDeleted(f.data)
	return nil
}

// removeProgram also works when it's this program that is being removed. Windows won't delete a running program, but it
// lets it be moved, and deletes it from there when the computer restarts.
func removeProgram(exe string) error {
	running, err := isThisProgram(exe)
	if err != nil {
		return err
	}
	if running {
		_, err = moveAway(exe)
	} else {
		err = fileswap.Remove(context.Background(), exe)
	}
	if err != nil {
		return fmt.Errorf("removing %s: %w", exe, err)
	}
	// The folder stays if the desktop app is still in it, or if a terminal is open there.
	_ = os.Remove(filepath.Dir(exe))
	return nil
}

// replaceRunning is for when the old program may be running, such as for "moneymap-server update", which waits until this
// is done.
func replaceRunning(ctx context.Context, from, to string) error {
	if os.Rename(from, to) == nil {
		return nil
	}
	moved, awayErr := moveAway(to)
	err := fileswap.Rename(ctx, from, to)
	if err == nil {
		return nil
	}
	if moved != "" {
		err = errors.Join(err, fileswap.Rename(context.Background(), moved, to))
	}
	return errors.Join(awayErr, err)
}

// moveAway returns where the program is now, or "" if it wasn't moved. Windows deletes it from there when the computer
// restarts, unless there's an error.
func moveAway(exe string) (moved string, err error) {
	system, err := windows.GetSystemWindowsDirectory()
	if err != nil {
		return "", err
	}
	away, err := os.MkdirTemp(filepath.Join(system, "Temp"), "moneymap-*")
	if err != nil {
		return "", err
	}
	moved = filepath.Join(away, filepath.Base(exe))
	if err := fileswap.Rename(context.Background(), exe, moved); err != nil {
		return "", errors.Join(err, os.Remove(away))
	}
	for _, path := range []string{moved, away} {
		name, err := windows.UTF16PtrFromString(path)
		if err != nil {
			return moved, err
		}
		if err := windows.MoveFileEx(name, nil, windows.MOVEFILE_DELAY_UNTIL_REBOOT); err != nil {
			return moved, err
		}
	}
	return moved, nil
}

func prepare() (folders, service.Service, error) {
	if !windows.GetCurrentProcessToken().IsElevated() {
		return folders{}, nil, errors.New("this needs a terminal opened with \"Run as administrator\"")
	}
	f, err := findFolders()
	if err != nil {
		return folders{}, nil, err
	}
	s, err := newService(f, &program{})
	return f, s, err
}

// stop returns what the service was doing before, or StatusUnknown if it isn't installed.
func stop(s service.Service) (before service.Status, err error) {
	before, err = s.Status()
	if errors.Is(err, service.ErrNotInstalled) {
		return service.StatusUnknown, nil
	}
	if err == nil && before == service.StatusRunning {
		err = s.Stop()
	}
	return before, err
}
