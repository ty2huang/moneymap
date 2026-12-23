package tunnel

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const (
	fakeEnv   = "MONEYMAP_FAKE_CLOUDFLARED"
	testToken = "a-tunnel-token"
	patience  = 20 * time.Second
)

var quickly = timing{
	poll:          10 * time.Millisecond,
	unreachable:   300 * time.Millisecond,
	unpublished:   300 * time.Millisecond,
	firstRetry:    10 * time.Millisecond,
	maxRetry:      50 * time.Millisecond,
	checksumRetry: time.Hour,
}

// The tests download this test program as if it were cloudflared, and run it.
func TestMain(m *testing.M) {
	if mode := os.Getenv(fakeEnv); mode != "" {
		fakeCloudflared(mode)
		return
	}
	os.Exit(m.Run())
}

// fakeCloudflared uses the origin's own address as the public hostname, so tests can reach the handler at the address
// they're given. It holds a request open to the origin, so tests can tell when it exits.
func fakeCloudflared(mode string) {
	args := os.Args[1:]
	origin := args[slices.Index(args, "--url")+1]
	named := args[len(args)-1] == "run"
	if token := os.Getenv("TUNNEL_TOKEN"); named != (token == testToken) || strings.Contains(strings.Join(args, " "), testToken) {
		fmt.Fprintln(os.Stderr, "wrong token")
		os.Exit(1)
	}
	hostname := strings.TrimPrefix(origin, "http://")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ready", func(w http.ResponseWriter, _ *http.Request) {
		if mode == "never ready" {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	})
	mux.HandleFunc("GET /quicktunnel", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]string{"hostname": hostname})
	})
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	go func() { _ = http.Serve(listener, mux) }()
	fmt.Fprintln(os.Stderr, `not JSON`)
	fmt.Fprintf(os.Stderr, `{"level":"info","message":"Starting metrics server on %s/metrics"}`+"\n", listener.Addr())
	res, err := http.Get(origin + "/running")
	if err == nil {
		_, _ = io.Copy(io.Discard, res.Body)
	}
}

// origin is the handler behind a tunnel. It hears from each fake cloudflared as it starts and exits.
type origin struct {
	started, exited chan struct{}
	crash           chan struct{}
}

func newOrigin() origin {
	return origin{started: make(chan struct{}, 100), exited: make(chan struct{}, 100), crash: make(chan struct{})}
}

func (o origin) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/running" {
		_, _ = io.WriteString(w, "from home")
		return
	}
	o.started <- struct{}{}
	w.WriteHeader(http.StatusOK)
	_ = http.NewResponseController(w).Flush()
	select {
	case <-r.Context().Done():
	case <-o.crash:
	}
	o.exited <- struct{}{}
}

type download struct {
	release
	count *atomic.Int32
}

func serveDownload(t *testing.T) download {
	t.Helper()
	program, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	sum, err := fileSum(program)
	if err != nil {
		t.Fatal(err)
	}
	var count atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count.Add(1)
		http.ServeFile(w, r, program)
	}))
	t.Cleanup(server.Close)
	return download{release{url: server.URL + "/cloudflared", sha256: sum}, &count}
}

func startTunnel(t *testing.T, mode string, o origin) (tunnel *Tunnel, addresses chan string) {
	t.Helper()
	return startTunnelInDNS(t, mode, o, func(context.Context, string) bool { return true })
}

func startTunnelInDNS(t *testing.T, mode string, o origin, published func(context.Context, string) bool) (tunnel *Tunnel, addresses chan string) {
	t.Helper()
	t.Setenv(fakeEnv, mode)
	addresses = make(chan string, 100)
	tunnel, err := newTunnel(Options{Dir: t.TempDir(), Handler: o, OnAddress: func(url string) { addresses <- url }},
		serveDownload(t).release, quickly, published)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := tunnel.Close(); err != nil {
			t.Error(err)
		}
	})
	return tunnel, addresses
}

func receive[T any](t *testing.T, from <-chan T, what string) T {
	t.Helper()
	select {
	case got := <-from:
		return got
	case <-time.After(patience):
		t.Fatalf("timed out waiting for %s", what)
		panic("unreachable")
	}
}

func TestQuickTunnelReachesTheHandler(t *testing.T) {
	tunnel, addresses := startTunnel(t, "works", newOrigin())
	tunnel.Use(Route{Quick: true})

	address := receive(t, addresses, "an address")
	res, err := http.Get(strings.Replace(address, "https://", "http://", 1))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	if body, _ := io.ReadAll(res.Body); string(body) != "from home" {
		t.Errorf("got %q through the tunnel", body)
	}
}

