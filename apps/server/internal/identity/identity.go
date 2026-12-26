// Package identity reads the lists of devices that people sign. identity.proto in the contract describes them.
package identity

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"errors"
	"fmt"
	"math/big"

	"google.golang.org/protobuf/proto"

	identityv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/identity/v1"
)

const (
	MaxStatements = 1000
	signatureSize = 64

	forStatements  = "moneymap-identity\n"
	forConnections = "moneymap-connect\n"
)

var errNotSigned = errors.New("a signature that isn't the device's")

// Identity is one whose statements were all checked.
type Identity struct {
	message *identityv1.Identity
	hashes  [][]byte
	// Every device that was ever on the list, by its public key. False for removed ones.
	devices map[string]bool
}

func Read(message *identityv1.Identity) (*Identity, error) {
	statements := message.GetStatements()
	if len(statements) == 0 || len(statements) > MaxStatements {
		return nil, fmt.Errorf("an identity with %d statements", len(statements))
	}
	identity := &Identity{message: message, devices: map[string]bool{}}
	for i, signed := range statements {
		if err := identity.add(signed); err != nil {
			return nil, fmt.Errorf("statement %d: %w", i, err)
		}
	}
	return identity, nil
}

func (i *Identity) add(signed *identityv1.SignedStatement) error {
	statement := &identityv1.Statement{}
	if err := proto.Unmarshal(signed.GetStatement(), statement); err != nil {
		return err
	}
	if !bytes.Equal(statement.GetPrevious(), i.Newest()) {
		return errors.New("it doesn't follow the one before it")
	}
	signedBy := string(statement.GetSignedBy())
	added, removed := string(statement.GetAddDevice()), string(statement.GetRemoveDevice())
	if len(i.hashes) == 0 {
		if added != signedBy {
			return errors.New("a first device that another one added")
		}
	} else if !i.devices[signedBy] {
		return errors.New("signed by a device that isn't on the list")
	}
	if err := check(statement.GetSignedBy(), forStatements, signed.GetStatement(), signed.GetSignature()); err != nil {
		return err
	}
	switch _, wasAdded := i.devices[added]; {
	case removed != "":
		if !i.devices[removed] || i.count() == 1 {
			return errors.New("it removes the last device, or one that isn't on the list")
		}
		i.devices[removed] = false
	case wasAdded:
		return errors.New("it adds a device again")
	default:
		if _, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), []byte(added)); err != nil {
			return err
		}
		i.devices[added] = true
	}
	hash := sha256.Sum256(signed.GetStatement())
	i.hashes = append(i.hashes, hash[:])
	return nil
}

func (i *Identity) count() int {
	count := 0
	for _, isOnList := range i.devices {
		if isOnList {
			count++
		}
	}
	return count
}

func (i *Identity) Message() *identityv1.Identity { return i.message }

func (i *Identity) Has(device []byte) bool { return i.devices[string(device)] }

func (i *Identity) ID() []byte { return i.hashes[0] }

// Newest is the SHA-256 of the last statement. It's nil before the first.
func (i *Identity) Newest() []byte {
	if len(i.hashes) == 0 {
		return nil
	}
	return i.hashes[len(i.hashes)-1]
}

// Includes is whether a statement with this SHA-256 is one of the identity's. Because each one names the one before it,
// everything up to it is then the same too.
func (i *Identity) Includes(hash []byte) bool {
	for _, own := range i.hashes {
		if bytes.Equal(own, hash) {
			return true
		}
	}
	return false
}

// IsFromConnection checks that a device made the signature on the connection with this channel.Conn.Binding.
func IsFromConnection(device, binding, signature []byte) error {
	if len(binding) == 0 {
		return errors.New("a connection without encryption can't show whose it is")
	}
	return check(device, forConnections, binding, signature)
}

func check(device []byte, purpose string, data, signature []byte) error {
	key, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), device)
	if err != nil {
		return err
	}
	if len(signature) != signatureSize {
		return errNotSigned
	}
	hash := sha256.Sum256(append([]byte(purpose), data...))
	r, s := new(big.Int).SetBytes(signature[:signatureSize/2]), new(big.Int).SetBytes(signature[signatureSize/2:])
	if !ecdsa.Verify(key, hash[:], r, s) {
		return errNotSigned
	}
	return nil
}
