package identity

import (
	"crypto/ed25519"
	"errors"
)

const forInvites = "moneymap-join\n"

func IsInviteKey(key []byte) bool { return len(key) == ed25519.PublicKeySize }

// IsInvited checks that whoever has the private key of an invite signed this identity, now or before devices were added
// to it.
func (i *Identity) IsInvited(invite, signature []byte) error {
	if !IsInviteKey(invite) {
		return errors.New("an invite whose key isn't one")
	}
	for _, hash := range i.hashes {
		if ed25519.Verify(invite, append([]byte(forInvites), hash...), signature) {
			return nil
		}
	}
	return errors.New("the invite was used for another identity")
}
