package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"

	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

// Desktop is what the page can do besides calling the server. src/desktop.ts calls these by name.
type Desktop struct{ server control.Client }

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
