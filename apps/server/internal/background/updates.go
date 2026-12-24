package background

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/release"
	"github.com/ty2huang/moneymap/apps/server/internal/updater"
)

// UpdateInbox is the folder in the server's data folder for StartUpdater.
func UpdateInbox(dataDir string) string { return filepath.Join(dataDir, inboxName) }

const (
	inboxName = "update"
	// More than any program in a release.
	maxProgram = 500 << 20
)

func newUpdater(dir string, inbox updater.Inbox, version, address string) (*updater.Updater, error) {
	file, ok := UpdatePackage()
	if !ok {
		return nil, errors.New("only the installed server can be updated")
	}
	source, err := release.Published()
	if err != nil {
		return nil, err
	}
	program, err := installedProgram()
	if err != nil {
		return nil, err
	}
	return updater.New(updater.Updater{
		Dir: dir, Inbox: inbox, Keys: source.Keys, Version: version, Package: file, Install: installPackage,
		Installed: func(ctx context.Context) (string, error) {
			out, err := exec.CommandContext(ctx, program, "version").Output()
			return strings.TrimSpace(string(out)), err
		},
		Health: "http://" + address + "/healthz",
	}), nil
}

// installWith runs the server in an archive's place, which installs itself.
func installWith(ctx context.Context, program string, contents io.Reader) error {
	file, err := os.OpenFile(program, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	size, err := io.Copy(file, io.LimitReader(contents, maxProgram))
	if err == nil && size == maxProgram {
		err = errors.New("the program is too big")
	}
	if err := errors.Join(err, file.Close()); err != nil {
		return err
	}
	return runInstaller(exec.CommandContext(ctx, program, "install"))
}

func runInstaller(command *exec.Cmd) error {
	var output bytes.Buffer
	command.Stdout, command.Stderr = &output, &output
	if err := command.Run(); err != nil {
		return fmt.Errorf("%s: %w: %s", filepath.Base(command.Path), err, lastPart(output.String()))
	}
	return nil
}

func lastPart(text string) string {
	const most = 2000
	return text[max(0, len(text)-most):]
}
