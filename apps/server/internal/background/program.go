package background

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// A new version can take a while to change a large database before it answers.
const startLimit = 3 * time.Minute

// replaceProgram puts a copy of this program at path. If it fails, it leaves the one that was there.
func replaceProgram(path, address string) error {
	if err := checkFree(address); err != nil {
		return err
	}
	if err := copySelf(path); err != nil {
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
	if err == nil {
		err = partial.Chmod(0o755)
	}
	if err := errors.Join(err, partial.Close()); err != nil {
		return errors.Join(err, os.Remove(partial.Name()))
	}
	return fileswap.Rename(context.Background(), partial.Name(), to)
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
	fmt.Printf("MoneyMap Server is running, and will start with this computer.\n"+
		"To pair it with your household, open http://%s on this computer.\n"+
		"Its records are in %s\n", address, data)
}

func printUninstalled(data string) {
	fmt.Printf("MoneyMap Server is uninstalled. Its records are still in %s\n", data)
}
