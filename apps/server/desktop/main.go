// The desktop app is a window onto the MoneyMap Server that runs in the background on this computer. The server doesn't
// need it: its commands do the same.
package main

import (
	"context"
	"crypto/sha256"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"slices"

	"connectrpc.com/connect"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1/controlv1connect"
)

var name = edition.Current.Title

// An app for another server than the installed one adds to these, so that both can run at the same time.
var (
	appID = edition.Current.AppID
	// folderName is what this app's folders among the person's settings and caches are called.
	folderName = name
)

// The Windows test builds the app with this set, to use its window through the web view's debugging port. Wails ignores
// the web view's own setting for it.
var debuggingPort string

//go:embed all:dist
var dist embed.FS

//go:embed packaging/icon.png
var realIcon []byte

//go:embed packaging/staging/icon.png
var stagingIcon []byte

func main() {
	if err := run(); err != nil {
		showError(err)
		os.Exit(1)
	}
}

func run() error {
	isInBackground := flag.Bool("tray", false, "only show the icon in the Windows taskbar, without opening the window")
	afterProcess := flag.Uint("after", 0, "ID of a process of this app to wait for, so that this one can take its place")
	installed, err := background.DataFolder()
	if err != nil {
		return err
	}
	typed := flag.String("data", installed, "data folder of the server to control")
	flag.Parse()
	dataDir, err := filepath.Abs(*typed)
	if err != nil {
		return err
	}
	if pathKey(dataDir) == pathKey(installed) {
		dataDir = installed
	} else {
		suffix := suffixFor(dataDir)
		appID += suffix
		folderName += suffix
	}
	if *afterProcess != 0 {
		waitForEnd(uint32(*afterProcess))
	}
	if *isInBackground && isTrayHidden() {
		return nil
	}
	if err := checkPlatform(); err != nil {
		if *isInBackground {
			// Windows started it, so nobody asked for the window that can't be shown.
			return nil
		}
		return err
	}
	if !*isInBackground {
		letOthersTakeFocus()
	}
	client, err := control.NewClient(dataDir)
	if err != nil {
		return err
	}
	page, err := fs.Sub(dist, "dist")
	if err != nil {
		return err
	}
	cache, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	windowsOptions := application.WindowsOptions{
		WebviewUserDataPath: filepath.Join(cache, folderName),
		// The icon in the taskbar stays. See desktopWindow.
		DisableQuitOnLastWindowClosed: true,
	}
	if debuggingPort != "" {
		windowsOptions.AdditionalBrowserArgs = []string{"--remote-debugging-port=" + debuggingPort}
	}

	desktop := &Desktop{server: client, dataDir: dataDir, isInstalledServer: dataDir == installed}
	window := &desktopWindow{}
	started := make(chan struct{})
	app := application.New(application.Options{
		Name:     name,
		Icon:     icon(),
		LogLevel: slog.LevelWarn,
		Assets:   application.AssetOptions{Handler: handler(client, page), DisableLogging: true},
		Services: []application.Service{application.NewService(desktop)},
		Windows:  windowsOptions,
		Linux:    application.LinuxOptions{ApplicationID: appID},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: appID,
			OnSecondInstanceLaunch: func(second application.SecondInstanceData) {
				<-started
				if !slices.Contains(second.Args, "-tray") {
					window.open()
				}
			},
		},
	})
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) { close(started) })
	window.app = app
	desktop.tray = newTray(app, desktop, window)
	window.onClosed = desktop.tray.onWindowClosed
	if !*isInBackground {
		window.open()
	}
	return app.Run()
}

func suffixFor(dataDir string) string {
	sum := sha256.Sum256([]byte(pathKey(dataDir)))
	return fmt.Sprintf("-%x", sum[:4])
}

func icon() []byte {
	if edition.Current.IsStaging {
		return stagingIcon
	}
	return realIcon
}

// lightWindow gives the window a white title bar, like its page, which has no dark version.
func lightWindow() application.WindowsWindow {
	white := uint32(0xFFFFFF)
	theme := &application.WindowTheme{TitleBarColour: &white}
	return application.WindowsWindow{
		Theme:       application.Light,
		CustomTheme: application.ThemeSettings{LightModeActive: theme, LightModeInactive: theme},
	}
}

// handler answers the window. No other program can reach it, because it isn't on the network.
func handler(server controlv1connect.ControlServiceHandler, page fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.Handle(controlv1connect.NewControlServiceHandler(server, connect.WithInterceptors(connect.UnaryInterceptorFunc(passOnErrors))))
	mux.Handle("/", application.AssetFileServerFS(page))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// React Aria sets styles on elements.
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
		mux.ServeHTTP(w, r)
	})
}

// passOnErrors gives the window the server's own errors. Connect hides errors that came from another server unless
// they're made again.
func passOnErrors(next connect.UnaryFunc) connect.UnaryFunc {
	return func(ctx context.Context, request connect.AnyRequest) (connect.AnyResponse, error) {
		response, err := next(ctx, request)
		if errors.Is(err, control.ErrNotRunning) {
			return nil, connect.NewError(connect.CodeUnavailable, control.ErrNotRunning)
		}
		received := (*connect.Error)(nil)
		if !errors.As(err, &received) {
			return response, err
		}
		passed := connect.NewError(received.Code(), errors.New(received.Message()))
		for _, detail := range received.Details() {
			passed.AddDetail(detail)
		}
		return nil, passed
	}
}
