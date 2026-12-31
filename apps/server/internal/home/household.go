package home

import (
	"cmp"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"sync"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/market"
	"github.com/ty2huang/moneymap/apps/server/internal/rates"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	"github.com/ty2huang/moneymap/apps/server/internal/timezone"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
)

type HouseholdOptions struct {
	Path      string
	Household store.Household
	SignIn    live.SignIn
	Channel   channel.Opener
	Backups   *backup.Backups
	// Rates is where to download exchange rates, such as rates.BankOfCanada. Empty is nowhere.
	Rates string
	// Prices is where to download share prices and search for shares, such as market.YahooFinance. Empty is nowhere.
	Prices  string
	Version string
	// Recovery is nil in local mode, where nobody can lose their devices.
	Recovery *recovery.Recovery
	// TimeZone gives the zone that the household's dates are in, as timezone.Load takes it, or "" to keep the last one,
	// which it gets. It's asked again every minute. Nil always keeps the last one.
	TimeZone func(last string) string
	// OnPeople is called after a change to what KnownPeople gives, and has to return right away.
	OnPeople func()
	// Origins are the web apps that may connect, besides one that this server serves itself.
	Origins []string
}

// Household is an open database and the apps connected to it.
type Household struct {
	options HouseholdOptions
	yahoo   *market.Yahoo

	mu      sync.RWMutex
	records *store.Store // nil once closed, or if opening it again failed
	hub     *live.Hub    // also nil while the records are being replaced, so that apps can't change them
	// While the records move to another computer, no app may change them.
	movingOut string // the move's id, or ""

	// clock is what the connected apps go by, worked out at clockAt.
	clock   []timezone.Span
	clockAt time.Time

	// stopChecks ends keepUp.
	stopChecks context.CancelFunc

	// stopDownloads waits for the downloads of exchange rates and share prices to end. It's set whenever hub is.
	stopDownloads func()
}

const checkEvery = time.Minute

var (
	errClosed    = errors.New("the household's records aren't open")
	errMovingOut = &backup.Error{Problem: backup.MovingOut, Err: errors.New("the household is moving to another computer")}
)

func OpenHousehold(ctx context.Context, options HouseholdOptions) (*Household, error) {
	checking, stop := context.WithCancel(context.Background())
	h := &Household{options: options, yahoo: market.NewYahoo(options.Prices), stopChecks: stop}
	if err := h.open(ctx, ""); err != nil {
		stop()
		return h, err
	}
	go h.keepUp(checking, options.TimeZone != nil)
	return h, nil
}

func (h *Household) keepUp(ctx context.Context, hasTimeZone bool) {
	every := time.NewTicker(checkEvery)
	defer every.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-every.C:
			h.saveMovesApproved(ctx)
			if !hasTimeZone {
				continue
			}
			if err := h.followTimeZone(ctx); err != nil && ctx.Err() == nil {
				slog.Warn("changing the household's time zone", "error", err)
			}
		}
	}
}

// saveMovesApproved is for when the disk was full as an app connected. After a restart, moves would otherwise need no
// approval until the next app connects.
func (h *Household) saveMovesApproved(ctx context.Context) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.records != nil {
		saveMovesApproved(ctx, h.records)
	}
}

func saveMovesApproved(ctx context.Context, records *store.Store) {
	if !records.MovesNeedApproval() {
		return
	}
	if err := records.HaveMovesApproved(ctx); err != nil {
		slog.Error("remembering that moves need approval", "error", err)
	}
}

// followTimeZone disconnects the apps if the time zone changed, or the computer learned new rules for it. They get the new
// clock when they connect again.
func (h *Household) followTimeZone(ctx context.Context) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	// While a backup is being restored there's no hub, and Replace checks the zone itself. After a move, the other
	// computer's zone counts.
	if h.hub == nil || h.movingOut != "" {
		return nil
	}
	zone, err := h.newTimeZone(ctx, "")
	if err != nil {
		return err
	}
	if zone == "" {
		// Ends as many years ahead as the apps' own, so that only the rules can make a difference.
		clock, err := h.clockFrom(ctx, h.clockAt)
		if err != nil || slices.EqualFunc(clock, h.clock, timezone.Span.Equal) {
			return err
		}
	}
	h.disconnectApps()
	defer h.letAppsIn()
	if zone != "" {
		if err := h.records.SetTimeZone(ctx, zone); err != nil {
			return err
		}
	}
	return h.noteClock(ctx)
}

func (h *Household) clockFrom(ctx context.Context, now time.Time) ([]timezone.Span, error) {
	name, err := h.records.TimeZone(ctx)
	if err != nil {
		return nil, err
	}
	zone, err := timezone.Load(name)
	if err != nil {
		return nil, err
	}
	return timezone.Spans(zone, now), nil
}

func (h *Household) noteClock(ctx context.Context) error {
	now := time.Now()
	clock, err := h.clockFrom(ctx, now)
	if err != nil {
		return err
	}
	h.clock, h.clockAt = clock, now
	return nil
}

