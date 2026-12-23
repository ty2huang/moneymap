package main

import (
	"errors"
	"os"
	"os/exec"
	"syscall"
)

// Windows asks the person for permission. What an elevated program prints can't be read, but its exit code can.
const elevated = `$ErrorActionPreference = 'Stop'
exit (Start-Process -FilePath $env:MONEYMAP_SERVER -ArgumentList install -Verb RunAs -WindowStyle Hidden -Wait -PassThru).ExitCode`

func install(server string) error {
	command := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", elevated)
	command.Env = append(os.Environ(), "MONEYMAP_SERVER="+server)
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if command.Run() != nil {
		return errors.New(`Windows didn't start it. To see why, run "moneymap-server install" in a terminal opened with "Run as administrator".`)
	}
	return nil
}
