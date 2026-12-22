// Package httpapi is what MoneyMap Server answers over HTTP.
package httpapi

import (
	"encoding/json"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path"
	"strings"

	"google.golang.org/protobuf/encoding/protojson"

	"github.com/ty2huang/moneymap/apps/server/internal/live"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// Version is the server's own version. Release builds set it with -ldflags.
var Version = "dev"

// Options are what the server offers besides its health.
type Options struct {
	Live         http.Handler       // the WebSocket apps connect to
	LocalMembers []live.LocalMember // in local mode, who there is to choose from
	WebDir       string             // the built web app, if the server should serve it
}

// New returns the server's routes.
func New(options Options) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", health)
	mux.Handle("GET /ws", options.Live)
	if options.LocalMembers != nil {
		mux.HandleFunc("GET /api/local/members", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(options.LocalMembers)
		})
	}
	if options.WebDir != "" {
		mux.Handle("GET /", webApp(options.WebDir))
	}
	return checkHost(mux)
}

// health says the server is running. It needs no sign-in, so it must never include anything about the household.
func health(w http.ResponseWriter, _ *http.Request) {
	body, err := protojson.Marshal(&homev1.ServerStatus{Version: Version})
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}

// webApp serves the built files. An address without a file is one of the app's own pages, so it gets the app.
func webApp(dir string) http.Handler {
	root := os.DirFS(dir)
	files := http.FileServerFS(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if path.Ext(name) == "" {
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFileFS(w, r, root, "index.html")
			return
		}
		files.ServeHTTP(w, r)
	})
}

// checkHost only answers to addresses on the home network: a number, localhost or this computer's name. Otherwise a
// website could point its own name at this computer and read the records through a member's browser.
func checkHost(next http.Handler) http.Handler {
	computer, _ := os.Hostname()
	computer = strings.ToLower(computer)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		host = strings.ToLower(strings.Trim(host, "[]"))
		_, err := netip.ParseAddr(host)
		isComputer := computer != "" && (host == computer || host == computer+".local")
		if err != nil && host != "localhost" && !isComputer {
			http.Error(w, "unknown host", http.StatusMisdirectedRequest)
			return
		}
		next.ServeHTTP(w, r)
	})
}
