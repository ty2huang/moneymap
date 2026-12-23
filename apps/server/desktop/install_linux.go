package main

import (
	"errors"
	"os/exec"
	"strings"
)

func install(server string) error {
	output, err := exec.Command(server, "install").CombinedOutput()
	if err != nil {
		return errors.New(strings.TrimSpace(string(output)))
	}
	return nil
}
