// Package cloud connects the home server to MoneyMap's cloud service, which signs people in and tells the server which
// household it's for.
package cloud

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"slices"

	"github.com/ty2huang/moneymap/apps/server/internal/keyfile"
)

// Identity is how the cloud recognises this server. Losing it means pairing again.
type Identity struct {
	key ed25519.PrivateKey
}

// LoadIdentity reads the identity at path, and makes one if there's none.
func LoadIdentity(path string) (Identity, error) {
	key, err := keyfile.Load(path, func() (ed25519.PrivateKey, error) {
		_, key, err := ed25519.GenerateKey(rand.Reader)
		return key, err
	})
	return Identity{key}, err
}

// ID is the public key, which isn't a secret.
func (i Identity) ID() string {
	return base64.RawURLEncoding.EncodeToString(i.key.Public().(ed25519.PublicKey))
}

const moveText = "moneymap-move\n"

// SignMove makes DownloadDatabaseRequest.signature. binding is the connection's channel.Conn.Binding.
func (i Identity) SignMove(binding []byte) []byte {
	return ed25519.Sign(i.key, append([]byte(moveText), binding...))
}

func isMoveSigned(serverID string, binding, signature []byte) bool {
	key, err := base64.RawURLEncoding.DecodeString(serverID)
	return err == nil && len(key) == ed25519.PublicKeySize && len(binding) > 0 &&
		ed25519.Verify(key, append([]byte(moveText), binding...), signature)
}

func (i Identity) prove(origin string, nonce, channelKey []byte) []byte {
	return ed25519.Sign(i.key, slices.Concat([]byte("moneymap-home-server\n"+origin+"\n"), nonce, channelKey))
}
