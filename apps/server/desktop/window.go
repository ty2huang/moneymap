package main

import (
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
)

// desktopWindow is made again each time it's opened, because one that's only hidden would keep its web view in memory.
type desktopWindow struct {
	app      *application.App
	onClosed func()

	mu      sync.Mutex
	current *application.WebviewWindow
}

func (w *desktopWindow) isOpen() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.current != nil
}

func (w *desktopWindow) open() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.current != nil {
		w.current.Restore()
		w.current.Focus()
		return
	}
	address := "/"
	if edition.Current.IsStaging {
		// src/edition.ts reads it.
		address = "/?staging"
	}
	window := w.app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title: name, Width: 416, Height: 610, MinWidth: 360, MinHeight: 480,
		URL:              address,
		BackgroundColour: application.NewRGB(255, 255, 255),
		Linux:            application.LinuxWindow{Icon: icon()},
		Windows:          lightWindow(),
	})
	window.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) {
		w.mu.Lock()
		w.current = nil
		w.mu.Unlock()
		w.onClosed()
	})
	w.current = window
}
