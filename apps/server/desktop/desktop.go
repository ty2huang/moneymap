package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

// Desktop is what the page can do besides calling the server. src/desktop.ts calls these by name.
type Desktop struct {
	server  control.Client
	dataDir string
	// isInstalledServer is false for a server that someone runs in a terminal.
	isInstalledServer bool
	tray              *tray
}

func (d *Desktop) installedState() background.State {
	if !d.isInstalledServer {
		return background.Down
	}
	return background.InstalledState()
}

// The page's names for them. src/desktop.ts has these too.
var stateNames = map[background.State]string{
	background.Down: "down", background.NotInstalled: "not-installed", background.Stopping: "stopping",
	background.Stopped: "stopped", background.Updating: "updating",
}

// InstalledState is what the server is doing when it doesn't answer.
func (d *Desktop) InstalledState() string { return stateNames[d.installedState()] }

// Start starts a server that was stopped, and returns once it answers.
func (d *Desktop) Start(ctx context.Context) error {
	defer d.tray.look()
	return d.server.StartInstalled(ctx)
}

func (d *Desktop) stop(ctx context.Context) error {
	defer d.tray.look()
	if _, err := d.server.Stop(ctx, &controlv1.StopRequest{}); err != nil {
		if control.ProblemOf(err) == controlv1.Problem_KIND_BUSY {
			return errors.New("A backup, a restore or an update is running. Try again once it’s done.")
		}
		return err
	}
	// So that the icon doesn't wait for the server to be gone before it changes.
	d.tray.look()
	return d.server.WaitUntilStopped(ctx)
}

// StartFolder is where the dialogs for backups open: in the server's folder, if this person can open it, and otherwise in
// their own. Windows would open the last folder that was chosen in any app made with Wails, so the staging app could
// start in the real server's backups. It's empty if neither opens, because Wails shows no dialog for a missing folder.
func (d *Desktop) StartFolder(backups string) string {
	opens := make(chan bool, 1)
	go func() { opens <- isOpenFolder(backups) }()
	select {
	case ok := <-opens:
		if ok {
			return backups
		}
	// Windows can take a minute to give up on a network folder that's gone.
	case <-time.After(time.Second):
	}
	if home, err := os.UserHomeDir(); err == nil && isOpenFolder(home) {
		return home
	}
	return ""
}

// isOpenFolder is whether this person can look into a folder.
func isOpenFolder(path string) bool {
	if info, err := os.Stat(path); err != nil || !info.IsDir() {
		return false
	}
	folder, err := os.Open(path)
	if err != nil {
		return false
	}
	return folder.Close() == nil
}

func (d *Desktop) IsTrayHidden() bool { return isTrayHidden() }

func (d *Desktop) ShowTray() error { return d.tray.show() }

// SaveRecoveryKey writes the key to a file that the person chose.
func (d *Desktop) SaveRecoveryKey(ctx context.Context, path string) error {
	response, err := d.server.GetRecoveryKey(ctx, &controlv1.GetRecoveryKeyRequest{})
	if err != nil {
		return err
	}
	// Lines that start with # are comments, so the age tool can read the file as it is.
	text := fmt.Sprintf(`# MoneyMap recovery key
#
# This key opens the backups of your household's records on a new computer. Whoever has both the key and a backup can
# read them, so keep it somewhere safe, and not next to the backups.
%s
`, response.GetRecoveryKey())
	return fileswap.Write(ctx, path, []byte(text))
}

// Install sets up the background service with the server program that came with this app.
func (d *Desktop) Install() error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	if self, err = filepath.EvalSymlinks(self); err != nil {
		return err
	}
	program := edition.Current.Command
	if runtime.GOOS == "windows" {
		program += ".exe"
	}
	path := filepath.Join(filepath.Dir(self), program)
	if _, err := os.Stat(path); err != nil {
		return errors.New("the server program isn't next to this app; download MoneyMap Server again")
	}
	return install(path)
}
