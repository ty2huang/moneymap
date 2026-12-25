// Package identitytest does what people's devices do, for tests.
package identitytest

import (
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"testing"

	"google.golang.org/protobuf/proto"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
	identityv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/identity/v1"
)

type Device struct {
	t   testing.TB
	key *ecdsa.PrivateKey
}

func NewDevice(t testing.TB) Device {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return Device{t, key}
}

func (d Device) Public() []byte {
	d.t.Helper()
	public, err := d.key.PublicKey.Bytes()
	if err != nil {
		d.t.Fatal(err)
	}
	return public
}

func (d Device) Sign(purpose string, data []byte) []byte {
	d.t.Helper()
	hash := sha256.Sum256(append([]byte(purpose), data...))
	r, s, err := ecdsa.Sign(rand.Reader, d.key, hash[:])
	if err != nil {
		d.t.Fatal(err)
	}
	signature := make([]byte, 64)
	r.FillBytes(signature[:32])
	s.FillBytes(signature[32:])
	return signature
}

// Start makes a new identity with only this device.
func (d Device) Start() *identityv1.Identity {
	d.t.Helper()
	return d.Say(&identityv1.Identity{}, &identityv1.Statement{Change: &identityv1.Statement_AddDevice{AddDevice: d.Public()}})
}

func (d Device) Add(identity *identityv1.Identity, other Device) *identityv1.Identity {
	d.t.Helper()
	return d.Say(identity, &identityv1.Statement{Change: &identityv1.Statement_AddDevice{AddDevice: other.Public()}})
}

func (d Device) Remove(identity *identityv1.Identity, other Device) *identityv1.Identity {
	d.t.Helper()
	return d.Say(identity, &identityv1.Statement{Change: &identityv1.Statement_RemoveDevice{RemoveDevice: other.Public()}})
}

// Say gives a longer identity, and leaves the one it's given as it is.
func (d Device) Say(identity *identityv1.Identity, statement *identityv1.Statement) *identityv1.Identity {
	d.t.Helper()
	statement.SignedBy = d.Public()
	if earlier := identity.GetStatements(); len(earlier) > 0 {
		hash := sha256.Sum256(earlier[len(earlier)-1].GetStatement())
		statement.Previous = hash[:]
	}
	data, err := proto.Marshal(statement)
	if err != nil {
		d.t.Fatal(err)
	}
	longer := proto.CloneOf(identity)
	longer.Statements = append(longer.Statements, &identityv1.SignedStatement{
		Statement: data, Signature: d.Sign("moneymap-identity\n", data),
	})
	return longer
}

func (d Device) Prove(identity *identityv1.Identity, binding []byte) *homev1.DeviceProof {
	d.t.Helper()
	data, err := proto.Marshal(identity)
	if err != nil {
		d.t.Fatal(err)
	}
	return &homev1.DeviceProof{Identity: data, DeviceKey: d.Public(), Signature: d.Sign("moneymap-connect\n", binding)}
}

type Invite struct{ private ed25519.PrivateKey }

func NewInvite(secret []byte) Invite {
	seed := sha256.Sum256(append([]byte("moneymap-invite\n"), secret...))
	return Invite{ed25519.NewKeyFromSeed(seed[:])}
}

func (i Invite) Public() []byte { return i.private.Public().(ed25519.PublicKey) }

func (i Invite) Join(identity *identityv1.Identity) []byte {
	statements := identity.GetStatements()
	hash := sha256.Sum256(statements[len(statements)-1].GetStatement())
	return ed25519.Sign(i.private, append([]byte("moneymap-join\n"), hash[:]...))
}
