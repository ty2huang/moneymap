package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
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

type person struct {
	identity  *identity.Identity // nil once removed
	removedAt int64              // the last time, by the cloud's clock, in milliseconds since 1970
}

type people struct {
	mu   sync.RWMutex
	byID map[string]person
}

func (s *Store) loadPeople(ctx context.Context) error {
	rows, err := db.New(s.sql).ListPeople(ctx)
	if err != nil {
		return err
	}
	byID := map[string]person{}
	for _, row := range rows {
		one := person{removedAt: row.RemovedAtMs}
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
	s.people.byID = byID
	return nil
}

// put needs people.mu.
func (s *Store) put(ctx context.Context, q *db.Queries, userID string, one person) error {
	row := db.PutPersonParams{UserID: userID, RemovedAtMs: one.removedAt}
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
	if err := s.put(ctx, db.New(s.sql), userID, one); err != nil {
		return err
	}
	s.people.byID[userID] = one
	return nil
}

// ChecksDevices is whether the household has anyone's identity yet.
func (s *Store) ChecksDevices() bool {
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	return len(s.people.byID) > 0
}

// Knows is whether a device is one of the person's. Until the household has anyone's identity, it's always true.
func (s *Store) Knows(userID string, device []byte) bool {
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	if len(s.people.byID) == 0 {
		return true
	}
	one := s.people.byID[userID]
	return one.identity != nil && one.identity.Has(device)
}

// Meet is for a device that has just connected, and showed that it's on the list of shown. That's nil for an app that
// doesn't show one. It fails with ErrUnknownDevice if Knows is still false after it. hasChanged means that Knows may now
// be false for other devices.
func (s *Store) Meet(ctx context.Context, m member.Member, device []byte, shown *identity.Identity) (hasChanged bool, err error) {
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	one := s.people.byID[m.UserID]
	switch {
	case len(s.people.byID) == 0:
		if shown == nil || m.Role != homev1.Role_ROLE_OWNER {
			return false, nil
		}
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

func (s *Store) CreateInvite(ctx context.Context, key []byte) error {
	now := s.now()
	return s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		if err := q.DeleteOldInvites(ctx, now.Add(-invitesLast).Unix()); err != nil {
			return err
		}
		return q.PutInvite(ctx, db.PutInviteParams{Key: key, MadeAt: now.Unix()})
	})
}

// Admit is what AdmitPersonRequest asks for.
func (s *Store) Admit(ctx context.Context, userID string, joining *identity.Identity, invite, signature []byte) error {
	if err := joining.IsInvited(invite, signature); err != nil {
		return errors.Join(ErrNotInvited, err)
	}
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	one := s.people.byID[userID]
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		row, err := q.GetInvite(ctx, invite)
		if errors.Is(err, sql.ErrNoRows) || err == nil && row.MadeAt < s.now().Add(-invitesLast).Unix() {
			return ErrNoInvite
		}
		if err != nil {
			return err
		}
		// Their devices may have changed since the owner's app looked.
		isUpToDate := one.identity != nil && one.identity.Includes(joining.Newest())
		isSame := isUpToDate || one.identity != nil && joining.Includes(one.identity.Newest())
		if row.UsedBy != nil && (*row.UsedBy != userID || !isSame) {
			return ErrNoInvite
		}
		if err := q.SetInviteUsed(ctx, db.SetInviteUsedParams{UsedBy: &userID, Key: invite}); err != nil {
			return err
		}
		if !isUpToDate {
			one.identity = joining
		}
		return s.put(ctx, q, userID, one)
	})
	if err == nil {
		s.people.byID[userID] = one
	}
	return err
}

// Recover replaces the identity of an owner who showed at the home computer that it's them.
func (s *Store) Recover(ctx context.Context, userID string, shown *identity.Identity) error {
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	one := s.people.byID[userID]
	one.identity = shown
	return s.save(ctx, userID, one)
}

// Forget is for someone who was removed from the household at that time, by the cloud's clock. Telling it again does
// nothing, even if they were let back in since.
func (s *Store) Forget(ctx context.Context, userID string, at time.Time) error {
	s.people.mu.Lock()
	defer s.people.mu.Unlock()
	one, isKnown := s.people.byID[userID]
	if !isKnown || at.UnixMilli() <= one.removedAt {
		return nil
	}
	return s.save(ctx, userID, person{removedAt: at.UnixMilli()})
}

// peopleVersion is "" while the household has nobody's identity.
func (s *Store) peopleVersion() string {
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	if len(s.people.byID) == 0 {
		return ""
	}
	sum := sha256.New()
	for _, userID := range slices.Sorted(maps.Keys(s.people.byID)) {
		one := s.people.byID[userID]
		_, _ = fmt.Fprintf(sum, "%s %d ", userID, one.removedAt)
		if one.identity != nil {
			sum.Write(one.identity.Newest())
		}
	}
	return hex.EncodeToString(sum.Sum(nil)[:8])
}

// KeepPeople is for records that are about to replace these, such as a backup's. Whoever is known or was removed since
// stays that way. Others come back with the backup, which is how a new computer gets to know them again.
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
	s.people.mu.RLock()
	defer s.people.mu.RUnlock()
	return (&Store{sql: conn}).inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		for userID, one := range s.people.byID {
			if err := s.put(ctx, q, userID, one); err != nil {
				return err
			}
		}
		if err := q.DeleteInvites(ctx); err != nil {
			return err
		}
		for _, invite := range invites {
			if err := q.InsertInvite(ctx, db.InsertInviteParams(invite)); err != nil {
				return err
			}
		}
		return nil
	})
}
