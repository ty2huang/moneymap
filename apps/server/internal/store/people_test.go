package store

import (
	"errors"
	"path/filepath"
	"sync/atomic"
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

var cloudClock atomic.Int64

// cloudNow is a second later each time, and nowhere near this computer's clock.
func cloudNow() time.Time { return time.UnixMilli(1_000 * cloudClock.Add(1)) }

func arriving(m member.Member, device identitytest.Device, shown *identity.Identity) Arrival {
	arrival := Arrival{Member: m, RoleAt: cloudNow(), Identity: shown}
	if shown != nil {
		arrival.Device = device.Public()
	}
	return arrival
}

func (f *fixture) meet(m member.Member, device identitytest.Device, shown *identityv1.Identity, want error) {
	f.t.Helper()
	_, err := f.Meet(f.t.Context(), arriving(m, device, read(f.t, shown)))
	if !errors.Is(err, want) {
		f.t.Errorf("got %v, want %v", err, want)
	}
	if err == nil && !f.Knows(m.UserID, device.Public()) {
		f.t.Error("met it, but doesn't know it")
	}
}

// asOwner is a known owner who isn't otherwise in the test.
func (f *fixture) asOwner() Owner {
	f.t.Helper()
	device := identitytest.NewDevice(f.t)
	inviter := member.Member{UserID: "inviter"}
	if err := f.Recover(f.t.Context(), arriving(inviter, device, read(f.t, device.Start()))); err != nil {
		f.t.Fatal(err)
	}
	return Owner{UserID: "inviter", Device: device.Public()}
}

func asking(t *testing.T, user string, shown *identityv1.Identity, with identitytest.Invite) Joining {
	t.Helper()
	return Joining{UserID: user, Identity: read(t, shown), AskedAt: cloudNow(), Invite: with.Public(), Signature: with.Join(shown)}
}

func (f *fixture) admit(user string, joining *identityv1.Identity, with identitytest.Invite) error {
	f.t.Helper()
	return f.Admit(f.t.Context(), f.asOwner(), asking(f.t, user, joining, with))
}

func (f *fixture) newInvite(with identitytest.Invite) {
	f.t.Helper()
	if err := f.CreateInvite(f.t.Context(), f.asOwner(), with.Public()); err != nil {
		f.t.Fatal(err)
	}
}

func TestEveryoneNeedsAKnownDeviceOnceAnOwnerHasOne(t *testing.T) {
	f := setUp(t)
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	if _, err := f.Meet(t.Context(), arriving(owner, identitytest.Device{}, nil)); err != nil || !f.Knows(owner.UserID, nil) {
		t.Errorf("an app from before devices were checked got %v", err)
	}
	if hasChanged, err := f.Meet(t.Context(), arriving(editor, phone, read(t, phone.Start()))); err != nil || hasChanged {
		t.Errorf("got %v, %v for someone who isn't an owner", hasChanged, err)
	}
	if !f.Knows(owner.UserID, nil) {
		t.Error("someone who isn't an owner shut everyone else out")
	}
	if hasChanged, err := f.Meet(t.Context(), arriving(owner, laptop, read(t, laptop.Start()))); err != nil || !hasChanged {
		t.Errorf("got %v, %v for the first owner", hasChanged, err)
	}
	f.meet(owner, phone, phone.Start(), ErrUnknownDevice)
	f.meet(editor, phone, phone.Start(), ErrUnknownDevice)
	if _, err := f.Meet(t.Context(), arriving(owner, identitytest.Device{}, nil)); !errors.Is(err, ErrUnknownDevice) {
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
	uninvited := asking(t, editor.UserID, first, invite)
	uninvited.Signature = other.Join(first)
	if err := f.Admit(t.Context(), f.asOwner(), uninvited); !errors.Is(err, ErrNotInvited) {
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
	removedAt := cloudNow()
	forget := func(user string, at time.Time) {
		t.Helper()
		if err := f.Forget(t.Context(), user, at); err != nil {
			t.Fatal(err)
		}
	}
	forget(editor.UserID, removedAt)
	f.meet(editor, laptop, laptop.Start(), ErrUnknownDevice)

	again := identitytest.NewInvite([]byte("another link"))
	f.newInvite(again)
	if err := f.admit(editor.UserID, laptop.Start(), again); err != nil {
		t.Fatal(err)
	}
	forget(editor.UserID, removedAt)
	f.meet(editor, laptop, laptop.Start(), nil)
	forget(editor.UserID, cloudNow())
	f.meet(editor, laptop, laptop.Start(), ErrUnknownDevice)
	f.meet(owner, phone, phone.Start(), nil)
}

func TestAnOwnerWithANewIdentityIsLetBackIn(t *testing.T) {
	f := setUp(t)
	lost, found := identitytest.NewDevice(t), identitytest.NewDevice(t)
	recovering := arriving(owner, found, read(t, found.Start()))
	f.meet(owner, lost, lost.Start(), nil)
	before := f.KnownPeople()[owner.UserID].Since
	if err := f.Recover(t.Context(), recovering); err != nil {
		t.Fatal(err)
	}
	if since := f.KnownPeople()[owner.UserID].Since; !since.After(before) {
		t.Errorf("known since %v, which isn't after %v", since, before)
	}
	f.meet(owner, found, found.Start(), nil)
	f.meet(owner, lost, lost.Start(), ErrUnknownDevice)
}

func TestLettingSomeoneInAgainMakesTheirIdentityTheNewest(t *testing.T) {
	f := setUp(t)
	phone := identitytest.NewDevice(t)
	f.newInvite(invite)
	if err := f.admit(editor.UserID, phone.Start(), invite); err != nil {
		t.Fatal(err)
	}
	first := f.KnownPeople()[editor.UserID].Since
	another := identitytest.NewInvite([]byte("another link's secret"))
	f.newInvite(another)
	again := asking(t, editor.UserID, phone.Start(), another)
	for range 2 {
		if err := f.Admit(t.Context(), f.asOwner(), again); err != nil {
			t.Fatal(err)
		}
		if since := f.KnownPeople()[editor.UserID].Since; !since.After(first) || !since.Equal(again.AskedAt) {
			t.Errorf("known since %v, want %v", since, again.AskedAt)
		}
	}
}

func TestRecoveringDoesntBringBackARemovedDevice(t *testing.T) {
	f := setUp(t)
	phone, laptop, tablet := identitytest.NewDevice(t), identitytest.NewDevice(t), identitytest.NewDevice(t)
	both := phone.Add(phone.Start(), laptop)
	recover := func(device identitytest.Device, shown *identityv1.Identity) error {
		return f.Recover(t.Context(), arriving(owner, device, read(t, shown)))
	}
	f.meet(owner, laptop, laptop.Remove(both, phone), nil)
	for name, shown := range map[string]*identityv1.Identity{"an older list": both, "another history": phone.Add(both, tablet)} {
		if err := recover(phone, shown); !errors.Is(err, ErrUnknownDevice) {
			t.Errorf("got %v for %s", err, name)
		}
	}
	if err := recover(laptop, both); err != nil {
		t.Error(err)
	}
	if f.Knows(owner.UserID, phone.Public()) || !f.Knows(owner.UserID, laptop.Public()) {
		t.Error("went back to the older list")
	}
}

func TestSomeoneJustRemovedIsntTheFirstOneKnown(t *testing.T) {
	f := setUp(t)
	phone := identitytest.NewDevice(t)
	late := arriving(owner, phone, read(t, phone.Start()))
	if err := f.Forget(t.Context(), owner.UserID, late.RoleAt); err != nil {
		t.Fatal(err)
	}
	if _, err := f.Meet(t.Context(), late); !errors.Is(err, ErrUnknownDevice) {
		t.Errorf("met with %v", err)
	}
	if err := f.Recover(t.Context(), late); !errors.Is(err, ErrUnknownDevice) {
		t.Errorf("recovered with %v", err)
	}
	if f.ChecksDevices() {
		t.Error("shut everyone else out")
	}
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
	f.newInvite(identitytest.NewInvite([]byte("not used")))
	if describe(f) == withPeople {
		t.Error("a new invite wouldn't be backed up")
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
	if err := f.Forget(t.Context(), editor.UserID, cloudNow()); err != nil {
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

func TestMovesKeepNeedingApproval(t *testing.T) {
	dir := t.TempDir()
	open := func(name string) *Store {
		t.Helper()
		s, err := Open(t.Context(), filepath.Join(dir, name), home)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = s.Close() })
		return s
	}
	s, backup := open("household.db"), filepath.Join(dir, "backup.db")
	needsIt := func(name string) bool {
		t.Helper()
		needsIt, err := NeedsMoveApproval(t.Context(), filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		return needsIt
	}
	if s.MovesNeedApproval() || needsIt("household.db") || needsIt("missing.db") {
		t.Error("nobody has an app that can approve one")
	}
	if err := s.Snapshot(t.Context(), backup); err != nil {
		t.Fatal(err)
	}
	before, err := s.Describe(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	run := func(query string) {
		t.Helper()
		if _, err := s.sql.ExecContext(t.Context(), query); err != nil {
			t.Fatal(err)
		}
	}
	run("CREATE TRIGGER full BEFORE UPDATE ON household BEGIN SELECT RAISE(ABORT, 'the disk is full'); END")
	if err := s.HaveMovesApproved(t.Context()); err == nil || !s.MovesNeedApproval() {
		t.Errorf("got %v, or it doesn't hold until the restart", err)
	}
	// A backup made now doesn't have it.
	if after, err := s.Describe(t.Context()); err != nil || after.Version != before.Version {
		t.Errorf("the next backup would be skipped (%v)", err)
	}
	run("DROP TRIGGER full")
	if err := s.HaveMovesApproved(t.Context()); err != nil {
		t.Fatal(err)
	}
	if after, err := s.Describe(t.Context()); err != nil || after.Version == before.Version {
		t.Errorf("the next backup would be skipped (%v)", err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if !needsIt("household.db") || needsIt("backup.db") {
		t.Error("read it wrongly from records that aren't open")
	}
	s = open("household.db")
	if !s.MovesNeedApproval() {
		t.Error("forgot it after a restart")
	}
	if _, err := PrepareRestored(t.Context(), backup, home, false); err != nil {
		t.Fatal(err)
	}
	if err := s.KeepPeople(t.Context(), backup); err != nil {
		t.Fatal(err)
	}
	if !open("backup.db").MovesNeedApproval() {
		t.Error("restoring an older backup undid it")
	}
}

func TestRemovalsAndRequestsCanArriveLate(t *testing.T) {
	f := setUp(t)
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	first, second := identitytest.NewInvite([]byte("a link")), identitytest.NewInvite([]byte("another link"))
	f.newInvite(first)
	f.newInvite(second)
	forget := func(at time.Time) {
		t.Helper()
		if err := f.Forget(t.Context(), editor.UserID, at); err != nil {
			t.Fatal(err)
		}
	}
	admit := func(joining Joining, want error) {
		t.Helper()
		if err := f.Admit(t.Context(), f.asOwner(), joining); !errors.Is(err, want) {
			t.Errorf("got %v, want %v", err, want)
		}
	}
	before := asking(t, editor.UserID, phone.Start(), first)
	removedAt := cloudNow()
	after := asking(t, editor.UserID, laptop.Start(), second)

	forget(removedAt) // The household never knew their identity.
	admit(before, ErrNoInvite)
	admit(after, nil)
	forget(removedAt)
	f.meet(editor, laptop, laptop.Start(), nil)

	removedAgainAt := cloudNow()
	third := identitytest.NewInvite([]byte("a third link"))
	f.newInvite(third)
	admit(asking(t, editor.UserID, phone.Start(), third), nil)
	forget(removedAgainAt)
	f.meet(editor, phone, phone.Start(), nil)
	admit(after, ErrNoInvite)
	f.meet(editor, phone, phone.Start(), nil)

	forget(cloudNow())
	f.meet(editor, phone, phone.Start(), ErrUnknownDevice)
	admit(after, ErrNoInvite)
	f.meet(editor, laptop, laptop.Start(), ErrUnknownDevice)
}

func TestARequestFromBeforeAnotherIdentityLetsNobodyIn(t *testing.T) {
	f := setUp(t)
	lost, found := identitytest.NewDevice(t), identitytest.NewDevice(t)
	links := []identitytest.Invite{invite, identitytest.NewInvite([]byte("second")), identitytest.NewInvite([]byte("third"))}
	for _, link := range links {
		f.newInvite(link)
	}
	withLost, withFound := asking(t, editor.UserID, lost.Start(), links[0]), asking(t, editor.UserID, found.Start(), links[1])
	alsoFound := asking(t, editor.UserID, found.Start(), links[2])
	for _, step := range []struct {
		joining Joining
		want    error
	}{{alsoFound, nil}, {withLost, ErrNoInvite}, {withFound, nil}} {
		if err := f.Admit(t.Context(), f.asOwner(), step.joining); !errors.Is(err, step.want) {
			t.Errorf("got %v, want %v", err, step.want)
		}
		if since := f.KnownPeople()[editor.UserID].Since; !since.Equal(alsoFound.AskedAt) {
			t.Errorf("known since %v, want %v", since, alsoFound.AskedAt)
		}
	}
	if err := f.Forget(t.Context(), editor.UserID, alsoFound.AskedAt); err != nil {
		t.Fatal(err)
	}
	f.meet(editor, found, found.Start(), ErrUnknownDevice)
}

func TestRemovingSomeoneUnknownDoesntShutEveryoneOut(t *testing.T) {
	f := setUp(t)
	if err := f.Forget(t.Context(), editor.UserID, cloudNow()); err != nil || f.ChecksDevices() {
		t.Errorf("got %v", err)
	}
}

func TestDevicesAreStillCheckedOnceEveryoneIsRemoved(t *testing.T) {
	f := setUp(t)
	phone, thief := identitytest.NewDevice(t), identitytest.NewDevice(t)
	f.meet(owner, phone, phone.Start(), nil)
	if err := f.Forget(t.Context(), owner.UserID, cloudNow()); err != nil {
		t.Fatal(err)
	}
	f.meet(owner, thief, thief.Start(), ErrUnknownDevice)
}

func TestOnlyAKnownDeviceMakesAndUsesInvites(t *testing.T) {
	f := setUp(t)
	phone := identitytest.NewDevice(t)
	unknown := Owner{UserID: owner.UserID, Device: phone.Public()}
	joining := asking(t, editor.UserID, phone.Start(), invite)
	try := func() {
		t.Helper()
		if err := f.CreateInvite(t.Context(), unknown, invite.Public()); !errors.Is(err, ErrUnknownDevice) {
			t.Errorf("made an invite: %v", err)
		}
		if err := f.Admit(t.Context(), unknown, joining); !errors.Is(err, ErrUnknownDevice) {
			t.Errorf("let someone in: %v", err)
		}
	}
	try()
	f.newInvite(invite)
	try()
}

func TestWhichOfTwoCopiesKnowsAPersonBetter(t *testing.T) {
	phone, laptop, tablet := identitytest.NewDevice(t), identitytest.NewDevice(t), identitytest.NewDevice(t)
	first := phone.Start()
	at := func(message *identityv1.Identity, knownSince, removedAt int64) person {
		one := person{knownSince: knownSince, removedAt: removedAt}
		if message != nil {
			one.identity = read(t, message)
		}
		return one
	}
	old := at(first, 10, 0)
	for name, c := range map[string]struct{ older, newer person }{
		"never known":                 {person{}, old},
		"another device":              {old, at(phone.Add(first, laptop), 10, 0)},
		"removed":                     {old, at(nil, 10, 20)},
		"removed, but never known":    {old, at(nil, 0, 20)},
		"removed and back":            {at(nil, 10, 20), at(first, 30, 20)},
		"back on a new computer":      {at(first, 30, 20), at(tablet.Start(), 40, 0)},
		"a new identity":              {old, at(tablet.Start(), 20, 0)},
		"removed, with an older list": {at(phone.Add(first, laptop), 10, 0), at(nil, 10, 20)},
	} {
		for _, got := range []person{mergePerson(c.older, c.newer), mergePerson(c.newer, c.older)} {
			if got.identity != c.newer.identity || got.removedAt != max(c.older.removedAt, c.newer.removedAt) || got.knownSince < c.newer.knownSince {
				t.Errorf("%s: got %+v", name, got)
			}
		}
		if got := mergePerson(c.newer, c.older); got.knownSince == 0 {
			t.Errorf("%s: forgot that anyone was known", name)
		}
	}
}
