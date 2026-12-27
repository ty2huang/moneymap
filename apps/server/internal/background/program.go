package background

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
)

// A new version can take a while to change a large database before it answers.
const startLimit = 5 * time.Minute

// replaceProgram puts a copy of this program at path. If it fails, it leaves the one that was there.
func replaceProgram(path, address string) error {
	if err := checkFree(address); err != nil {
		return err
	}
	if err := copySelf(path, replaceRunning); err != nil {
		return fmt.Errorf("copying the server to %s: %w", path, err)
	}
	return nil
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

func copySelf(to string, rename func(ctx context.Context, from, to string) error) (err error) {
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
	if err == nil {
		err = partial.Chmod(0o755)
	}
	if err == nil {
		// Otherwise a power cut could leave an empty program, and then nothing could finish the update.
		err = partial.Sync()
	}
	if err := errors.Join(err, partial.Close()); err != nil {
		return errors.Join(err, os.Remove(partial.Name()))
	}
	return rename(context.Background(), partial.Name(), to)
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

func printInstalled(address, data string) {
	fmt.Printf("%s is running, and will start with this computer.\n"+
		"To pair it with your household, open http://%s on this computer.\n"+
		"Its records are in %s\n", edition.Current.Title, address, data)
}

func printUninstalled(data string) {
	if left := Undeleted(data); left != "" {
		fmt.Fprintf(os.Stderr, "An earlier deletion didn't finish. What's left in %s won't be restored by reinstalling.\n", left)
	}
	if _, err := os.Stat(data); errors.Is(err, fs.ErrNotExist) {
		fmt.Printf("%s is uninstalled.\n", edition.Current.Title)
		return
	}
	fmt.Printf("%s is uninstalled. Its records are still in %s\n", edition.Current.Title, data)
}
