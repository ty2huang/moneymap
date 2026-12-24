// Command sign-release adds the signed manifest to a folder with a release's files. The key is in UPDATE_SIGNING_KEY, as
// "openssl genpkey -algorithm ed25519" writes it:
//
//	go run ./cmd/sign-release 1.2.3 /tmp/release
package main

import (
	"crypto/ed25519"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/ty2huang/moneymap/apps/server/internal/release"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) != 2 {
		return errors.New("usage: sign-release <version> <folder>")
	}
	version, folder := args[0], args[1]
	key, err := readKey(os.Getenv("UPDATE_SIGNING_KEY"))
	if err != nil {
		return err
	}
	m, err := release.Describe(version, folder)
	if err != nil {
		return err
	}
	signed, err := m.Sign(key)
	if err != nil {
		return err
	}
	source, err := release.Published()
	if err != nil {
		return err
	}
	if _, err := source.Keys.Read(signed); err != nil {
		return fmt.Errorf("servers would refuse this release, because the key isn't one they know: %w", err)
	}
	return os.WriteFile(filepath.Join(folder, release.ManifestName), signed, 0o644)
}

func readKey(text string) (ed25519.PrivateKey, error) {
	block, _ := pem.Decode([]byte(text))
	if block == nil {
		return nil, errors.New("UPDATE_SIGNING_KEY has no key")
	}
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, errors.New("UPDATE_SIGNING_KEY has a key that can't be read")
	}
	key, ok := parsed.(ed25519.PrivateKey)
	if !ok {
		return nil, errors.New("UPDATE_SIGNING_KEY isn't an Ed25519 key")
	}
	return key, nil
}
