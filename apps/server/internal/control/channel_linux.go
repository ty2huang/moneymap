package control

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"os"
	"path/filepath"

	"golang.org/x/sys/unix"
)

const whoMayCall = "only the person that MoneyMap Server runs as can control it"

func addressFor(dataDir string) (string, error) {
	dir, err := filepath.Abs(dataDir)
	return filepath.Join(dir, "control.sock"), err
}

func listen(address string) (net.Listener, error) {
	if conn, err := net.Dial("unix", address); err == nil {
		return nil, errors.Join(errors.New("another MoneyMap Server is using this data folder"), conn.Close())
	}
	// One that stopped without cleaning up leaves its socket.
	if err := os.Remove(address); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	listener, err := net.Listen("unix", address)
	if err != nil {
		return nil, fmt.Errorf("opening the control socket, whose path can have at most 107 characters: %w", err)
	}
	return listener, nil
}

func dial(ctx context.Context, address string) (net.Conn, error) {
	return (&net.Dialer{}).DialContext(ctx, "unix", address)
}

func isNothingThere(err error) bool {
	return errors.Is(err, unix.ENOENT) || errors.Is(err, unix.ECONNREFUSED)
}

func checkCaller(conn net.Conn) error {
	raw, err := conn.(*net.UnixConn).SyscallConn()
	if err != nil {
		return err
	}
	var caller *unix.Ucred
	var callerErr error
	if err := raw.Control(func(fd uintptr) {
		caller, callerErr = unix.GetsockoptUcred(int(fd), unix.SOL_SOCKET, unix.SO_PEERCRED)
	}); err != nil {
		return err
	}
	if callerErr != nil {
		return callerErr
	}
	if caller.Uid != 0 && int(caller.Uid) != os.Geteuid() {
		return fmt.Errorf("called by user %d", caller.Uid)
	}
	return nil
}

func networkPath(path string) string { return path }

func giveAccess(string) error {
	return errors.New("the server already runs as this person")
}
