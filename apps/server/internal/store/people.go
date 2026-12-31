package store

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"slices"
	"sync"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/identity"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
	identityv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/identity/v1"
)

// People can ask to join for a few days, which the cloud sees to. This leaves an owner time to answer.
const invitesLast = 30 * 24 * time.Hour

var (
	ErrUnknownDevice = errors.New("a device that isn't known to be the person's")
	ErrNoInvite      = errors.New("no such invite, or it was used or is too old")
	ErrNotInvited    = errors.New("they didn't have the invite's link")
)

// person is a row of the table people. Both times are by the cloud's clock, so that they compare with each other, and with
// what another computer that had the household knows.
type person struct {
	identity   *identity.Identity
	knownSince int64
	removedAt  int64
}

// letIn needs an identity that isn't from before the one they have. at is by the cloud's clock.
func (p *person) letIn(shown *identity.Identity, at time.Time) {
	// The cloud goes by the later one of two.
	p.identity, p.knownSince = shown, max(at.UnixMilli(), p.knownSince+1)
}

type people struct {
	mu   sync.RWMutex
	byID map[string]person
	// Whether the records only go to another computer if an owner approves it.
	approveMoves, isApprovalSaved bool
}

// areChecked needs mu. It stays true once the household has known anyone. Otherwise the cloud could have it start over, by
// saying that everyone was removed.
func (p *people) areChecked() bool {
	for _, one := range p.byID {
		if one.knownSince > 0 {
			return true
		}
	}
	return false
}

// has needs mu.
func (p *people) has(userID string, device []byte) bool {
	one := p.byID[userID]
	return one.identity != nil && one.identity.Has(device)
}

func (s *Store) loadPeople(ctx context.Context) error {
	rows, err := db.New(s.sql).ListPeople(ctx)
	if err != nil {
		return err
	}
	byID := map[string]person{}
	for _, row := range rows {
		one := person{knownSince: row.KnownSinceMs, removedAt: row.RemovedAtMs}
		if row.Identity != nil {
			message := &identityv1.Identity{}
			if err := proto.Unmarshal(row.Identity, message); err != nil {
				return fmt.Errorf("reading a person's identity: %w", err)
			}
			if one.identity, err = identity.Read(message); err != nil {
				return fmt.Errorf("reading a person's identity: %w", err)
			}
		}
		byID[row.UserID] = one
	}
	household, err := db.New(s.sql).GetHousehold(ctx)
	if err != nil && !errors.Is(err, sql.ErrNoRows) { // a new database has none yet
		return err
	}
	s.people.byID = byID
	s.people.isApprovalSaved = household.MovesNeedApproval != 0
	s.people.approveMoves = s.people.isApprovalSaved
	return nil
}

// put needs people.mu.
func (s *Store) put(ctx context.Context, q *db.Queries, userID string, one person) error {
	row := db.PutPersonParams{UserID: userID, KnownSinceMs: one.knownSince, RemovedAtMs: one.removedAt}
	if one.identity != nil {
		var err error
		if row.Identity, err = proto.Marshal(one.identity.Message()); err != nil {
			return err
		}
	}
	return q.PutPerson(ctx, row)
}

// save needs people.mu.
func (s *Store) save(ctx context.Context, userID string, one person) error {
	// Cancelling could report an error although it's saved, and then memory and the database would differ.
	if err := s.put(context.WithoutCancel(ctx), db.New(s.sql), userID, one); err != nil {
		return err
	}
	s.people.byID[userID] = one
	s.OnPeople()
	return nil
}

// ChecksDevices is whether the household only lets in devices that it knows.
func (s *Store) ChecksDevices() bool {
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	return s.people.areChecked()
}

// MovesNeedApproval is whether the records may only go to another computer if an owner approves it on a device.
func (s *Store) MovesNeedApproval() bool {
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	return s.people.approveMoves
}

// HaveMovesApproved is for once the household uses an app that can approve them. It can't be undone. If it fails, it still
// holds until the records are closed, so call it again.
func (s *Store) HaveMovesApproved(ctx context.Context) error {
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	if s.people.isApprovalSaved {
		return nil
	}
	s.people.approveMoves = true
	if err := db.New(s.sql).HaveMovesApproved(context.WithoutCancel(ctx)); err != nil {
		return err
	}
	s.people.isApprovalSaved = true
	return nil
}

// NeedsMoveApproval is MovesNeedApproval for records that aren't open. It's false if there are none.
func NeedsMoveApproval(ctx context.Context, path string) (needsIt bool, err error) {
	if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	conn, err := connect(path)
	if err != nil {
		return false, err
	}
	defer func() { err = errors.Join(err, conn.Close()) }()
	// A version from before this was kept can have written them.
	var isKept bool
	const column = "SELECT count(*) FROM pragma_table_info('household') WHERE name = 'moves_need_approval'"
	if err := conn.QueryRowContext(ctx, column).Scan(&isKept); err != nil || !isKept {
		return false, err
	}
	err = conn.QueryRowContext(ctx, "SELECT moves_need_approval FROM household").Scan(&needsIt)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return needsIt, err
}

