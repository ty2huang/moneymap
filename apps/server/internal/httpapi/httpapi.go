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

var Version = "dev"

type Options struct {
	// For local mode.
	Live         http.Handler
	LocalMembers []live.LocalMember
	WebDir       string

	// The setup page, for pairing with the cloud.
	Setup http.Handler

	// IsReady is false while the server isn't sure yet that it works. Nil is always.
	IsReady func() bool
}

func New(options Options) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if options.IsReady != nil && !options.IsReady() {
			http.Error(w, "still starting", http.StatusServiceUnavailable)
			return
		}
		health(w, r)
	})
	if options.Live != nil {
		mux.Handle("GET /ws", options.Live)
	}
	if options.LocalMembers != nil {
		mux.HandleFunc("GET /api/local/members", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(options.LocalMembers)
		})
	}
	if options.WebDir != "" {
		mux.Handle("GET /", webApp(options.WebDir))
	}
	if options.Setup != nil {
		mux.Handle("GET /", options.Setup)
	}
	return checkHost(mux)
}

// health needs no sign-in, so it must never include anything about the household.
func health(w http.ResponseWriter, _ *http.Request) {
	body, err := protojson.Marshal(&homev1.ServerStatus{Version: Version})
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}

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

// checkHost stops DNS rebinding, where a website points its own name at this computer to read the records through a
// member's browser.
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