func TestPermanentTunnelUsesItsTokenAndHostname(t *testing.T) {
	tunnel, addresses := startTunnel(t, "works", newOrigin())
	tunnel.Use(Route{Token: testToken, Hostname: "home.example.com"})
	if got, want := receive(t, addresses, "an address"), "https://home.example.com"; got != want {
		t.Errorf("address = %q, want %q", got, want)
	}
}

func TestWaitsUntilTheAddressIsInDNS(t *testing.T) {
	var tries atomic.Int32
	tunnel, addresses := startTunnelInDNS(t, "works", newOrigin(), func(context.Context, string) bool {
		return tries.Add(1) == 3
	})
	tunnel.Use(Route{Quick: true})
	receive(t, addresses, "an address")
	if got := tries.Load(); got != 3 {
		t.Errorf("gave the address after checking %d times, want 3", got)
	}
}

func TestGivesTheAddressWhenDNSCannotBeChecked(t *testing.T) {
	tunnel, addresses := startTunnelInDNS(t, "works", newOrigin(), func(context.Context, string) bool { return false })
	tunnel.Use(Route{Token: testToken, Hostname: "home.example.com"})
	receive(t, addresses, "an address")
}

func TestStartsAgainAfterACrash(t *testing.T) {
	o := newOrigin()
	tunnel, addresses := startTunnel(t, "works", o)
	tunnel.Use(Route{Quick: true})
	receive(t, o.started, "the first start")
	receive(t, addresses, "an address")
	o.crash <- struct{}{}
	receive(t, o.started, "the second start")
}

func TestStartsAgainWhenItCannotConnect(t *testing.T) {
	o := newOrigin()
	tunnel, addresses := startTunnel(t, "never ready", o)
	tunnel.Use(Route{Quick: true})
	receive(t, o.started, "the first start")
	receive(t, o.exited, "the first exit")
	receive(t, o.started, "the second start")
	if len(addresses) != 0 {
		t.Error("told about an address that doesn't work")
	}
}

func TestSwitchingRoutes(t *testing.T) {
	o := newOrigin()
	tunnel, addresses := startTunnel(t, "works", o)
	quick := Route{Quick: true}
	tunnel.Use(quick)
	receive(t, o.started, "the quick tunnel")
	receive(t, addresses, "its address")

	tunnel.Use(quick)
	tunnel.Use(Route{Token: testToken, Hostname: "home.example.com"})
	receive(t, o.exited, "the quick tunnel to stop")
	receive(t, o.started, "the permanent tunnel")
	receive(t, addresses, "its address")

	tunnel.Use(Route{})
	receive(t, o.exited, "the permanent tunnel to stop")
	if len(o.started) != 0 {
		t.Error("cloudflared started more often than the route changed")
	}
}

func TestDownloadsOnceAndRepairsItsCopy(t *testing.T) {
	d, dir := serveDownload(t), t.TempDir()
	old := filepath.Join(dir, "cloudflared-old")
	if err := os.WriteFile(old, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	path, err := d.install(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(old); !os.IsNotExist(err) {
		t.Errorf("the old version is still there: %v", err)
	}
	if _, err := d.install(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	if got := d.count.Load(); got != 1 {
		t.Errorf("downloaded %d times, want 1", got)
	}

	if err := os.WriteFile(path, []byte("tampered"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := d.install(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	if sum, err := fileSum(path); err != nil || sum != d.sha256 {
		t.Errorf("the damaged copy wasn't replaced: %v", err)
	}
}

func TestRefusesTheWrongDownload(t *testing.T) {
	d, dir := serveDownload(t), t.TempDir()
	d.sha256 = strings.Repeat("0", len(d.sha256))
	if _, err := d.install(context.Background(), dir); !errors.Is(err, errChecksum) {
		t.Errorf("err = %v, want %v", err, errChecksum)
	}
	if left, _ := os.ReadDir(dir); len(left) != 0 {
		t.Errorf("left %v behind", left)
	}
}

// This one goes through Cloudflare. Set MONEYMAP_TEST_QUICK_TUNNEL=1 to run it.
func TestRealQuickTunnel(t *testing.T) {
	if os.Getenv("MONEYMAP_TEST_QUICK_TUNNEL") == "" {
		t.Skip("needs the internet")
	}
	addresses := make(chan string, 1)
	tunnel, err := New(Options{Dir: t.TempDir(), Handler: newOrigin(), OnAddress: func(url string) { addresses <- url }})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tunnel.Close() }()
	tunnel.Use(Route{Quick: true})

	var address string
	select {
	case address = <-addresses:
	case <-time.After(3 * time.Minute):
		t.Fatal("no address after 3 minutes")
	}
	client := http.Client{Timeout: 10 * time.Second}
	res, err := client.Get(address)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	if body, _ := io.ReadAll(res.Body); string(body) != "from home" {
		t.Errorf("%s: %s", res.Status, body)
	}
}
