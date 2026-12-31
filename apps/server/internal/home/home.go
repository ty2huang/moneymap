// Package home serves the household that the cloud assigned to this server.
package home

import (
	"cmp"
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
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	"github.com/ty2huang/moneymap/apps/server/internal/tunnel"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

type Options struct {
	Dir        string
	ServerID   string
	ChannelKey channel.Key
	Version    string
	// WebOrigins are the addresses of the web app that may connect, such as "https://example.com".
	WebOrigins []string
	// Rates is where to download exchange rates, such as rates.BankOfCanada. Empty is nowhere.
	Rates string
	// Prices is where to download share prices and search for shares, such as market.YahooFinance. Empty is nowhere.
	Prices string
	// TimeZone is HouseholdOptions.TimeZone, but can't be nil. New records are in UTC if it gives "".
	TimeZone func(last string) string
	Backups  *backup.Backups
	Recovery *recovery.Recovery
}

type Home struct {
	options Options

	// Not under mu, because apps signing in read it, and changing households waits for them while holding mu.
	assignment  atomic.Pointer[cloudv1.Assignment]
	assignMu    sync.Mutex
	pendingSync *cloudv1.Assignment

	// Whether the saved assignment is the current one. If it isn't, a restart would undo what changed.
	isSaved atomic.Bool

	mu        sync.RWMutex
	household *Household // nil while the server isn't paired
	copying   copying

	moveCode atomic.Pointer[moveCode]

	// The path of the database that an update of this server changed. Until Settle, no app can connect, because a crash before then
	// takes back what they would save. Nil otherwise.
	unsettled atomic.Pointer[string]

	// Has a value once there may be a household to move here.
	mayMove chan struct{}
	// Has a value once other people or identities may be known.
	peopleChanged chan struct{}
}

// Open serves the last assignment again, so that the household can use the server while the cloud is down.
func Open(ctx context.Context, options Options) (*Home, error) {
	h := &Home{options: options, mayMove: make(chan struct{}, 1), peopleChanged: make(chan struct{}, 1)}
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
	h.isSaved.Store(true)
	if household := saved.GetHousehold(); household != nil {
		path, err := h.recordsPath(household.GetId())
		if err != nil {
			return nil, err
		}
		isGuarding, err := store.Guard(ctx, path)
		if err != nil {
			return nil, fmt.Errorf("keeping a copy of the records before updating them: %w", err)
		}
		if isGuarding {
			h.unsettled.Store(&path)
		}
	}
	return h, h.serve(ctx, saved)
}

// IsSettled is false if this version changed the database when it started, until Settle. Until then, going back to the
// version before it also undoes everything else that happens to the database, so don't let the cloud assign anything.
func (h *Home) IsSettled() bool { return h.unsettled.Load() == nil }

// Settle keeps what this version did to the database, and lets the apps in. Call it once nothing can go back anymore.
func (h *Home) Settle(ctx context.Context) error {
	path := h.unsettled.Load()
	if path == nil {
		return nil
	}
	if err := store.EndGuard(ctx, *path); err != nil {
		return err
	}
	h.unsettled.Store(nil)
	return nil
}

func (h *Home) path() string { return filepath.Join(h.options.Dir, "assignment.json") }

// Assign switches to a new assignment. If the household is gone from it, the server stops serving it and keeps its
// records.
func (h *Home) Assign(ctx context.Context, assignment *cloudv1.Assignment) error {
	h.assignMu.Lock()
	defer h.assignMu.Unlock()
	previous := h.assignment.Load()
	if h.isSaved.Load() && proto.Equal(assignment, previous) {
		return nil
	}
	confirming := assignment.GetHousehold() != nil && assignment.GetMoveId() != "" && assignment.GetMovingOut() == nil &&
		previous.GetMoveId() == assignment.GetMoveId() &&
		(previous.GetMovingIn().GetId() == assignment.GetHousehold().GetId() ||
			h.pendingSync == previous && previous.GetHousehold().GetId() == assignment.GetHousehold().GetId())
	h.pendingSync = nil
	h.isSaved.Store(false)
	if err := h.serve(ctx, assignment); err != nil {
		return err
	}
	data, err := protojson.Marshal(assignment)
	if err != nil {
		return err
	}
	if err := fileswap.Write(ctx, h.path(), data); err != nil {
		if !errors.Is(err, fileswap.ErrNotDurable) || !confirming {
			return err
		}
		if err := fileswap.SyncLocal(ctx, h.path()); err != nil {
			slog.Warn("the confirmed move may not survive a power cut", "error", err)
			h.pendingSync = assignment
			return nil
		}
	}
	h.isSaved.Store(true)
	return nil
}

// The cloud may never resend an unchanged assignment. Serialize sync with Assign so a
// retry cannot certify the wrong file or mark a later moving-out assignment as saved.
func (h *Home) retryAssignmentSync(ctx context.Context) error {
	h.assignMu.Lock()
	defer h.assignMu.Unlock()
	if h.pendingSync == nil || h.pendingSync != h.assignment.Load() {
		return nil
	}
	if err := fileswap.SyncLocal(ctx, h.path()); err != nil {
		return err
	}
	h.pendingSync = nil
	h.isSaved.Store(true)
	return nil
}

func (h *Home) serve(ctx context.Context, assignment *cloudv1.Assignment) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	wanted := assignment.GetHousehold()
	if assignment.GetMovingIn() == nil || assignment.GetMoveId() != h.assignment.Load().GetMoveId() {
		h.copying.stop()
	}
	if h.household != nil && h.household.options.Household.ID != wanted.GetId() {
		if err := h.household.Close(); err != nil {
			return err
		}
		slog.Info("stopped serving the household")
		h.household = nil
	}
	if h.household == nil && wanted != nil {
		if err := h.useArrival(ctx, wanted.GetId(), assignment.GetMoveId()); err != nil {
			return fmt.Errorf("using the records from the old computer: %w", err)
		}
		opened, err := h.open(ctx, wanted)
		if err != nil {
			return fmt.Errorf("opening the household's records: %w", err)
		}
		h.household = opened
		slog.Info("serving the household")
	}
	if h.household != nil && assignment.GetMoveId() != "" {
		h.options.Backups.Arrived(ctx, wanted.GetId(), assignment.GetMoveId(), h.household)
	}
	arrivingWith := ""
	if assignment.GetMovingIn() != nil {
		arrivingWith = assignment.GetMoveId()
	}
	h.options.Backups.DropArrivals(ctx, arrivingWith)
	if err := h.removeArrivals(ctx, arrivingWith); err != nil {
		return err
	}
	h.assignment.Store(assignment)
	if h.household != nil {
		if err := h.household.Forget(ctx, assignment.GetMemberChanges()); err != nil {
			return fmt.Errorf("forgetting people who left: %w", err)
		}
		h.household.SetMovingOut(assignment.GetMovingOut().GetMoveId())
		h.household.DropOutdated()
	}
	select {
	case h.mayMove <- struct{}{}:
	default:
	}
	return nil
}

