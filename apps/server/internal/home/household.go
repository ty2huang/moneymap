package home

import (
	"context"
	"errors"
	"net/http"
	"os"
	"sync"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

type HouseholdOptions struct {
	Path      string
	Household store.Household
	SignIn    live.SignIn
	Channel   channel.Opener
	Backups   *backup.Backups
	Version   string
	// Origins are the web apps that may connect, besides one that this server serves itself.
	Origins []string
}

// Household is an open database and the apps connected to it.
type Household struct {
	options HouseholdOptions

	mu      sync.RWMutex
	records *store.Store // nil once closed, or if opening it again failed
	hub     *live.Hub
}

var errClosed = errors.New("the household's records aren't open")

func OpenHousehold(ctx context.Context, options HouseholdOptions) (*Household, error) {
	h := &Household{options: options}
	return h, h.open(ctx)
}

func (h *Household) open(ctx context.Context) error {
	records, err := store.Open(ctx, h.options.Path, h.options.Household)
	if err != nil {
		return err
	}
	h.records = records
	h.hub = live.NewHub(records, h.options.SignIn, h.options.Channel, h.options.Backups, h.options.Version, h.options.Origins...)
	return nil
}

func (h *Household) close() error {
	if h.records == nil {
		return nil
	}
	h.hub.Close()
	err := h.records.Close()
	h.records, h.hub = nil, nil
	return err
}

func (h *Household) Close() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.close()
}

func (h *Household) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h.mu.RLock()
	hub := h.hub
	h.mu.RUnlock()
	if hub == nil {
		http.Error(w, "not open", http.StatusServiceUnavailable)
		return
	}
	hub.ServeHTTP(w, r)
}

// Household always returns true. It's there for backup.Records.
func (h *Household) Household() (store.Household, bool) { return h.options.Household, true }

func (h *Household) Describe(ctx context.Context) (store.Description, error) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.records == nil {
		return store.Description{}, errClosed
	}
	return h.records.Describe(ctx)
}

func (h *Household) Snapshot(ctx context.Context, path string) error {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.records == nil {
		return errClosed
	}
	return h.records.Snapshot(ctx, path)
}

// Replace disconnects the apps, which then load everything from the new database. If it can't be opened, the old one is
// put back.
func (h *Household) Replace(ctx context.Context, path string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	// Stopping halfway would leave nothing open.
	ctx = context.WithoutCancel(ctx)
	if err := h.close(); err != nil {
		return errors.Join(err, h.open(ctx))
	}
	// A second name for the old database, so that a power cut never leaves the server without one.
	old := h.options.Path + ".replaced"
	if err := fileswap.Remove(ctx, old); err != nil {
		return errors.Join(err, h.open(ctx))
	}
	if err := os.Link(h.options.Path, old); err != nil {
		return errors.Join(err, h.open(ctx))
	}
	if err := fileswap.Rename(ctx, path, h.options.Path); err != nil {
		return errors.Join(err, h.open(ctx))
	}
	if err := h.open(ctx); err != nil {
		if undo := fileswap.Rename(ctx, old, h.options.Path); undo != nil {
			return errors.Join(err, undo)
		}
		return errors.Join(err, h.open(ctx))
	}
	return fileswap.Remove(ctx, old)
}
