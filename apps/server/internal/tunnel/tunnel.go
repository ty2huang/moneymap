// Package tunnel makes the home server reachable from other networks, by running Cloudflare's cloudflared.
package tunnel

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"path/filepath"
	"sync"
	"time"
)

// Route says which tunnel to run. The zero Route runs none.
type Route struct {
	// Token belongs to a permanent tunnel, which must have been created with config_src "local": Cloudflare's own
	// settings for a tunnel replace the ones given here. Anyone with the token can run the tunnel, so never log it.
	Token string
	// Hostname is where Cloudflare sends people to the permanent tunnel, such as "home.example.com".
	Hostname string
	// Quick runs a tunnel that needs no Cloudflare account, and gets a new address each time it starts. It's for
	// testing: Cloudflare doesn't promise to keep it up. Token wins if both are set.
	Quick bool
}

type Options struct {
	// Dir is the server's data folder. cloudflared is kept in a folder inside it.
	Dir string
	// Handler answers everything that comes through the tunnel. It's open to the whole internet, and nothing else the
	// server listens for is.
	Handler http.Handler
	// OnAddress is called with the tunnel's address, such as "https://home.example.com", when it first works and each
	// time the address changes. It's called from another goroutine, and the tunnel isn't watched until it returns. It
	// can be nil.
	OnAddress func(url string)
}

type Tunnel struct {
	dir       string
	onAddress func(string)
	release   release
	timing    timing
	// published reports whether a hostname can be looked up yet.
	published func(ctx context.Context, hostname string) bool
	server    *http.Server
	origin    string

	mu      sync.Mutex
	route   Route
	closed  bool
	stop    context.CancelFunc
	stopped chan struct{}
}

type timing struct {
	poll                 time.Duration
	unreachable          time.Duration
	unpublished          time.Duration
	firstRetry, maxRetry time.Duration
	checksumRetry        time.Duration
}

var defaultTiming = timing{
	poll: time.Second,
	// Long enough for a router to restart, because a new quick tunnel means a new address.
	unreachable: 5 * time.Minute,
	// A quick tunnel's name took 11 seconds. Some networks block the check, so the address is given anyway after this.
	unpublished: 30 * time.Second,
	firstRetry:  time.Second,
	maxRetry:    time.Minute,
	// Trying again means downloading over 50 MB.
	checksumRetry: time.Hour,
}

func New(o Options) (*Tunnel, error) {
	r, err := releaseForThisComputer()
	if err != nil {
		return nil, err
	}
	return newTunnel(o, r, defaultTiming, inDNS)
}

func newTunnel(o Options, r release, t timing, published func(context.Context, string) bool) (*Tunnel, error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	if o.OnAddress == nil {
		o.OnAddress = func(string) {}
	}
	stopped := make(chan struct{})
	close(stopped)
	tunnel := &Tunnel{
		dir:       filepath.Join(o.Dir, "cloudflared"),
		onAddress: o.OnAddress,
		release:   r,
		timing:    t,
		published: published,
		server:    &http.Server{Handler: o.Handler, ReadHeaderTimeout: 10 * time.Second},
		origin:    "http://" + listener.Addr().String(),
		stop:      func() {},
		stopped:   stopped,
	}
	go func() {
		if err := tunnel.server.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
			slog.Error("stopped answering the tunnel", "error", err)
		}
	}()
	return tunnel, nil
}

// Use switches to a route in the background. It does nothing if the route is already in use.
func (t *Tunnel) Use(r Route) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed || r == t.route {
		return
	}
	t.stop()
	previous := t.stopped
	ctx, cancel := context.WithCancel(context.Background())
	t.route, t.stop, t.stopped = r, cancel, make(chan struct{})
	go func(stopped chan struct{}) {
		defer close(stopped)
		<-previous
		if r.Token != "" || r.Quick {
			t.keepRunning(ctx, r)
		}
	}(t.stopped)
}

// Close stops the tunnel and waits for cloudflared to exit.
func (t *Tunnel) Close() error {
	t.mu.Lock()
	t.closed = true
	t.stop()
	stopped := t.stopped
	t.mu.Unlock()
	<-stopped
	return t.server.Close()
}

func (t *Tunnel) keepRunning(ctx context.Context, r Route) {
	announced := ""
	retry := t.timing.firstRetry
	for {
		connected := false
		program, err := t.release.install(ctx, t.dir)
		if err == nil {
			err = t.run(ctx, program, r, func(address string) {
				connected = true
				if address != announced {
					announced = address
					slog.Info("reachable from anywhere", "address", address)
					t.onAddress(address)
				}
			})
		}
		if ctx.Err() != nil {
			return
		}
		if connected {
			retry = t.timing.firstRetry
		}
		wait := retry
		if errors.Is(err, errChecksum) {
			wait = t.timing.checksumRetry
		}
		slog.Warn("the tunnel stopped", "error", err, "retryIn", wait)
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		retry = min(2*retry, t.timing.maxRetry)
	}
}
