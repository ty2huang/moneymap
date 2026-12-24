// The desktop app is a window onto the MoneyMap Server that runs in the background on this computer. The server doesn't
// need it: its commands do the same.
package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"

	"connectrpc.com/connect"
	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1/controlv1connect"
)

var name = edition.Current.Title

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
	if err := checkPlatform(); err != nil {
		return err
	}
	installed, err := background.DataFolder()
	if err != nil {
		return err
	}
	dataDir := flag.String("data", installed, "data folder of the server to control")
	flag.Parse()
	client, err := control.NewClient(*dataDir)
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
	windowsOptions := application.WindowsOptions{WebviewUserDataPath: filepath.Join(cache, name)}
	if debuggingPort != "" {
		windowsOptions.AdditionalBrowserArgs = []string{"--remote-debugging-port=" + debuggingPort}
	}

	icon, address := realIcon, "/"
	if edition.Current.IsStaging {
		// src/edition.ts reads the address.
		icon, address = stagingIcon, "/?staging"
	}

	var window *application.WebviewWindow
	app := application.New(application.Options{
		Name:     name,
		Icon:     icon,
		LogLevel: slog.LevelWarn,
		Assets:   application.AssetOptions{Handler: handler(client, page), DisableLogging: true},
		Services: []application.Service{application.NewService(&Desktop{server: client})},
		Windows:  windowsOptions,
		Linux:    application.LinuxOptions{ApplicationID: edition.Current.AppID},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: edition.Current.AppID,
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				window.Restore()
				window.Focus()
			},
		},
	})
	window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title: name, Width: 416, Height: 610, MinWidth: 360, MinHeight: 480,
		URL:              address,
		BackgroundColour: application.NewRGB(255, 255, 255),
		Linux:            application.LinuxWindow{Icon: icon},
		Windows:          lightWindow(),
	})
	return app.Run()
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