type KnownPerson struct {
	IdentityID []byte
	// Since is what KnownPerson.known_since is.
	Since time.Time
}

// KnownPeople has everyone's identity by their user id. It's nil while ChecksDevices is false.
func (s *Store) KnownPeople() map[string]KnownPerson {
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	if !s.people.areChecked() {
		return nil
	}
	known := map[string]KnownPerson{}
	for userID, one := range s.people.byID {
		if one.identity != nil {
			known[userID] = KnownPerson{IdentityID: one.identity.ID(), Since: time.UnixMilli(one.knownSince)}
		}
	}
	return known
}

// Knows is whether a device is one of the person's. It's always true while ChecksDevices is false.
func (s *Store) Knows(userID string, device []byte) bool {
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	return !s.people.areChecked() || s.people.has(userID, device)
}

// Arrival is a member's device that has just connected.
type Arrival struct {
	Member member.Member
	// RoleAt is when they had this role, by the cloud's clock.
	RoleAt time.Time
	// Device showed that it's on the list of Identity. Both are nil for an app that doesn't show one.
	Device   []byte
	Identity *identity.Identity
}

// wasRemoved is for someone who was removed after the cloud looked up their role.
func (a Arrival) wasRemoved(one person) bool {
	return one.removedAt > 0 && a.RoleAt.UnixMilli() <= one.removedAt
}

// Meet fails with ErrUnknownDevice if Knows is still false after it. hasChanged means that Knows may now be false for
// other devices.
func (s *Store) Meet(ctx context.Context, arrival Arrival) (hasChanged bool, err error) {
	m, device, shown := arrival.Member, arrival.Device, arrival.Identity
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	one := s.people.byID[m.UserID]
	switch {
	case arrival.wasRemoved(one):
		return false, ErrUnknownDevice
	case !s.people.areChecked():
		if shown == nil || m.Role != homev1.Role_ROLE_OWNER {
			return false, nil
		}
		one.letIn(shown, arrival.RoleAt)
		return true, s.save(ctx, m.UserID, one)
	case shown == nil || one.identity == nil:
		return false, ErrUnknownDevice
	case one.identity.Includes(shown.Newest()):
		if !one.identity.Has(device) {
			return false, ErrUnknownDevice
		}
		return false, nil
	case !shown.Includes(one.identity.Newest()):
		return false, ErrUnknownDevice
	}
	one.identity = shown
	return true, s.save(ctx, m.UserID, one)
}

// Owner is one who asks for something that only owners with a known device may do. ErrUnknownDevice means that they have
// none, which is also so while ChecksDevices is false.
type Owner struct {
	UserID string
	Device []byte
}

func (s *Store) CreateInvite(ctx context.Context, by Owner, key []byte) error {
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	if !s.people.has(by.UserID, by.Device) {
		return ErrUnknownDevice
	}
	now := s.now()
	return s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		if err := q.DeleteOldInvites(ctx, now.Add(-invitesLast).Unix()); err != nil {
			return err
		}
		return q.PutInvite(ctx, db.PutInviteParams{Key: key, MadeAt: now.Unix()})
	})
}

// Joining is what AdmitPersonRequest says about someone.
type Joining struct {
	UserID            string
	Identity          *identity.Identity
	AskedAt           time.Time
	Invite, Signature []byte
}

func (s *Store) Admit(ctx context.Context, by Owner, joining Joining) error {
	userID, shown := joining.UserID, joining.Identity
	if err := shown.IsInvited(joining.Invite, joining.Signature); err != nil {
		return errors.Join(ErrNotInvited, err)
	}
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	if !s.people.has(by.UserID, by.Device) {
		return ErrUnknownDevice
	}
	one := s.people.byID[userID]
	// Their devices may have changed since the owner's app looked.
	isUpToDate := one.identity != nil && one.identity.Includes(shown.Newest())
	isSame := isUpToDate || one.identity != nil && shown.Includes(one.identity.Newest())
	askedAt := joining.AskedAt.UnixMilli()
	// A request can arrive again after they were removed, or let in with another identity.
	if askedAt <= one.removedAt || !isSame && askedAt <= one.knownSince {
		return ErrNoInvite
	}
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		row, err := q.GetInvite(ctx, joining.Invite)
		if errors.Is(err, sql.ErrNoRows) || err == nil && row.MadeAt < s.now().Add(-invitesLast).Unix() {
			return ErrNoInvite
		}
		if err != nil {
			return err
		}
		if row.UsedBy != nil && (*row.UsedBy != userID || !isSame) {
			return ErrNoInvite
		}
		if err := q.SetInviteUsed(ctx, db.SetInviteUsedParams{UsedBy: &userID, Key: joining.Invite}); err != nil {
			return err
		}
		if !isUpToDate {
			one.identity = shown
		}
		// Also for an identity that's known already: the cloud may have heard of one that replaced it since, such as before
		// an older backup was restored.
		one.knownSince = max(one.knownSince, askedAt)
		return s.put(ctx, q, userID, one)
	})
	if err != nil {
		return err
	}
	s.people.byID[userID] = one
	s.OnPeople()
	return nil
}

