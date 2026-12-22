package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/httpapi"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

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

// defaultAddr is only reachable from this computer.
const defaultAddr = "127.0.0.1:47821"

func main() {
	if err := command(os.Args[1:]); err != nil {
		slog.Error("moneymap-server failed", "error", err)
		os.Exit(1)
	}
}

func command(args []string) error {
	switch strings.Join(args, " ") {
	case "install":
		return background.Install(defaultAddr)
	case "uninstall":
		return background.Uninstall()
	}
	c, err := parse(args)
	if err != nil {
		return err
	}
	return background.Run(func(ctx context.Context) error { return run(ctx, c) })
}

func parse(args []string) (config, error) {
	var c config
	flags := flag.NewFlagSet("moneymap-server", flag.ExitOnError)
	flags.Usage = func() {
		fmt.Fprint(flags.Output(), `moneymap-server [options]   runs the server until you close it
moneymap-server install     runs it in the background, starting with the computer (Windows only)
moneymap-server uninstall   stops that, and keeps the records

Options:
`)
		flags.PrintDefaults()
	}
	flags.StringVar(&c.addr, "addr", defaultAddr, "address to listen on; :47821 lets other devices on the network connect")
	flags.StringVar(&c.dataDir, "data", "data", "folder for the household's records")
	flags.StringVar(&c.webDir, "web", "", "folder with the built web app, to serve it too")
	flags.StringVar(&c.timeZone, "time-zone", "America/Toronto", "time zone for a new household")
	flags.BoolVar(&c.local, "local", false, "let anyone who can reach the server in, as a made-up member; never use it with real records")
	flags.BoolVar(&c.sample, "sample", false, "fill an empty household with made-up records; needs -local")
	if err := flags.Parse(args); err != nil {
		return config{}, err
	}
	if flags.NArg() > 0 {
		return config{}, fmt.Errorf("unknown command %q", flags.Arg(0))
	}
	return c, nil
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
