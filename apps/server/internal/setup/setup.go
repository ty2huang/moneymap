// Package setup is the page that shows the pairing code, on the computer that runs the server.
package setup

import (
	"embed"
	"encoding/json"
	"io/fs"
	"net/http"

	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
)

//go:embed page
var files embed.FS

type Options struct {
	ServerName string
	// WebOrigin is where people open MoneyMap, such as "https://example.com".
	WebOrigin    func() string
	ComputerName string
	// SecurityCode is what apps show too, so that people can check they're connected to this computer.
	SecurityCode string
	IsPaired     func() bool
	IsMovingIn   func() bool
	// MoveCode is empty unless an owner has to type it before the household can move here.
	MoveCode     func() string
	WatchPairing func() cloud.Status
}

type status struct {
	ServerName   string `json:"serverName"`
	WebOrigin    string `json:"webOrigin"`
	ComputerName string `json:"computerName"`
	Connected    bool   `json:"connected"`
	Paired       bool   `json:"paired"`
	MovingIn     bool   `json:"movingIn"`
	// The end-to-end tests of web apps that were already released read this from newer servers.
	Code         string `json:"code,omitempty"`
	MoveCode     string `json:"moveCode,omitempty"`
	SecurityCode string `json:"securityCode"`
}

// New must only be reachable from this computer. Anyone who sees the code can pair the server with their own household.
func New(o Options) http.Handler {
	page, err := fs.Sub(files, "page")
	if err != nil {
		panic(err)
	}
	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServerFS(page))
	mux.HandleFunc("GET /api/setup", func(w http.ResponseWriter, _ *http.Request) {
		s := status{ServerName: o.ServerName, WebOrigin: o.WebOrigin(), ComputerName: o.ComputerName, Paired: o.IsPaired(), MovingIn: o.IsMovingIn(), MoveCode: o.MoveCode(), SecurityCode: o.SecurityCode}
		link := o.WatchPairing()
		s.Connected = link.Connected
		if !s.Paired {
			s.Code = link.PairingCode
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(s)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'")
		mux.ServeHTTP(w, r)
	})
}