// newTimeZone is "" if the records are in the right one. last is the one that this household was in, or "" for the
// records' own.
func (h *Household) newTimeZone(ctx context.Context, last string) (string, error) {
	own, err := h.records.TimeZone(ctx)
	if err != nil {
		return "", err
	}
	last = cmp.Or(last, own)
	zone := last
	if h.options.TimeZone != nil {
		zone = cmp.Or(h.options.TimeZone(last), last)
	}
	if zone == own {
		return "", nil
	}
	return zone, nil
}

// open puts the records in newTimeZone's zone.
func (h *Household) open(ctx context.Context, last string) error {
	records, err := store.Open(ctx, h.options.Path, h.options.Household)
	if err != nil {
		return err
	}
	if h.options.OnPeople != nil {
		records.OnPeople = h.options.OnPeople
		records.OnPeople()
	}
	h.records = records
	if zone, err := h.newTimeZone(ctx, last); err != nil {
		return errors.Join(err, h.close())
	} else if zone != "" {
		if err := records.SetTimeZone(ctx, zone); err != nil {
			return errors.Join(err, h.close())
		}
	}
	if err := h.noteClock(ctx); err != nil {
		return errors.Join(err, h.close())
	}
	h.letAppsIn()
	return nil
}

func (h *Household) letAppsIn() {
	prices := market.NewKeeper(h.yahoo, h.records)
	h.hub = live.NewHub(h.records, h.options.SignIn, h.options.Channel, h.options.Backups, prices, h.options.Recovery, h.options.Version, h.options.Origins...)
	if h.movingOut != "" {
		h.hub.MoveOut(h.movingOut, h.options.Path+".leaving")
		h.stopDownloads = func() {}
		return
	}
	h.stopDownloads = startDownloads(h.options, h.records, prices, h.hub.ReportsChanged)
}

func startDownloads(options HouseholdOptions, records *store.Store, prices *market.Keeper, changed func()) (stop func()) {
	ctx, cancel := context.WithCancel(context.Background())
	var running sync.WaitGroup
	if options.Rates != "" {
		running.Go(func() { rates.Keep(ctx, options.Rates, records, changed) })
	}
	if options.Prices != "" {
		running.Go(func() { prices.Run(ctx, changed) })
	}
	return func() {
		cancel()
		running.Wait()
	}
}

func (h *Household) disconnectApps() {
	if h.hub != nil {
		h.stopDownloads()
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
	saveMovesApproved(context.Background(), h.records)
	err := h.records.Close()
	h.records = nil
	return err
}

func (h *Household) Close() error {
	h.stopChecks()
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

// Forget has the household forget people who were removed from it.
func (h *Household) Forget(ctx context.Context, changes []*cloudv1.MemberChange) error {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.records == nil {
		// The cloud says it again after a restart, which is what it takes to open them.
		return nil
	}
	for _, change := range changes {
		if !change.GetRemoved() {
			continue
		}
		if err := h.records.Forget(ctx, change.GetUserId(), change.GetChangedAt().AsTime()); err != nil {
			return err
		}
	}
	return nil
}

// KnownPeople is store.Store.KnownPeople. It's also nil if the records aren't open.
func (h *Household) KnownPeople() map[string]store.KnownPerson {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.records == nil {
		return nil
	}
	return h.records.KnownPeople()
}

func (h *Household) ChecksDevices() bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.records != nil && h.records.ChecksDevices()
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
	if err == nil {
		err = h.records.KeepPeople(ctx, path)
	}
	if err != nil {
		h.letAppsIn()
		return err
	}
	// Stopping halfway would leave nothing open.
	ctx = context.WithoutCancel(ctx)
	// The restored records can be from a computer in another time zone.
	last, err := h.records.TimeZone(ctx)
	if err != nil {
		h.letAppsIn()
		return err
	}
	if err := h.close(); err != nil {
		return errors.Join(err, h.open(ctx, last))
	}
	// A second name for the old database, so that a power cut never leaves the server without one.
	old := h.options.Path + ".replaced"
	if err := fileswap.Remove(ctx, old); err != nil {
		return errors.Join(err, h.open(ctx, last))
	}
	if err := os.Link(h.options.Path, old); err != nil {
		return errors.Join(err, h.open(ctx, last))
	}
	if err := fileswap.Rename(ctx, path, h.options.Path); err != nil {
		return errors.Join(err, h.open(ctx, last))
	}
	if err := h.open(ctx, last); err != nil {
		if undo := fileswap.Rename(ctx, old, h.options.Path); undo != nil {
			return errors.Join(err, undo)
		}
		return errors.Join(err, h.open(ctx, last))
	}
	// The next Replace tries again, and the new records are already in use.
	if err := fileswap.Remove(ctx, old); err != nil {
		slog.Warn("deleting the replaced records", "error", err)
	}
	return nil
}
