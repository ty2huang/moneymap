package main

import (
	"cmp"
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/control/service"
	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/home"
	"github.com/ty2huang/moneymap/apps/server/internal/httpapi"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/market"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/rates"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	"github.com/ty2huang/moneymap/apps/server/internal/setup"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	"github.com/ty2huang/moneymap/apps/server/internal/timezone"
	"github.com/ty2huang/moneymap/apps/server/internal/tunnel"
	"github.com/ty2huang/moneymap/apps/server/internal/update"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
)

var (
	household    = store.Household{ID: "h_local", Currency: "CAD"}
	localMembers = []live.LocalMember{
		{UserID: "u_jordan", Name: "Jordan Lee", Role: "owner"},
		{UserID: "u_sam", Name: "Sam Lee", Role: "editor"},
		{UserID: "u_dev", Name: "Dev Patel", Role: "viewer"},
	}
)

// Set when building, with -ldflags "-X main.defaultCloud=https://example.com". The background service has no options, so
// a server without it can't be installed.
var defaultCloud string

// Set the same way, to the address that the default cloud had before. The server also works with the cloud there, because
// a new server is released before the cloud moves.
var formerCloud string

type config struct {
	addr, dataDir, cloud    string
	noTunnel, local, sample bool
	webDir, timeZone        string
}

