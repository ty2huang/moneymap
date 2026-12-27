package main

import (
	"context"
	_ "embed"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"connectrpc.com/connect"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"golang.org/x/sys/windows"

	traylook "github.com/ty2huang/moneymap/apps/server/desktop/tray"
	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

//go:embed packaging/icon.ico
var realTrayIcon []byte

//go:embed packaging/staging/icon.ico
var stagingTrayIcon []byte

const (
	lookEvery   = 5 * time.Second
	answerLimit = 10 * time.Second
)

// tray is the icon in the taskbar, which keeps the app running without a window.
type tray struct {
	app     *application.App
	desktop *Desktop
	window  *desktopWindow
	wake    chan struct{}
	program string
	// file is what the program was when it started. An update puts another in its place, and leaves this one running.
	file fs.FileInfo

	mu        sync.Mutex
	icon      *application.SystemTray // nil while it's hidden
	menu      *application.Menu
	openApp   *application.MenuItem
	stop      *application.MenuItem
	start     *application.MenuItem
	health    traylook.Health
	webOrigin string
}

func newTray(app *application.App, desktop *Desktop, window *desktopWindow) *tray {
	t := &tray{app: app, desktop: desktop, window: window, wake: make(chan struct{}, 1)}
	var err error
	if t.program, err = os.Executable(); err == nil {
		t.file, err = os.Stat(t.program)
	}
	if err != nil {
		slog.Warn("updates won't replace this app until it's closed", "error", err)
	}
	if !isTrayHidden() {
		t.add()
	}
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) { go t.watch(app.Context()) })
	return t
}

// add needs t.mu, unless nothing else uses t yet.
func (t *tray) add() {
	t.menu = application.NewMenu()
	t.openApp = t.menu.Add("Open MoneyMap").OnClick(func(*application.Context) { t.openMoneyMap() })
	t.menu.Add("Open " + name).OnClick(func(*application.Context) { t.window.open() })
	t.menu.AddSeparator()
	t.stop = t.menu.Add("Stop server").OnClick(func(*application.Context) { go t.do("The server didn’t stop", t.desktop.stop) })
	t.start = t.menu.Add("Start server").OnClick(func(*application.Context) { go t.do("The server didn’t start", t.desktop.Start) })
	t.menu.AddSeparator()
	t.menu.Add("Hide this icon").OnClick(func(*application.Context) { go t.hide() })
	t.icon = t.app.SystemTray.New()
	t.icon.SetMenu(t.menu)
	// Wails calls this on the thread that opening the window needs, and waits for it.
	t.icon.OnClick(func() { go t.window.open() })
	t.draw()
}

// draw needs t.mu, like add.
func (t *tray) draw() {
	if t.icon == nil {
		return
	}
	ico := realTrayIcon
	if edition.Current.IsStaging {
		ico = stagingTrayIcon
	}
	marked, err := traylook.Marked(ico, t.health.Mark)
	if err != nil {
		slog.Error("drawing the icon", "error", err)
		marked = ico
	}
	t.icon.SetIcon(marked)
	tooltip := name
	if t.health.Text != "" {
		tooltip += "\n" + t.health.Text
	}
	t.icon.SetTooltip(tooltip)
	t.openApp.SetEnabled(t.webOrigin != "")
	t.stop.SetHidden(t.health.CanStart).SetEnabled(t.health.CanStop)
	t.start.SetHidden(!t.health.CanStart)
	t.menu.Update()
}

func (t *tray) openMoneyMap() {
	t.mu.Lock()
	address := t.webOrigin
	t.mu.Unlock()
	if err := t.app.Browser.OpenURL(address); err != nil {
		slog.Error("opening MoneyMap", "error", err)
	}
}

func (t *tray) do(failed string, action func(context.Context) error) {
	if err := action(t.app.Context()); err != nil && t.app.Context().Err() == nil {
		text := err.Error()
		if explained := (*connect.Error)(nil); errors.As(err, &explained) {
			text = explained.Message()
		}
		t.app.Dialog.Error().SetTitle(failed).SetMessage(text).Show()
	}
}

// look updates the icon now, instead of soon.
func (t *tray) look() {
	select {
	case t.wake <- struct{}{}:
	default:
	}
}