// Recover replaces the identity of an owner who showed at the home computer that it's them. It fails with
// ErrUnknownDevice for a device that was removed from the identity that's known.
func (s *Store) Recover(ctx context.Context, arrival Arrival) error {
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	shown, userID := arrival.Identity, arrival.Member.UserID
	one := s.people.byID[userID]
	if arrival.wasRemoved(one) {
		return ErrUnknownDevice
	}
	if one.identity != nil && bytes.Equal(one.identity.ID(), shown.ID()) && !shown.Includes(one.identity.Newest()) {
		if !one.identity.Includes(shown.Newest()) || !one.identity.Has(arrival.Device) {
			return ErrUnknownDevice
		}
		shown = one.identity
	}
	one.letIn(shown, arrival.RoleAt)
	return s.save(ctx, userID, one)
}

// Forget is for someone who was removed from the household at that time, by the cloud's clock. It can hear of that late, so
// it leaves whoever was let in since.
func (s *Store) Forget(ctx context.Context, userID string, at time.Time) error {
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	one := s.people.byID[userID]
	if at.UnixMilli() <= one.removedAt {
		return nil
	}
	one.removedAt = at.UnixMilli()
	one.dropIfRemoved()
	return s.save(ctx, userID, one)
}

func (p *person) dropIfRemoved() {
	if p.knownSince <= p.removedAt {
		p.identity = nil
	}
}

// peopleVersion is "" while there's nothing of it to keep. It goes by what's saved, because that's what a snapshot has.
func (s *Store) peopleVersion(ctx context.Context) (string, error) {
	invites, err := db.New(s.sql).ListInvites(ctx)
	if err != nil {
		return "", err
	}
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	if !s.people.areChecked() && !s.people.isApprovalSaved {
		return "", nil
	}
	sum := sha256.New()
	for _, userID := range slices.Sorted(maps.Keys(s.people.byID)) {
		one := s.people.byID[userID]
		_, _ = fmt.Fprintf(sum, "%s %d %d ", userID, one.knownSince, one.removedAt)
		if one.identity != nil {
			sum.Write(one.identity.Newest())
		}
	}
	for _, invite := range invites {
		_, _ = fmt.Fprintf(sum, "%x %t ", invite.Key, invite.UsedBy != nil)
	}
	if s.people.isApprovalSaved {
		_, _ = fmt.Fprint(sum, "moves need approval")
	}
	return hex.EncodeToString(sum.Sum(nil)[:8]), nil
}

// mergePerson is what holds for a person that two copies of the records have, either of which can be the older one.
func mergePerson(a, b person) person {
	later := a
	if b.knownSince > a.knownSince {
		later = b
	}
	for _, one := range []person{a, b} {
		// The same identity with a later list of devices.
		if one.identity != nil && later.identity != nil && one.identity.Includes(later.identity.Newest()) {
			later.identity = one.identity
		}
	}
	later.removedAt = max(a.removedAt, b.removedAt)
	later.dropIfRemoved()
	return later
}

// KeepPeople is for records that are about to replace these, such as a backup's. They get what these know about people and
// invites, except where they know something newer, such as when the backup is from a computer that had the household since.
// On a computer that didn't have the household, a backup can still list a device that was removed since. The cloud gives that
// one no tokens, and Meet hears of the removal from the person's other devices.
func (s *Store) KeepPeople(ctx context.Context, path string) (err error) {
	invites, err := db.New(s.sql).ListInvites(ctx)
	if err != nil {
		return err
	}
	conn, err := connect(path)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, conn.Close()) }()
	other := &Store{sql: conn}
	if err := other.loadPeople(ctx); err != nil {
		return err
	}
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	if err := other.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		for userID, one := range s.people.byID {
			if err := other.put(ctx, q, userID, mergePerson(one, other.people.byID[userID])); err != nil {
				return err
			}
		}
		for _, invite := range invites {
			if err := q.MergeInvite(ctx, db.MergeInviteParams(invite)); err != nil {
				return err
			}
		}
		if s.people.approveMoves {
			return q.HaveMovesApproved(ctx)
		}
		return nil
	}); err != nil {
		return err
	}
	return other.finishFile(ctx)
}
