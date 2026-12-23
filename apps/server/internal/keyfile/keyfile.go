// Package keyfile keeps private keys in files that only the server's own account can read.
package keyfile

import (
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"io/fs"
	"os"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

const pemType = "PRIVATE KEY"

// Load reads the key at path. If there's no file, it makes one with a key from generate.
func Load[Key any](path string, generate func() (Key, error)) (Key, error) {
	key, err := read[Key](path)
	if !errors.Is(err, fs.ErrNotExist) {
		return key, err
	}
	key, err = create(path, generate)
	if errors.Is(err, fs.ErrExist) {
		// Another copy of the server started at the same time.
		return read[Key](path)
	}
	return key, err
}

func read[Key any](path string) (key Key, err error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return key, err
	}
	block, _ := pem.Decode(data)
	if block == nil || block.Type != pemType {
		return key, fmt.Errorf("%s isn't a private key", path)
	}
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return key, fmt.Errorf("%s: %w", path, err)
	}
	key, ok := parsed.(Key)
	if !ok {
		return key, fmt.Errorf("%s has a %T, not a %T", path, parsed, key)
	}
	return key, nil
}

func create[Key any](path string, generate func() (Key, error)) (key Key, err error) {
	if key, err = generate(); err != nil {
		return key, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return key, err
	}
	return key, fileswap.Create(path, pem.EncodeToMemory(&pem.Block{Type: pemType, Bytes: der}))
}
