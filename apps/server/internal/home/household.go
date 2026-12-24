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
	"github.com/ty2huang/moneymap/apps/server/internal/rates"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

type HouseholdOptions struct {
	Path      string
	Household store.Household
	SignIn    live.SignIn
	Channel   channel.Opener
	Backups   *backup.Backups
	// Rates is where to download exchange rates, such as rates.BankOfCanada. Empty is nowhere.
	Rates   string
	Version string
	// Origins are the web apps that may connect, besides one that this server serves itself.
	Origins []string
}

// Household is an open database and the apps connected to it.
type Household struct {
	options HouseholdOptions

	mu      sync.RWMutex
	records *store.Store // nil once closed, or if opening it again failed
	hub     *live.Hub    // also nil while the records are being replaced, so that apps can't change them
	// While the records move to another computer, no app may change them.
	movingOut string // the move's id, or ""

	// stopRates waits for the download of exchange rates to end. It's set whenever hub is.
	stopRates func()
}

var (
	errClosed    = errors.New("the household's records aren't open")
	errMovingOut = &backup.Error{Problem: backup.MovingOut, Err: errors.New("the household is moving to another computer")}
)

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
	h.letAppsIn()
	return nil
}

func (h *Household) letAppsIn() {
	h.hub = live.NewHub(h.records, h.options.SignIn, h.options.Channel, h.options.Backups, h.options.Version, h.options.Origins...)
	if h.movingOut != "" {
		h.hub.MoveOut(h.options.Path + ".leaving")
		h.stopRates = func() {}
		return
	}
	h.stopRates = keepRates(h.options.Rates, h.records, h.hub)
}

func keepRates(source string, records *store.Store, hub *live.Hub) (stop func()) {
	if source == "" {
		return func() {}
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		rates.Keep(ctx, source, records, hub.RatesChanged)
	}()
	return func() {
		cancel()
		<-done
	}
}

func (h *Household) disconnectApps() {
	if h.hub != nil {
		h.stopRates()
		h.hub.Close()
		h.hub = nil
	}
}

// SetMovingOut disconnects the apps. Until it's called again with "", only another server can connect, to copy the
// records. Another move's id also disconnects a server that was copying them.
func (h *Household) SetMovingOut(moveID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.movingOut == moveID {
		return
	}
	h.movingOut = moveID
	// While a backup is being restored there's no hub, and Replace opens one.
	if h.hub != nil {
		h.disconnectApps()
		h.letAppsIn()
	}
}

func (h *Household) close() error {
	h.disconnectApps()
	if h.records == nil {
		return nil
	}
	err := h.records.Close()
	h.records = nil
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

// DropOutdated disconnects apps whose access no longer counts.
func (h *Household) DropOutdated() {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.hub != nil {
		h.hub.DropOutdated()
	}
}

func (h *Household) IsInUse() bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.hub != nil && h.hub.IsInUse()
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
// put back. keep can use the household. Only one Replace can run at a time.
func (h *Household) Replace(ctx context.Context, path string, keep func() error) error {
	h.mu.Lock()
	if h.movingOut != "" {
		h.mu.Unlock()
		return errMovingOut
	}
	h.disconnectApps()
	h.mu.Unlock()
	err := keep()

	h.mu.Lock()
	defer h.mu.Unlock()
	if h.records == nil {
		return errors.Join(errClosed, err)
	}
	if err == nil && h.movingOut != "" {
		err = errMovingOut
	}
	if err != nil {
		h.letAppsIn()
		return err
	}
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
