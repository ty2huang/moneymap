package background

import (
	"errors"
	"slices"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const environmentKey = `SYSTEM\CurrentControlSet\Control\Session Manager\Environment`

// addToSearchPath lets every account run the programs in dir by name, in terminals opened from now on.
func addToSearchPath(dir string) error {
	return changeSearchPath(func(path string) string { return withFolder(path, dir) })
}

func removeFromSearchPath(dir string) error {
	return changeSearchPath(func(path string) string { return withoutFolder(path, dir) })
}

func withFolder(path, dir string) string {
	if withoutFolder(path, dir) != path {
		return path
	}
	return strings.TrimSuffix(path, ";") + ";" + dir
}

func withoutFolder(path, dir string) string {
	folders := strings.Split(path, ";")
	return strings.Join(slices.DeleteFunc(folders, func(f string) bool { return strings.EqualFold(f, dir) }), ";")
}

func changeSearchPath(change func(string) string) (err error) {
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, environmentKey, registry.QUERY_VALUE|registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, key.Close()) }()
	// This keeps variables such as %SystemRoot% in it as they are, and so does its type.
	path, kind, err := key.GetStringValue("Path")
	if err != nil {
		return err
	}
	changed := change(path)
	if changed == path {
		return nil
	}
	if kind == registry.EXPAND_SZ {
		err = key.SetExpandStringValue("Path", changed)
	} else {
		err = key.SetStringValue("Path", changed)
	}
	if err != nil {
		return err
	}
	return announceEnvironment()
}

// announceEnvironment makes Explorer read the environment again. Otherwise new terminals get the old one until the next
// sign-in.
func announceEnvironment() error {
	const (
		broadcast           = 0xffff
		settingChange       = 0x001a
		abortIfHung         = 0x0002
		timeoutMilliseconds = 5000
	)
	environment, err := windows.UTF16PtrFromString("Environment")
	if err != nil {
		return err
	}
	send := windows.NewLazySystemDLL("user32.dll").NewProc("SendMessageTimeoutW")
	if err := send.Find(); err != nil {
		return err
	}
	// A program that doesn't answer isn't a reason to fail the install, so what it returns doesn't matter.
	_, _, _ = send.Call(broadcast, settingChange, 0, uintptr(unsafe.Pointer(environment)), abortIfHung, timeoutMilliseconds, 0)
	return nil
}
