package tunnel

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"time"
)

const (
	// cloudflared waits this long for open requests before it exits. Every connected app has one, its WebSocket.
	gracePeriod = 2 * time.Second
	killAfter   = 5 * time.Second
)

var (
	errUnreachable = errors.New("cloudflared couldn't connect to Cloudflare")

	// cloudflared picks its own free port for metrics, and only says which in its log.
	metricsStarted = regexp.MustCompile(`^Starting metrics server on ([0-9.]+:\d+)/metrics$`)
)

// run runs cloudflared until it exits, ctx is done, or it has had no connection for too long.
func (t *Tunnel) run(ctx context.Context, program string, r Route, onConnected func(address string)) error {
	// Naming a file stops cloudflared from reading another tunnel's settings from the usual places. It can't be empty.
	config := filepath.Join(t.dir, "config.yml")
	if err := os.WriteFile(config, []byte("no-autoupdate: true\n"), 0o600); err != nil {
		return err
	}
	args := []string{
		"tunnel", "--config", config, "--output", "json", "--metrics", "127.0.0.1:0",
		"--grace-period", gracePeriod.String(), "--url", t.origin,
	}
	if r.Token != "" {
		args = append(args, "run")
	}
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	cmd := exec.CommandContext(ctx, program, args...)
	cmd.WaitDelay = killAfter
	if r.Token != "" {
		// Other accounts on the computer can see a program's arguments, but not its environment.
		cmd.Env = append(os.Environ(), "TUNNEL_TOKEN="+r.Token)
	}
	log, err := cmd.StderrPipe()
	if err != nil {
		return err
	}
	release, err := startTied(cmd)
	if err != nil {
		return err
	}
	defer release()

	metrics := make(chan string, 1)
	watched := make(chan struct{})
	go func() {
		defer close(watched)
		t.watch(ctx, metrics, r, onConnected, cancel)
	}()
	readLog(log, metrics)
	err = cmd.Wait()
	if cause := context.Cause(ctx); cause != nil {
		err = cause
	}
	cancel(nil)
	<-watched
	if err == nil {
		err = errors.New("cloudflared exited")
	}
	return err
}

// readLog passes on cloudflared's warnings until it exits, and sends the address of its metrics when it says it.
func readLog(log io.Reader, metrics chan<- string) {
	lines := bufio.NewReader(log)
	for {
		line, err := lines.ReadBytes('\n')
		if len(line) > 0 {
			var entry struct{ Level, Message, Error string }
			if json.Unmarshal(line, &entry) != nil {
				entry.Level, entry.Message = "error", string(bytes.TrimSpace(line))
			}
			if found := metricsStarted.FindStringSubmatch(entry.Message); found != nil {
				select {
				case metrics <- found[1]:
				default:
				}
			}
			level := slog.LevelDebug
			if entry.Level != "info" && entry.Level != "debug" {
				level = slog.LevelWarn
			}
			details := []any{}
			if entry.Error != "" {
				details = append(details, "error", entry.Error)
			}
			slog.Log(context.Background(), level, "cloudflared: "+entry.Message, details...)
		}
		if err != nil {
			return
		}
	}
}

func (t *Tunnel) watch(ctx context.Context, metrics <-chan string, r Route, onConnected func(string), stop context.CancelCauseFunc) {
	client := http.Client{Timeout: 5 * time.Second}
	tick := time.NewTicker(t.timing.poll)
	defer tick.Stop()
	lastConnected := time.Now()
	server, told := "", false
	hostname, connectedAt := "", time.Time{}
	for {
		select {
		case <-ctx.Done():
			return
		case server = <-metrics:
		case <-tick.C:
		}
		if server != "" && get(ctx, &client, "http://"+server+"/ready", nil) == nil {
			lastConnected = time.Now()
			if hostname == "" {
				found, err := publicHostname(ctx, &client, server, r)
				if ctx.Err() != nil {
					return
				} else if err != nil {
					slog.Warn("couldn't find out the tunnel's address", "error", err)
				}
				hostname, connectedAt = found, lastConnected
			}
			if hostname != "" && !told {
				known := t.published(ctx, hostname)
				if ctx.Err() != nil {
					return
				}
				late := time.Since(connectedAt) > t.timing.unpublished
				if known || late {
					if !known {
						slog.Warn("couldn't check that the tunnel's address works yet")
					}
					told = true
					onConnected("https://" + hostname)
				}
			}
		} else if time.Since(lastConnected) > t.timing.unreachable {
			stop(errUnreachable)
			return
		}
	}
}

func publicHostname(ctx context.Context, client *http.Client, metrics string, r Route) (string, error) {
	if r.Token != "" {
		return r.Hostname, nil
	}
	var quick struct{ Hostname string }
	if err := get(ctx, client, "http://"+metrics+"/quicktunnel", &quick); err != nil {
		return "", err
	}
	if quick.Hostname == "" {
		return "", errors.New("cloudflared has no address for the quick tunnel")
	}
	return quick.Hostname, nil
}

func get(ctx context.Context, client *http.Client, url string, into any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("%s: %s", url, res.Status)
	}
	if into == nil {
		return nil
	}
	return json.NewDecoder(res.Body).Decode(into)
}
