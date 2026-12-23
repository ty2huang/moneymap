package tunnel

import (
	"os/exec"
	"runtime"
	"syscall"
)

// startTied starts a program that ends when this one does, even after a crash. Call release from the same goroutine
// once the program has exited.
func startTied(cmd *exec.Cmd) (release func(), err error) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
	cmd.Cancel = func() error { return cmd.Process.Signal(syscall.SIGTERM) }
	// Linux sends Pdeathsig when the thread that started the program ends, and Go can end an unlocked one early.
	runtime.LockOSThread()
	if err := cmd.Start(); err != nil {
		runtime.UnlockOSThread()
		return nil, err
	}
	return runtime.UnlockOSThread, nil
}
