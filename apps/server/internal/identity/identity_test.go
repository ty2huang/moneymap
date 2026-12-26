package identity_test

import (
	"encoding/hex"
	"encoding/json"
	"os"
	"slices"
	"testing"

	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/identity"
	"github.com/ty2huang/moneymap/apps/server/internal/identity/identitytest"
	identityv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/identity/v1"
)

func read(t *testing.T, message *identityv1.Identity) *identity.Identity {
	t.Helper()
	read, err := identity.Read(message)
	if err != nil {
		t.Fatal(err)
	}
	return read
}

func TestDevicesAddAndRemoveEachOther(t *testing.T) {
	phone, laptop, tablet := identitytest.NewDevice(t), identitytest.NewDevice(t), identitytest.NewDevice(t)
	first := phone.Start()
	both := phone.Add(first, laptop)
	later := laptop.Add(laptop.Remove(both, phone), tablet)

	now := read(t, later)
	if now.Has(phone.Public()) || !now.Has(laptop.Public()) || !now.Has(tablet.Public()) {
		t.Error("the wrong devices are on the list")
	}
	if before := read(t, both); !now.Includes(before.Newest()) || before.Includes(now.Newest()) {
		t.Error("can't tell which one is newer")
	}
	if read(t, tablet.Start()).Includes(read(t, first).Newest()) {
		t.Error("took one identity for another")
	}
}

func TestBadIdentitiesAreRefused(t *testing.T) {
	phone, laptop, thief := identitytest.NewDevice(t), identitytest.NewDevice(t), identitytest.NewDevice(t)
	both := phone.Add(phone.Start(), laptop)
	change := func(change func(*identityv1.Identity)) *identityv1.Identity {
		changed := proto.CloneOf(both)
		change(changed)
		return changed
	}
	for name, bad := range map[string]*identityv1.Identity{
		"nothing":                   {},
		"added by a stranger":       thief.Add(both, thief),
		"added by a removed device": laptop.Add(phone.Remove(both, laptop), thief),
		"a removed device again":    phone.Add(phone.Remove(both, laptop), laptop),
		"a device twice":            phone.Add(both, laptop),
		"the last device removed":   phone.Remove(phone.Remove(both, laptop), phone),
		"a stranger removed":        phone.Remove(both, thief),
		"no change":                 phone.Say(both, &identityv1.Statement{}),
		"a device that isn't a key": phone.Say(both, &identityv1.Statement{Change: &identityv1.Statement_AddDevice{AddDevice: []byte("key")}}),
		"started by another device": thief.Say(&identityv1.Identity{}, &identityv1.Statement{Change: &identityv1.Statement_AddDevice{AddDevice: phone.Public()}}),
		"without its start":         change(func(i *identityv1.Identity) { i.Statements = i.Statements[1:] }),
		"one left out": func() *identityv1.Identity {
			longer := laptop.Remove(phone.Add(both, thief), thief)
			longer.Statements = slices.Delete(longer.Statements, 2, 3)
			return longer
		}(),
		"a changed statement": change(func(i *identityv1.Identity) { i.Statements[1].Statement[5] ^= 1 }),
		"a changed signature": change(func(i *identityv1.Identity) { i.Statements[1].Signature[5] ^= 1 }),
		"a short signature":   change(func(i *identityv1.Identity) { i.Statements[1].Signature = i.Statements[1].Signature[:63] }),
	} {
		if _, err := identity.Read(bad); err == nil {
			t.Errorf("accepted one with %s", name)
		}
	}
}

func TestASignatureOnlyCountsForItsConnection(t *testing.T) {
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	proof := phone.Prove(phone.Start(), []byte("one"))
	if err := identity.IsFromConnection(phone.Public(), []byte("one"), proof.GetSignature()); err != nil {
		t.Error(err)
	}
	for name, err := range map[string]error{
		"another connection": identity.IsFromConnection(phone.Public(), []byte("other"), proof.GetSignature()),
		"another device":     identity.IsFromConnection(laptop.Public(), []byte("one"), proof.GetSignature()),
		"another purpose":    identity.IsFromConnection(phone.Public(), []byte("one"), phone.Sign("moneymap-identity\n", []byte("one"))),
		"no encryption":      identity.IsFromConnection(phone.Public(), nil, phone.Sign("moneymap-connect\n", nil)),
	} {
		if err == nil {
			t.Errorf("accepted one from %s", name)
		}
	}
}

func TestAnInviteIsForOneIdentity(t *testing.T) {
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	invite := identitytest.NewInvite([]byte("0123456789abcdef"))
	joined := phone.Start()
	signature := invite.Join(joined)
	for _, now := range []*identityv1.Identity{joined, phone.Add(joined, laptop)} {
		if err := read(t, now).IsInvited(invite.Public(), signature); err != nil {
			t.Error(err)
		}
	}
	other := read(t, laptop.Start())
	if other.IsInvited(invite.Public(), signature) == nil || other.IsInvited(nil, signature) == nil {
		t.Error("someone else could use the invite")
	}
}

// Each app's own tests read the same file, so that they all agree.
func TestTheExampleInTheContract(t *testing.T) {
	file, err := os.ReadFile("../../../../packages/contract/testdata/identity.json")
	if err != nil {
		t.Fatal(err)
	}
	var example struct{ Identity, Removed, Device, Newest, Binding, ConnectSignature, InviteSecret, InviteKey, JoinSignature string }
	if err := json.Unmarshal(file, &example); err != nil {
		t.Fatal(err)
	}
	unhex := func(text string) []byte {
		data, err := hex.DecodeString(text)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	message := &identityv1.Identity{}
	if err := proto.Unmarshal(unhex(example.Identity), message); err != nil {
		t.Fatal(err)
	}
	now := read(t, message)
	device := unhex(example.Device)
	if !now.Has(device) || now.Has(unhex(example.Removed)) || hex.EncodeToString(now.Newest()) != example.Newest {
		t.Error("read it wrong")
	}
	if err := identity.IsFromConnection(device, unhex(example.Binding), unhex(example.ConnectSignature)); err != nil {
		t.Error(err)
	}
	invite := identitytest.NewInvite(unhex(example.InviteSecret))
	if hex.EncodeToString(invite.Public()) != example.InviteKey || hex.EncodeToString(invite.Join(message)) != example.JoinSignature {
		t.Error("made another invite")
	}
	if err := now.IsInvited(unhex(example.InviteKey), unhex(example.JoinSignature)); err != nil {
		t.Error(err)
	}
}
