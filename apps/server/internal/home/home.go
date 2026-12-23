// Package home serves the household that the cloud assigned to this server.
package home

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"

	"github.com/google/uuid"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	"github.com/ty2huang/moneymap/apps/server/internal/tunnel"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
)

type Options struct {
	Dir        string
	ServerID   string
	ChannelKey channel.Key
	Version    string
	// WebOrigin is the address of the web app that may connect, such as "https://example.com".
	WebOrigin string
	// Rates is where to download exchange rates, such as rates.BankOfCanada. Empty is nowhere.
	Rates   string
	Backups *backup.Backups
}

type Home struct {
	options Options

	// Not under mu, because apps signing in read it, and changing households waits for them while holding mu.
	assignment atomic.Pointer[cloudv1.Assignment]

	mu        sync.RWMutex
	household *Household // nil while the server isn't paired
}

// Open serves the last assignment again, so that the household can use the server while the cloud is down.
func Open(ctx context.Context, options Options) (*Home, error) {
	h := &Home{options: options}
	h.assignment.Store(&cloudv1.Assignment{})
	data, err := os.ReadFile(h.path())
	if errors.Is(err, fs.ErrNotExist) {
		return h, nil
	}
	if err != nil {
		return nil, err
	}
	saved := &cloudv1.Assignment{}
	if err := (protojson.UnmarshalOptions{DiscardUnknown: true}).Unmarshal(data, saved); err != nil {
		// The cloud sends it again.
		slog.Warn("ignoring the saved assignment", "error", err)
		return h, nil
	}
	return h, h.serve(ctx, saved)
}

func (h *Home) path() string { return filepath.Join(h.options.Dir, "assignment.json") }

// Assign switches to a new assignment. If the household is gone from it, the server stops serving it and keeps its
// records.
func (h *Home) Assign(ctx context.Context, assignment *cloudv1.Assignment) error {
	if proto.Equal(assignment, h.assignment.Load()) {
		return nil
	}
	if err := h.serve(ctx, assignment); err != nil {
		return err
	}
	data, err := protojson.Marshal(assignment)
	if err != nil {
		return err
	}
	return fileswap.Write(ctx, h.path(), data)
}

func (h *Home) serve(ctx context.Context, assignment *cloudv1.Assignment) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	wanted := assignment.GetHousehold()
	if h.household != nil && h.household.options.Household.ID != wanted.GetId() {
		if err := h.household.Close(); err != nil {
			return err
		}
		slog.Info("stopped serving the household")
		h.household = nil
	}
	if h.household == nil && wanted != nil {
		opened, err := h.open(ctx, wanted)
		if err != nil {
			return fmt.Errorf("opening the household's records: %w", err)
		}
		h.household = opened
		slog.Info("serving the household")
	}
	h.assignment.Store(assignment)
	if h.household != nil {
		h.household.DropOutdated()
	}
	return nil
}

func (h *Home) open(ctx context.Context, assigned *cloudv1.AssignedHousehold) (*Household, error) {
	id, err := uuid.Parse(assigned.GetId())
	if err != nil || id.String() != assigned.GetId() {
		// It becomes part of a file name.
		return nil, fmt.Errorf("the household's id %q isn't a UUID", assigned.GetId())
	}
	return OpenHousehold(ctx, HouseholdOptions{
		Path: filepath.Join(h.options.Dir, "household-"+id.String()+".db"),
		Household: store.Household{
			ID: id.String(), Currency: assigned.GetCurrency(), TimeZone: assigned.GetTimeZone(),
		},
		SignIn: signIn{h, id.String()}, Channel: channel.Encrypted(h.options.ChannelKey), Backups: h.options.Backups,
		Rates: h.options.Rates, Version: h.options.Version, Origins: []string{h.options.WebOrigin},
	})
}

type signIn struct {
	home      *Home
	household string
}

func (s signIn) Check(token string) (live.Access, error) {
	access, err := cloud.CheckAccess(token, s.home.assignment.Load().GetTokenKeys(), s.home.options.ServerID, s.household)
	if cloud.IsClockProblem(err) {
		slog.Warn("refused an access token because of its time; check that this computer's clock is right", "error", err)
	}
	if err == nil && !s.StillAllows(access) {
		return live.Access{}, errors.New("access token from before the member's role changed")
	}
	return access, err
}

func (s signIn) StillAllows(access live.Access) bool {
	for _, change := range s.home.assignment.Load().GetMemberChanges() {
		if change.GetUserId() == access.Member.UserID && !access.RoleAt.After(change.GetChangedAt().AsTime()) {
			return false
		}
	}
	return true
}

func (h *Home) current() *Household {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.household
}

// ServeHTTP is what the internet reaches, so it answers nothing but the apps' live connection.
func (h *Home) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	household := h.current()
	if household == nil || r.Method != http.MethodGet || r.URL.Path != "/ws" {
		http.NotFound(w, r)
		return
	}
	household.ServeHTTP(w, r)
}

func (h *Home) IsPaired() bool { return h.current() != nil }

func (h *Home) Household() (store.Household, bool) {
	household := h.current()
	if household == nil {
		return store.Household{}, false
	}
	return household.Household()
}

func (h *Home) Describe(ctx context.Context) (store.Description, error) {
	household := h.current()
	if household == nil {
		return store.Description{}, errClosed
	}
	return household.Describe(ctx)
}

func (h *Home) Snapshot(ctx context.Context, path string) error {
	household := h.current()
	if household == nil {
		return errClosed
	}
	return household.Snapshot(ctx, path)
}

func (h *Home) Replace(ctx context.Context, path string, keep func() error) error {
	household := h.current()
	if household == nil {
		return errClosed
	}
	return household.Replace(ctx, path, keep)
}

// Route is the tunnel to run now.
func (h *Home) Route() tunnel.Route {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.household == nil {
		return tunnel.Route{}
	}
	if assigned := h.assignment.Load().GetTunnel(); assigned != nil {
		return tunnel.Route{Token: assigned.GetToken(), Hostname: assigned.GetHostname()}
	}
	return tunnel.Route{Quick: true}
}

func (h *Home) Close() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.household == nil {
		return nil
	}
	err := h.household.Close()
	h.household = nil
	return err
}
