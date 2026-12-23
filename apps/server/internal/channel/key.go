package channel

import (
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"slices"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/keyfile"
)

// Key is what apps encrypt to. Whoever has the private part can pretend to be this server.
type Key struct {
	private *ecdh.PrivateKey
}

// LoadKey reads the key at path, and makes one if there's none.
func LoadKey(path string) (Key, error) {
	private, err := keyfile.Load(path, func() (*ecdh.PrivateKey, error) { return ecdh.X25519().GenerateKey(rand.Reader) })
	return Key{private}, err
}

func (k Key) Public() []byte { return k.private.PublicKey().Bytes() }

// Without letters and digits that look alike.
var codeEncoding = base32.NewEncoding("23456789ABCDEFGHJKLMNPQRSTUVWXYZ").WithPadding(base32.NoPadding)

const (
	// 100 bits, which is too many for anyone to find another key with the same code.
	codeLength = 20
	codeGroup  = 4
)

// SecurityCode is how people compare a public key with the one that their app shows, such as "7KQF-29XN-…". Apps work it
// out the same way.
func SecurityCode(public []byte) string {
	hash := sha256.Sum256(public)
	code := codeEncoding.EncodeToString(hash[:])[:codeLength]
	var groups []string
	for group := range slices.Chunk([]byte(code), codeGroup) {
		groups = append(groups, string(group))
	}
	return strings.Join(groups, "-")
}