func main() {
	args := os.Args[1:]
	if len(args) > 0 && slices.Contains([]string{"status", "update", "backup", "recover", "stop", "start"}, args[0]) {
		if err := controlCommand(args); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(args) > 0 && args[0] == "uninstall" {
		if err := uninstall(args[1:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if err := command(args); err != nil {
		slog.Error("moneymap-server failed", "error", err)
		os.Exit(1)
	}
}

var commandList = inEdition(`moneymap-server install     runs the server in the background, starting with the computer
moneymap-server status      shows the pairing code, or how the server is doing
moneymap-server start       starts it again after you stopped it
moneymap-server stop        stops it until you start it or the computer restarts
moneymap-server update      installs the newest version now, instead of when nobody is using the server
moneymap-server backup      shows the commands for backing up and restoring
moneymap-server recover     lets an owner back in who lost all their devices
moneymap-server uninstall   removes the server, and keeps the records unless you add --delete-data
moneymap-server version     prints which version this is
moneymap-server run         runs a server in this terminal until you close it; -help shows its options
`)

func wantsCommandList(args []string) bool {
	return len(args) == 0 || len(args) == 1 && slices.Contains([]string{"help", "-h", "-help", "--help"}, args[0])
}

func command(args []string) error {
	if wantsCommandList(args) {
		fmt.Print(commandList)
		return nil
	}
	switch strings.Join(args, " ") {
	case "install":
		if defaultCloud == "" {
			return errors.New("this build can't be installed, because it wasn't given a cloud to connect to; see apps/server/README.md")
		}
		return background.Install(edition.Current.Address)
	case "updater":
		return background.RunUpdater(httpapi.Version, edition.Current.Address)
	case "version":
		fmt.Println(httpapi.Version)
		return nil
	}
	c, err := parse(args)
	if err != nil {
		return err
	}
	return background.Run(func(ctx context.Context, stop func() error) error { return run(ctx, c, stop) })
}

// parse also takes options without "run", because that's how installed services start the server. Those stay as they are
// when it updates itself, and have to start an older version if it goes back to that.
func parse(args []string) (config, error) {
	if len(args) > 0 && args[0] == "run" {
		args = args[1:]
	}
	var c config
	flags := flag.NewFlagSet("moneymap-server run", flag.ExitOnError)
	flags.Usage = func() {
		fmt.Fprint(flags.Output(), inEdition("moneymap-server run [options]   runs the server until you close it\n\nOptions:\n"))
		flags.PrintDefaults()
	}
	flags.StringVar(&c.addr, "addr", edition.Current.Address, "address to listen on; with -local, :47821 lets other devices on the network connect")
	flags.StringVar(&c.dataDir, "data", "data", "folder for the household's records")
	flags.StringVar(&c.cloud, "cloud", defaultCloud, "address of the MoneyMap web app that people sign in to, such as https://example.com")
	flags.BoolVar(&c.noTunnel, "no-tunnel", false, "only let this computer's own browsers reach the records; for development")
	flags.BoolVar(&c.local, "local", false, "don't use a cloud, and let anyone who can reach the server in as a made-up member; never use it with real records")
	flags.BoolVar(&c.sample, "sample", false, "fill an empty household with made-up records; needs -local")
	flags.StringVar(&c.webDir, "web", "", "folder with the built web app, to serve it too; needs -local")
	flags.StringVar(&c.timeZone, "time-zone", "", "time zone of the household, such as America/Toronto, instead of this computer's; needs -local")
	if err := flags.Parse(args); err != nil {
		return config{}, err
	}
	if flags.NArg() > 0 {
		return config{}, fmt.Errorf("unknown command %q", flags.Arg(0))
	}
	return c, c.check()
}

// origins are the addresses where the cloud can be, and the web app with it. The first is the one it's meant to be at.
func (c config) origins() []string {
	if c.cloud == defaultCloud && formerCloud != "" {
		return []string{defaultCloud, formerCloud}
	}
	return []string{c.cloud}
}

func (c config) check() error {
	if c.local {
		return nil
	}
	if c.sample || c.webDir != "" || c.timeZone != "" {
		return errors.New("-sample, -web and -time-zone need -local")
	}
	if c.cloud == "" {
		return errors.New("say where people sign in with -cloud https://example.com, or use -local")
	}
	host, _, err := net.SplitHostPort(c.addr)
	if err != nil {
		return err
	}
	if ip, _ := netip.ParseAddr(host); host != "localhost" && !ip.IsLoopback() {
		return errors.New("-addr has to be an address that only this computer can reach, because the setup page shows the pairing code")
	}
	for _, origin := range c.origins() {
		if err := cloud.CheckOrigin(origin); err != nil {
			return err
		}
	}
	return nil
}

func run(ctx context.Context, c config, stop func() error) error {
	listener, err := net.Listen("tcp", c.addr)
	if err != nil {
		return err
	}
	defer func() { _ = listener.Close() }()
	if err := os.MkdirAll(c.dataDir, 0o700); err != nil {
		return err
	}
	// Before anything else opens the data folder, because this is what fails if another server is using it.
	controls, err := control.Listen(c.dataDir)
	if err != nil {
		return err
	}
	defer func() { _ = controls.Close() }()
	if c.local {
		return runLocal(ctx, c, listener, controls, stop)
	}
	return runPaired(ctx, c, listener, controls, stop)
}

func runLocal(ctx context.Context, c config, listener, controls net.Listener, stop func() error) (err error) {
	timeZone := timezone.OfComputer
	if c.timeZone != "" {
		timeZone = func(string) string { return c.timeZone }
	}
	household.TimeZone = cmp.Or(timeZone(""), "UTC")
	backups, err := backup.New(ctx, c.dataDir)
	if err != nil {
		return err
	}
	path := filepath.Join(c.dataDir, "household.db")
	slog.Warn("local mode: anyone who can reach this server can see and change its records")
	if c.sample {
		if err := addSample(ctx, path); err != nil {
			return err
		}
	}
	served, err := home.OpenHousehold(ctx, home.HouseholdOptions{
		Path: path, Household: household, SignIn: live.LocalSignIn{HouseholdID: household.ID, Members: localMembers},
		Channel: channel.Unencrypted, Backups: backups, Rates: rates.BankOfCanada, Prices: market.YahooFinance,
		TimeZone: timeZone, Version: httpapi.Version,
	})
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, served.Close()) }()
	backups.Use(served)

	group, ctx := errgroup.WithContext(ctx)
	group.Go(func() error { return backups.Run(ctx) })
	group.Go(func() error {
		return serveControl(ctx, controls, service.Options{
			Backups: backups, Version: httpapi.Version, ComputerName: computerName(), IsPaired: func() bool { return true },
			IsMovingIn: func() bool { return false }, MoveCode: func() string { return "" }, Stop: stop,
		})
	})
	group.Go(func() error {
		return serve(ctx, listener, httpapi.New(httpapi.Options{Live: served, LocalMembers: localMembers, WebDir: c.webDir}))
	})
	return group.Wait()
}

func computerName() string {
	name, _ := os.Hostname()
	return name
}

func serveControl(ctx context.Context, listener net.Listener, options service.Options) error {
	return serveWith(ctx, listener, &http.Server{
		Handler: control.CheckCallers(service.NewHandler(options)), ConnContext: control.ConnContext,
	})
}

func runPaired(ctx context.Context, c config, listener, controls net.Listener, stop func() error) (err error) {
	identity, err := cloud.LoadIdentity(filepath.Join(c.dataDir, "server-key.pem"))
	if err != nil {
		return err
	}
	key, err := channel.LoadKey(filepath.Join(c.dataDir, "channel-key.pem"))
	if err != nil {
		return err
	}
	backups, err := backup.New(ctx, c.dataDir)
	if err != nil {
		return err
	}
	ownerRecovery := &recovery.Recovery{}
	served, err := home.Open(ctx, home.Options{
		Dir: c.dataDir, ServerID: identity.ID(), ChannelKey: key, Version: httpapi.Version, WebOrigins: c.origins(), Backups: backups,
		Rates: rates.BankOfCanada, Prices: market.YahooFinance, Recovery: ownerRecovery,
		TimeZone: timezone.OfComputer,
	})
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, served.Close()) }()
	backups.Use(served)

	group, ctx := errgroup.WithContext(ctx)
	computer, securityCode := computerName(), channel.SecurityCode(key.Public())
	var useRoute func(tunnel.Route)
	var link *cloud.Link
	updates, err := newUpdates(c, served, backups, func(s update.Status) { link.SetUpdate(updateReport(s)) })
	if err != nil {
		return err
	}
	var onUpdateRequest func()
	if updates != nil {
		onUpdateRequest = func() {
			go func() {
				// The status says what went wrong.
				_ = updates.Now(ctx)
				// Even if nothing changed, because the cloud waits for an answer.
				updates.Report()
			}()
		}
	}
	link = cloud.NewLink(cloud.Options{
		Origins: c.origins(), Identity: identity, ComputerName: computer, Version: httpapi.Version,
		ChannelKey: key.Public(), Protocol: live.Protocol, OnUpdateRequest: onUpdateRequest,
		OnAssignment: func(ctx context.Context, assignment *cloudv1.Assignment) error {
			if err := served.Assign(ctx, assignment); err != nil {
				return err
			}
			useRoute(served.Route())
			return nil
		},
	})
	if updates != nil {
		updates.Report()
		group.Go(func() error { return updates.Run(ctx) })
	}
	if c.noTunnel {
		direct, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			return err
		}
		group.Go(func() error { return serve(ctx, direct, served) })
		link.SetAddress("http://" + direct.Addr().String())
		useRoute = func(tunnel.Route) {}
	} else {
		t, tunnelErr := tunnel.New(tunnel.Options{Dir: c.dataDir, Handler: served, OnAddress: link.SetAddress})
		if tunnelErr != nil {
			return tunnelErr
		}
		defer func() { err = errors.Join(err, t.Close()) }()
		useRoute = func(route tunnel.Route) {
			if route == (tunnel.Route{}) {
				link.SetAddress("")
			}
			t.Use(route)
		}
	}
	useRoute(served.Route())

	group.Go(func() error {
		if err := settle(ctx, served, updates); err != nil {
			if ctx.Err() != nil {
				return nil
			}
			return err
		}
		return link.Run(ctx)
	})
	group.Go(func() error { return served.RunMoves(ctx, link) })
	group.Go(func() error { return served.WatchPeople(ctx, link.SetPeople) })
	group.Go(func() error { return backups.Run(ctx) })
	group.Go(func() error {
		return serveControl(ctx, controls, service.Options{
			Backups: backups, Version: httpapi.Version, ComputerName: computer, WebOrigin: link.Origin, SecurityCode: securityCode,
			IsPaired: served.IsPaired, IsMovingIn: served.IsMovingIn, MoveCode: served.MoveCode, WatchPairing: link.WatchPairing, IsConnected: link.IsConnected,
			Updates: updates, Recovery: ownerRecovery, ChecksDevices: served.ChecksDevices, Stop: stop,
		})
	})
	group.Go(func() error {
		return serve(ctx, listener, httpapi.New(httpapi.Options{Setup: setup.New(setup.Options{
			ServerName: edition.Current.Title,
			WebOrigin:  link.Origin, ComputerName: computer, SecurityCode: securityCode,
			IsPaired: served.IsPaired, IsMovingIn: served.IsMovingIn, MoveCode: served.MoveCode, WatchPairing: link.WatchPairing,
		})}))
	})
	if !served.IsPaired() {
		slog.Info("open the setup page to pair this server", "address", "http://"+listener.Addr().String())
	}
	return group.Wait()
}

func serve(ctx context.Context, listener net.Listener, handler http.Handler) error {
	return serveWith(ctx, listener, &http.Server{Handler: handler})
}

func serveWith(ctx context.Context, listener net.Listener, server *http.Server) error {
	server.ReadHeaderTimeout = 10 * time.Second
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

func addSample(ctx context.Context, path string) (err error) {
	records, err := store.Open(ctx, path, household)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, records.Close()) }()
	added, err := records.AddSample(ctx, member.Member{
		UserID: localMembers[0].UserID, HouseholdID: household.ID, Role: member.RoleNamed(localMembers[0].Role),
	})
	if added {
		slog.Info("added made-up records")
	}
	return err
}
