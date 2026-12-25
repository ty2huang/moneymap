package tunnel

import (
	"os/exec"
	"syscall"
)

// startTied can't tie the program to this one: macOS has nothing like Pdeathsig.
func startTied(cmd *exec.Cmd) (release func(), err error) {
	cmd.Cancel = func() error { return cmd.Process.Signal(syscall.SIGTERM) }
	return func() {}, cmd.Start()
}
