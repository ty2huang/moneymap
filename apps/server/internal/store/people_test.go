package store

import (
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/identity"
	"github.com/ty2huang/moneymap/apps/server/internal/identity/identitytest"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	identityv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/identity/v1"
)

var invite = identitytest.NewInvite([]byte("the link's secret"))

func read(t *testing.T, message *identityv1.Identity) *identity.Identity {
	t.Helper()
	read, err := identity.Read(message)
	if err != nil {
		t.Fatal(err)
	}
	return read
}

func (f *fixture) meet(m member.Member, device identitytest.Device, shown *identityv1.Identity, want error) {
	f.t.Helper()
	_, err := f.Meet(f.t.Context(), m, device.Public(), read(f.t, shown))
	if !errors.Is(err, want) {
		f.t.Errorf("got %v, want %v", err, want)
	}
	if err == nil && !f.Knows(m.UserID, device.Public()) {
		f.t.Error("met it, but doesn't know it")
	}
}

func (f *fixture) admit(user string, joining *identityv1.Identity, with identitytest.Invite) error {
	f.t.Helper()
	return f.Admit(f.t.Context(), user, read(f.t, joining), with.Public(), with.Join(joining))
}

func (f *fixture) newInvite(with identitytest.Invite) {
	f.t.Helper()
	if err := f.CreateInvite(f.t.Context(), with.Public()); err != nil {
		f.t.Fatal(err)
	}
}

func TestEveryoneNeedsAKnownDeviceOnceAnOwnerHasOne(t *testing.T) {
	f := setUp(t)
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	if _, err := f.Meet(t.Context(), owner, nil, nil); err != nil || !f.Knows(owner.UserID, nil) {
		t.Errorf("an app from before devices were checked got %v", err)
	}
	if hasChanged, err := f.Meet(t.Context(), editor, phone.Public(), read(t, phone.Start())); err != nil || hasChanged {
		t.Errorf("got %v, %v for someone who isn't an owner", hasChanged, err)
	}
	if !f.Knows(owner.UserID, nil) {
		t.Error("someone who isn't an owner shut everyone else out")
	}
	if hasChanged, err := f.Meet(t.Context(), owner, laptop.Public(), read(t, laptop.Start())); err != nil || !hasChanged {
		t.Errorf("got %v, %v for the first owner", hasChanged, err)
	}
	f.meet(owner, phone, phone.Start(), ErrUnknownDevice)
	f.meet(editor, phone, phone.Start(), ErrUnknownDevice)
	if _, err := f.Meet(t.Context(), owner, nil, nil); !errors.Is(err, ErrUnknownDevice) {
		t.Errorf("got %v without a device", err)
	}
	if f.Knows(owner.UserID, nil) || f.Knows(editor.UserID, phone.Public()) || !f.Knows(owner.UserID, laptop.Public()) {
		t.Error("knows the wrong devices")
	}
}

func TestDevicesAreAddedAndRemovedByTheirOwner(t *testing.T) {
	f := setUp(t)
	phone, laptop, tablet := identitytest.NewDevice(t), identitytest.NewDevice(t), identitytest.NewDevice(t)
	first := phone.Start()
	both := phone.Add(first, laptop)
	f.meet(owner, phone, first, nil)
	f.meet(owner, laptop, both, nil)
	f.meet(owner, phone, first, nil) // It hasn't heard about the laptop yet.
	f.meet(owner, laptop, laptop.Remove(both, phone), nil)
	f.meet(owner, phone, both, ErrUnknownDevice)
	f.meet(owner, tablet, phone.Add(both, tablet), ErrUnknownDevice) // The phone can't make another history of its own.
	f.meet(owner, laptop, both, nil)
	if f.Knows(owner.UserID, phone.Public()) {
		t.Error("still knows the phone")
	}
}

func TestAnInviteLetsOnePersonIn(t *testing.T) {
	f := setUp(t)
	phone, laptop, thief := identitytest.NewDevice(t), identitytest.NewDevice(t), identitytest.NewDevice(t)
	first := phone.Start()
	if err := f.admit(editor.UserID, first, invite); !errors.Is(err, ErrNoInvite) {
		t.Errorf("got %v before there was an invite", err)
	}
	f.newInvite(invite)
	other := identitytest.NewInvite([]byte("another link"))
	if err := f.Admit(t.Context(), editor.UserID, read(t, first), invite.Public(), other.Join(first)); !errors.Is(err, ErrNotInvited) {
		t.Errorf("got %v without the link", err)
	}
	for range 2 { // The owner's app can lose the answer and ask again.
		if err := f.admit(editor.UserID, first, invite); err != nil {
			t.Fatal(err)
		}
	}
	f.meet(editor, laptop, phone.Add(first, laptop), nil)
	if err := f.admit(editor.UserID, first, invite); err != nil || !f.Knows(editor.UserID, laptop.Public()) {
		t.Errorf("got %v, or forgot the laptop", err)
	}
	for user, joining := range map[string]*identityv1.Identity{editor.UserID: thief.Start(), "thief": first} {
		if err := f.admit(user, joining, invite); !errors.Is(err, ErrNoInvite) {
			t.Errorf("got %v for %s with a used invite", err, user)
		}
	}
	f.newInvite(invite)
	if err := f.admit("thief", thief.Start(), invite); !errors.Is(err, ErrNoInvite) {
		t.Errorf("got %v after the used invite was made again", err)
	}

	f.newInvite(other)
	if err := f.admit(editor.UserID, thief.Start(), other); err != nil {
		t.Fatal(err)
	}
	if f.Knows(editor.UserID, phone.Public()) || f.Knows(editor.UserID, laptop.Public()) || !f.Knows(editor.UserID, thief.Public()) {
		t.Error("a new identity didn't take the place of the old one")
	}
}