func (h *Home) open(ctx context.Context, assigned *cloudv1.AssignedHousehold) (*Household, error) {
	path, err := h.recordsPath(assigned.GetId())
	if err != nil {
		return nil, err
	}
	household := describe(assigned)
	household.TimeZone = cmp.Or(h.options.TimeZone(""), "UTC")
	return OpenHousehold(ctx, HouseholdOptions{
		Path: path, Household: household,
		SignIn: signIn{h, assigned.GetId()}, Channel: channel.Encrypted(h.options.ChannelKey), Backups: h.options.Backups, Recovery: h.options.Recovery, OnPeople: h.notePeople,
		TimeZone: h.options.TimeZone,
		Rates:    h.options.Rates, Prices: h.options.Prices, Version: h.options.Version, Origins: h.options.WebOrigins,
	})
}

func (h *Home) recordsPath(householdID string) (string, error) {
	if !isUUID(householdID) {
		return "", fmt.Errorf("the household's id %q isn't a UUID", householdID)
	}
	return filepath.Join(h.options.Dir, "household-"+householdID+".db"), nil
}

// Ids become part of file names, so they have to be what they should be.
func isUUID(id string) bool {
	parsed, err := uuid.Parse(id)
	return err == nil && parsed.String() == id
}

func describe(assigned *cloudv1.AssignedHousehold) store.Household {
	return store.Household{ID: assigned.GetId(), Currency: assigned.GetCurrency()}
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

func (s signIn) CheckMove(request *homev1.DownloadDatabaseRequest, binding []byte) error {
	if !s.home.isSaved.Load() {
		return errors.New("apps could change the records again after a restart")
	}
	return cloud.CheckMove(request, binding, s.home.assignment.Load(), s.home.options.ServerID)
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
	if !h.IsSettled() {
		http.Error(w, "still updating", http.StatusServiceUnavailable)
		return
	}
	household.ServeHTTP(w, r)
}

// IsInUse is whether any app has the household's records open, or an owner is on their way back in.
func (h *Home) IsInUse() bool {
	if code, recovered := h.options.Recovery.Status(); code != "" && recovered == "" {
		return true
	}
	household := h.current()
	return household != nil && household.IsInUse()
}

func (h *Home) ChecksDevices() bool {
	household := h.current()
	return household != nil && household.ChecksDevices()
}

// WatchPeople calls report after each change to whose identity the household knows, until ctx ends.
func (h *Home) WatchPeople(ctx context.Context, report func(*cloudv1.PeopleReport)) error {
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-h.peopleChanged:
		}
		household := h.current()
		if household == nil {
			continue
		}
		known := household.KnownPeople()
		if known == nil {
			continue
		}
		people := &cloudv1.PeopleReport{HouseholdId: household.options.Household.ID}
		for userID, person := range known {
			people.People = append(people.People, &cloudv1.KnownPerson{
				UserId: userID, IdentityId: person.IdentityID, KnownSince: timestamppb.New(person.Since),
			})
		}
		report(people)
	}
}

func (h *Home) notePeople() {
	select {
	case h.peopleChanged <- struct{}{}:
	default:
	}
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
	if !h.IsSettled() {
		return errors.New("an update is finishing, so try again in a minute")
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
