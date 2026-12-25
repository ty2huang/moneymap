package main

import (
	"errors"
	"strings"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

// Where WebView2 says which version is installed:
// https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution#detect-if-a-webview2-runtime-is-already-installed
const webView = `Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`

// checkPlatform finds a missing WebView2, without which Wails would open an empty window. Windows 11 always has it.
func checkPlatform() error {
	for _, place := range []struct {
		root registry.Key
		path string
	}{
		{registry.LOCAL_MACHINE, `SOFTWARE\WOW6432Node\` + webView},
		{registry.CURRENT_USER, `Software\` + webView},
	} {
		if version := installedVersion(place.root, place.path); version != "" && version != "0.0.0.0" {
			return nil
		}
	}
	return errors.New("This app needs Microsoft Edge WebView2, which isn't on this computer. Install it from " +
		"https://go.microsoft.com/fwlink/p/?LinkId=2124703 and open the app again.\n\n" +
		"The server itself doesn't need it, and may already be running.")
}

// letOthersTakeFocus lets the app that already runs put its window in front, if this one only tells it to. Windows only
// allows that to a program that the person just used, which is this one.
func letOthersTakeFocus() {
	const anyProcess = 0xFFFFFFFF
	_, _, _ = windows.NewLazySystemDLL("user32.dll").NewProc("AllowSetForegroundWindow").Call(anyProcess)
}

// pathKey is the same for all ways to spell a full path with small letters and capitals.
func pathKey(path string) string { return strings.ToLower(path) }

func installedVersion(root registry.Key, path string) string {
	key, err := registry.OpenKey(root, path, registry.QUERY_VALUE)
	if err != nil {
		return ""
	}
	defer func() { _ = key.Close() }()
	version, _, err := key.GetStringValue("pv")
	if err != nil {
		return ""
	}
	return version
}

// showError is for errors from before there's a window. This program has no terminal to print them in.
func showError(failure error) {
	text, err := windows.UTF16PtrFromString(failure.Error())
	if err != nil {
		return
	}
	title, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return
	}
	_, _ = windows.MessageBox(0, text, title, windows.MB_OK|windows.MB_ICONERROR)
}