func TestAnInviteGetsTooOld(t *testing.T) {
	f := setUp(t)
	phone := identitytest.NewDevice(t)
	f.newInvite(invite)
	now := f.now()
	f.now = func() time.Time { return now.Add(invitesLast + time.Second) }
	if err := f.admit(editor.UserID, phone.Start(), invite); !errors.Is(err, ErrNoInvite) {
		t.Errorf("got %v", err)
	}
}

func TestSomeoneRemovedNeedsANewInvite(t *testing.T) {
	f := setUp(t)
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	f.meet(owner, phone, phone.Start(), nil)
	f.newInvite(invite)
	if err := f.admit(editor.UserID, laptop.Start(), invite); err != nil {
		t.Fatal(err)
	}
	removedAt := time.Now()
	forget := func(user string, at time.Time) {
		t.Helper()
		if err := f.Forget(t.Context(), user, at); err != nil {
			t.Fatal(err)
		}
	}
	forget("a stranger", removedAt)
	forget(editor.UserID, removedAt)
	f.meet(editor, laptop, laptop.Start(), ErrUnknownDevice)

	again := identitytest.NewInvite([]byte("another link"))
	f.newInvite(again)
	if err := f.admit(editor.UserID, laptop.Start(), again); err != nil {
		t.Fatal(err)
	}
	forget(editor.UserID, removedAt)
	f.meet(editor, laptop, laptop.Start(), nil)
	forget(editor.UserID, removedAt.Add(time.Second))
	f.meet(editor, laptop, laptop.Start(), ErrUnknownDevice)
	f.meet(owner, phone, phone.Start(), nil)
}

func TestAnOwnerWithANewIdentityIsLetBackIn(t *testing.T) {
	f := setUp(t)
	lost, found := identitytest.NewDevice(t), identitytest.NewDevice(t)
	f.meet(owner, lost, lost.Start(), nil)
	if err := f.Recover(t.Context(), owner.UserID, read(t, found.Start())); err != nil {
		t.Fatal(err)
	}
	f.meet(owner, found, found.Start(), nil)
	f.meet(owner, lost, lost.Start(), ErrUnknownDevice)
}

func TestPeopleSurviveReopeningAndRestoring(t *testing.T) {
	dir := t.TempDir()
	open := func(name string) *fixture {
		t.Helper()
		s, err := Open(t.Context(), filepath.Join(dir, name), home)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = s.Close() })
		return &fixture{Store: s, t: t}
	}
	describe := func(f *fixture) string {
		t.Helper()
		description, err := f.Describe(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		return description.Version
	}
	phone, laptop, tablet := identitytest.NewDevice(t), identitytest.NewDevice(t), identitytest.NewDevice(t)
	f := open("household.db")
	untouched := describe(f)
	f.meet(owner, phone, phone.Start(), nil)
	f.newInvite(invite)
	if err := f.admit(editor.UserID, laptop.Start(), invite); err != nil {
		t.Fatal(err)
	}
	withPeople := describe(f)
	if withPeople == untouched {
		t.Error("new people wouldn't be backed up")
	}
	backup, others := filepath.Join(dir, "backup.db"), filepath.Join(dir, "others.db")
	if err := errors.Join(f.Snapshot(t.Context(), backup), f.Snapshot(t.Context(), others)); err != nil {
		t.Fatal(err)
	}

	unused := identitytest.NewInvite([]byte("another link"))
	f.newInvite(unused)
	f.meet(owner, tablet, phone.Remove(phone.Add(phone.Start(), tablet), phone), nil)
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	f = open("household.db")
	f.meet(owner, tablet, phone.Remove(phone.Add(phone.Start(), tablet), phone), nil)
	f.meet(owner, phone, phone.Start(), ErrUnknownDevice)
	f.meet(editor, laptop, laptop.Start(), nil)

	if _, err := PrepareRestored(t.Context(), backup, home, false); err != nil {
		t.Fatal(err)
	}
	if err := f.Forget(t.Context(), editor.UserID, time.Now()); err != nil {
		t.Fatal(err)
	}
	if err := f.KeepPeople(t.Context(), backup); err != nil {
		t.Fatal(err)
	}
	restored := open("backup.db")
	restored.meet(owner, phone, phone.Start(), ErrUnknownDevice)
	restored.meet(editor, laptop, laptop.Start(), ErrUnknownDevice)
	if err := restored.admit("someone new", phone.Start(), invite); !errors.Is(err, ErrNoInvite) {
		t.Errorf("got %v for a used invite", err)
	}
	if err := restored.admit("someone new", phone.Start(), unused); err != nil {
		t.Errorf("an invite from after the backup: %v", err)
	}

	other := home
	other.ID = "h_other"
	if _, err := PrepareRestored(t.Context(), others, other, true); err != nil {
		t.Fatal(err)
	}
	adopted, err := Open(t.Context(), others, other)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = adopted.Close() }()
	if !adopted.Knows(owner.UserID, nil) {
		t.Error("another household's people came along")
	}
}
