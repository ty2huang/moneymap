package main

import "github.com/wailsapp/wails/v3/pkg/application"

// tray does nothing on Linux, because many desktops there have no place for such icons. So the app is only a window.
type tray struct{}

func newTray(*application.App, *Desktop, *desktopWindow, bool) *tray { return &tray{} }

func (*tray) look()                     {}
func (*tray) show() error               { return nil }
func (*tray) onWindowClosed()           {}
func (*tray) replaceThisProcess() error { return nil }

func isTrayHidden() bool { return false }

func waitForEnd(uint32) {}
