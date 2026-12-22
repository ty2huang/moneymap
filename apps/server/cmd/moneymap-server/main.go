// Command moneymap-server keeps a household's records on its own computer and serves them to its apps.
package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/httpapi"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// Until there's sign-in and pairing, there is one household, and these are the people in it.
var (
	household    = store.Household{ID: "h_local", Currency: "CAD"}
	localMembers = []live.LocalMember{
		{UserID: "u_jordan", Name: "Jordan Lee", Role: "owner"},
		{UserID: "u_sam", Name: "Sam Lee", Role: "editor"},
		{UserID: "u_dev", Name: "Dev Patel", Role: "viewer"},
	}
)

type config struct {
	addr, dataDir, webDir, timeZone string
	local, sample                   bool
}

func main() {
	var c config
	flag.StringVar(&c.addr, "addr", "127.0.0.1:47821", "address to listen on; :47821 lets other devices on the network connect")
	flag.StringVar(&c.dataDir, "data", "data", "folder for the household's records")
	flag.StringVar(&c.webDir, "web", "", "folder with the built web app, to serve it too")
	flag.StringVar(&c.timeZone, "time-zone", "America/Toronto", "time zone for a new household")
	flag.BoolVar(&c.local, "local", false, "let anyone who can reach the server in, as a made-up member; never use it with real records")
	flag.BoolVar(&c.sample, "sample", false, "fill an empty household with made-up records; needs -local")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	if err := run(ctx, c); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, c config) (err error) {
	if c.sample && !c.local {
		return errors.New("-sample needs -local")
	}
	listener, err := net.Listen("tcp", c.addr)
	if err != nil {
		return err
	}
	defer func() { _ = listener.Close() }()

	household.TimeZone = c.timeZone
	records, err := store.Open(ctx, filepath.Join(c.dataDir, "household.db"), household)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, records.Close()) }()

	options := httpapi.Options{WebDir: c.webDir}
	var signIn live.SignIn = live.NoSignIn{}
	if c.local {
		local := live.LocalSignIn{HouseholdID: household.ID, Members: localMembers}
		signIn, options.LocalMembers = local, localMembers
		slog.Warn("local mode: anyone who can reach this server can see and change its records")
		if c.sample {
			if err := addSample(ctx, records, local); err != nil {
				return err
			}
		}
	}
	hub := live.NewHub(records, signIn, httpapi.Version)
	defer hub.Close()
	options.Live = hub
	server := &http.Server{Handler: httpapi.New(options), ReadHeaderTimeout: 10 * time.Second}

	failed := make(chan error, 1)
	go func() { failed <- server.Serve(listener) }()
	slog.Info("listening", "addr", listener.Addr().String())

	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil && !errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	return nil
}

func addSample(ctx context.Context, records *store.Store, local live.LocalSignIn) error {
	jordan, err := local.Member("local:" + localMembers[0].UserID)
	if err != nil {
		return err
	}
	added, err := records.AddSample(ctx, jordan)
	if added {
		slog.Info("added made-up records")
	}
	return err
}
