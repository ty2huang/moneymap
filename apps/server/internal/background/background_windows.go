package background

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/kardianos/service"
	"golang.org/x/sys/windows"
	"gopkg.in/natefinch/lumberjack.v2"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

const (
	name = "MoneyMap"
	// Windows makes this account for the service and gives it no other rights, so that no other service can read the
	// household's records.
	account = `NT SERVICE\` + name

	startLimit = time.Minute

	// Well-known Windows account ids, which are the same in every language: https://learn.microsoft.com/windows-server/identity/ad-ds/manage/understand-security-identifiers
	systemSID         = "*S-1-5-18"
	administratorsSID = "*S-1-5-32-544"
)

type folders struct {
	program, data string
}

func (f folders) exe() string { return filepath.Join(f.program, "moneymap-server.exe") }
func (f folders) log() string { return filepath.Join(f.data, "logs", "server.log") }

func findFolders() (folders, error) {
	programs, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, 0)
	if err != nil {
		return folders{}, err
	}
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		return folders{}, err
	}
	return folders{program: filepath.Join(programs, name), data: filepath.Join(data, name)}, nil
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
		err := p.run(ctx)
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
		Name:        name,
		DisplayName: "MoneyMap Server",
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
	installed, err := stop(s)
	if err != nil {
		return err
	}
	if err := checkFree(address); err != nil {
		return err
	}
	if err := copySelf(f.exe()); err != nil {
		return fmt.Errorf("copying the server to %s: %w", f.program, err)
	}
	if !installed {
		if err := s.Install(); err != nil {
			return err
		}
	}
	if err := prepareData(f.data); err != nil {
		return fmt.Errorf("preparing %s: %w", f.data, err)
	}
	if err := s.Start(); err != nil {
		return err
	}
	if err := waitUntilUp(address); err != nil {
		return fmt.Errorf("the server was installed but isn't answering; see %s: %w", f.log(), err)
	}
	fmt.Printf("MoneyMap Server is running, and will start with this computer.\nIts records are in %s\n", f.data)
	return nil
}

// Uninstall removes the service and the program, and keeps the records.
func Uninstall() error {
	f, s, err := prepare()
	if err != nil {
		return err
	}
	if running, err := isThisProgram(f.exe()); err != nil {
		return err
	} else if running {
		return errors.New("Windows can't delete a program while it's running; uninstall with another copy of it")
	}
	installed, err := stop(s)
	if err != nil {
		return err
	}
	if installed {
		if err := s.Uninstall(); err != nil {
			return err
		}
	}
	if err := fileswap.RemoveAll(context.Background(), f.program); err != nil {
		return err
	}
	fmt.Printf("MoneyMap Server is uninstalled. Its records are still in %s\n", f.data)
	return nil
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

func stop(s service.Service) (installed bool, err error) {
	status, err := s.Status()
	if errors.Is(err, service.ErrNotInstalled) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if status == service.StatusRunning {
		return true, s.Stop()
	}
	return true, nil
}

func checkFree(address string) error {
	listener, err := net.Listen("tcp", address)
	if err != nil {
		return fmt.Errorf("another program is using %s: %w", address, err)
	}
	return listener.Close()
}

func isThisProgram(path string) (bool, error) {
	self, err := os.Executable()
	if err != nil {
		return false, err
	}
	a, err := os.Stat(self)
	if err != nil {
		return false, err
	}
	b, err := os.Stat(path)
	if os.IsNotExist(err) {
		return false, nil
	}
	return err == nil && os.SameFile(a, b), err
}

func copySelf(to string) (err error) {
	if same, err := isThisProgram(to); same || err != nil {
		return err
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	from, err := os.Open(self)
	if err != nil {
		return err
	}
	defer func() { _ = from.Close() }()
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	partial, err := os.Create(to + ".new")
	if err != nil {
		return err
	}
	_, err = io.Copy(partial, from)
	if err := errors.Join(err, partial.Close()); err != nil {
		return errors.Join(err, os.Remove(partial.Name()))
	}
	return fileswap.Rename(context.Background(), partial.Name(), to)
}

// prepareData limits the data folder to the service, administrators and Windows itself, because every account on the
// computer can read a new folder in ProgramData. The service's account only exists once the service is installed.
func prepareData(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return err
	}
	// (OI)(CI) passes a right on to files and folders inside. F is full control and M is everything but changing rights.
	out, err := exec.Command(filepath.Join(system, "icacls.exe"), dir, "/inheritance:r", "/grant:r",
		systemSID+":(OI)(CI)F", administratorsSID+":(OI)(CI)F", account+":(OI)(CI)M").CombinedOutput()
	if err != nil {
		return fmt.Errorf("%w: %s", err, out)
	}
	return nil
}

func waitUntilUp(address string) error {
	client := http.Client{Timeout: 2 * time.Second}
	for deadline := time.Now().Add(startLimit); ; time.Sleep(500 * time.Millisecond) {
		res, err := client.Get("http://" + address + "/healthz")
		if err == nil {
			_ = res.Body.Close()
			if res.StatusCode == http.StatusOK {
				return nil
			}
			err = errors.New(res.Status)
		}
		if time.Now().After(deadline) {
			return err
		}
	}
}