func (t *tray) watch(ctx context.Context) {
	ticker := time.NewTicker(lookEvery)
	defer ticker.Stop()
	var watcher traylook.Watcher
	for {
		status, err := t.ask(ctx)
		if !t.window.isOpen() && connect.CodeOf(err) == connect.CodePermissionDenied {
			// This person may not control the server, so the icon would be of no use to them.
			t.app.Quit()
			return
		}
		installed := background.Down
		if errors.Is(err, control.ErrNotRunning) {
			installed = t.desktop.installedState()
		}
		t.update(watcher.Look(time.Now(), status, err, installed), status.GetWebOrigin())
		if t.wasReplaced() && !t.window.isOpen() {
			// The new one waits until this one has ended.
			if err := exec.Command(t.program, "-tray", "-data", t.desktop.dataDir, "-after", strconv.Itoa(os.Getpid())).Start(); err != nil {
				slog.Error("starting the new version of this app", "error", err)
			} else {
				t.app.Quit()
				return
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-t.wake:
		}
	}
}

func (t *tray) ask(ctx context.Context) (*controlv1.GetStatusResponse, error) {
	ctx, cancel := context.WithTimeout(ctx, answerLimit)
	defer cancel()
	return t.desktop.server.GetStatus(ctx, &controlv1.GetStatusRequest{WithoutPairingCode: true})
}

func (t *tray) update(health traylook.Health, webOrigin string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if webOrigin == "" {
		// It's still there while the server isn't.
		webOrigin = t.webOrigin
	}
	if health != t.health || webOrigin != t.webOrigin {
		t.health, t.webOrigin = health, webOrigin
		t.draw()
	}
}

// wasReplaced is false while the setup program is still at it, because then there's no program there.
func (t *tray) wasReplaced() bool {
	now, err := os.Stat(t.program)
	return err == nil && t.file != nil && !os.SameFile(now, t.file)
}

func (t *tray) onWindowClosed() {
	t.mu.Lock()
	isHidden := t.icon == nil
	t.mu.Unlock()
	if isHidden {
		t.app.Quit()
		return
	}
	t.look()
}

func (t *tray) hide() {
	if err := setTrayHidden(true); err != nil {
		t.app.Dialog.Error().SetTitle("The icon can’t be hidden").SetMessage(err.Error()).Show()
		return
	}
	t.mu.Lock()
	if t.icon != nil {
		application.InvokeSync(t.icon.Destroy)
		t.icon = nil
	}
	t.mu.Unlock()
	if !t.window.isOpen() {
		t.app.Quit()
	}
}

func (t *tray) show() error {
	if err := setTrayHidden(false); err != nil {
		return err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.icon == nil {
		t.add()
	}
	return nil
}

// hiddenNote is a file that's there while this person doesn't want the icon. It's beside what the web view keeps, where the
// uninstaller finds it for everyone. Organizations can keep the usual folder for settings on another computer.
func hiddenNote() (string, error) {
	cache, err := os.UserCacheDir()
	return filepath.Join(cache, folderName, "tray-hidden"), err
}

func isTrayHidden() bool {
	note, err := hiddenNote()
	if err != nil {
		return false
	}
	if old := roamingNote(note); old != "" {
		if info, err := os.Lstat(old); err == nil && info.Mode().IsRegular() {
			if err := setTrayHidden(true); err != nil {
				slog.Warn("moving the hidden icon setting", "error", err)
			}
			return true
		}
	}
	_, err = os.Stat(note)
	return err == nil
}

// Only this person can locate their own redirected roaming folder.
func roamingNote(local string) string {
	settings, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	old := filepath.Join(settings, folderName, "tray-hidden")
	if pathKey(old) == pathKey(local) {
		return ""
	}
	a, errA := os.Stat(filepath.Dir(old))
	b, errB := os.Stat(filepath.Dir(local))
	if errA == nil && errB == nil && os.SameFile(a, b) {
		return ""
	}
	return old
}

func setTrayHidden(isHidden bool) error {
	note, err := hiddenNote()
	if err != nil {
		return err
	}
	if isHidden {
		if err := os.MkdirAll(filepath.Dir(note), 0o700); err != nil {
			return err
		}
		if err := fileswap.Create(note, nil); err != nil {
			if info, statErr := os.Lstat(note); !errors.Is(err, fs.ErrExist) || statErr != nil || !info.Mode().IsRegular() {
				return err
			}
		}
	}
	if old := roamingNote(note); old != "" {
		if err := os.Remove(old); err == nil {
			_ = os.Remove(filepath.Dir(old))
		} else if !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	if !isHidden {
		if err := os.Remove(note); !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	return nil
}

const endLimit = 10 * time.Second

// waitForEnd is for the process that this one replaces, because only one can run.
func waitForEnd(id uint32) {
	process, err := windows.OpenProcess(windows.SYNCHRONIZE, false, id)
	if err != nil {
		// It has ended already.
		return
	}
	defer func() { _ = windows.CloseHandle(process) }()
	_, _ = windows.WaitForSingleObject(process, uint32(endLimit.Milliseconds()))
}
