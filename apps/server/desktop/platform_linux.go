package main

import (
	"fmt"
	"os"
)

// checkPlatform has nothing to find: without its libraries, the program doesn't start at all.
func checkPlatform() error { return nil }

func showError(err error) { _, _ = fmt.Fprintln(os.Stderr, err) }

func letOthersTakeFocus() {}

func pathKey(path string) string { return path }
