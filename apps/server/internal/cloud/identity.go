// Package cloud connects the home server to MoneyMap's cloud service, which signs people in and tells the server which
// household it's for.
package cloud

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"io/fs"
	"os"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// Identity is how the cloud recognises this server. Losing it means pairing again.
type Identity struct {
	key ed25519.PrivateKey
}

const pemType = "PRIVATE KEY"

// LoadIdentity reads the identity at path, and makes one if there's none.
func LoadIdentity(path string) (Identity, error) {
	identity, err := readIdentity(path)
	if errors.Is(err, fs.ErrNotExist) {
		return createIdentity(path)
	}
	return identity, err
}

func readIdentity(path string) (Identity, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Identity{}, err
	}
	block, _ := pem.Decode(data)
	if block == nil || block.Type != pemType {
		return Identity{}, fmt.Errorf("%s isn't a private key", path)
	}
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return Identity{}, fmt.Errorf("%s: %w", path, err)
	}
	key, ok := parsed.(ed25519.PrivateKey)
	if !ok {
		return Identity{}, fmt.Errorf("%s isn't an Ed25519 key", path)
	}
	return Identity{key}, nil
}

func createIdentity(path string) (Identity, error) {
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return Identity{}, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return Identity{}, err
	}
	err = fileswap.Create(path, pem.EncodeToMemory(&pem.Block{Type: pemType, Bytes: der}))
	if errors.Is(err, fs.ErrExist) {
		// Another copy of the server started at the same time.
		return readIdentity(path)
	}
	if err != nil {
		return Identity{}, err
	}
	return Identity{key}, nil
}

// ID is the public key, which isn't a secret.
func (i Identity) ID() string {
	return base64.RawURLEncoding.EncodeToString(i.key.Public().(ed25519.PublicKey))
}

func (i Identity) prove(origin string, nonce []byte) []byte {
	return ed25519.Sign(i.key, append([]byte("moneymap-home-server\n"+origin+"\n"), nonce...))
}
