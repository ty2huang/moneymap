// Package release describes what a release of MoneyMap Server has, signed so that servers can tell it's genuine wherever
// it was downloaded from.
package release

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"golang.org/x/mod/semver"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
)

// ManifestName is the signed file in each release that lists the others.
const ManifestName = "moneymap-server-update.json"

// signedText starts everything that's signed, so that the key's signatures never mean anything else.
const signedText = "moneymap-server-update\n"

// MaxFile is the most bytes that a file in a release can have.
const MaxFile = 500 << 20

var (
	ErrNotGenuine = errors.New("not signed by MoneyMap")
	ErrDamaged    = errors.New("not the file that was released")
)

type Manifest struct {
	Version string `json:"version"`
	Files   []File `json:"files"`
}

type File struct {
	Name   string `json:"name"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

type envelope struct {
	// Manifest is signed as these exact bytes.
	Manifest  []byte `json:"manifest"`
	Signature []byte `json:"signature"`
}

// Keys can each sign a release. During a change of keys there are two.
type Keys []ed25519.PublicKey

func ParseKeys(text string) (Keys, error) {
	var keys Keys
	for part := range strings.SplitSeq(text, ",") {
		key, err := base64.StdEncoding.DecodeString(part)
		if err != nil || len(key) != ed25519.PublicKeySize {
			return nil, fmt.Errorf("%q isn't an Ed25519 public key in base64", part)
		}
		keys = append(keys, key)
	}
	return keys, nil
}

// Describe lists the files in dir.
func Describe(version, dir string) (Manifest, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return Manifest{}, err
	}
	m := Manifest{Version: version}
	for _, entry := range entries {
		if entry.Name() == ManifestName {
			continue
		}
		size, sum, err := measure(filepath.Join(dir, entry.Name()))
		if err != nil {
			return Manifest{}, err
		}
		m.Files = append(m.Files, File{Name: entry.Name(), Size: size, SHA256: sum})
	}
	return m, m.check()
}

func measure(path string) (size int64, sum string, err error) {
	file, err := os.Open(path)
	if err != nil {
		return 0, "", err
	}
	defer func() { _ = file.Close() }()
	hash := sha256.New()
	size, err = io.Copy(hash, file)
	return size, hex.EncodeToString(hash.Sum(nil)), err
}

func (m Manifest) Sign(key ed25519.PrivateKey) ([]byte, error) {
	if err := m.check(); err != nil {
		return nil, err
	}
	data, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	return json.Marshal(envelope{Manifest: data, Signature: ed25519.Sign(key, append([]byte(signedText), data...))})
}

// Read fails with ErrNotGenuine unless one of the keys signed it.
func (k Keys) Read(signed []byte) (Manifest, error) {
	var e envelope
	if err := json.Unmarshal(signed, &e); err != nil {
		return Manifest{}, fmt.Errorf("%w: %w", ErrNotGenuine, err)
	}
	text := append([]byte(signedText), e.Manifest...)
	for _, key := range k {
		if ed25519.Verify(key, text, e.Signature) {
			var m Manifest
			if err := json.Unmarshal(e.Manifest, &m); err != nil {
				return Manifest{}, err
			}
			return m, m.check()
		}
	}
	return Manifest{}, ErrNotGenuine
}

const number = `(0|[1-9]\d{0,8})`

var (
	versionPattern        = regexp.MustCompile(`^` + number + `\.` + number + `\.` + number + `$`)
	stagingVersionPattern = regexp.MustCompile(`^` + number + `\.` + number + `\.` + number + `-staging\.` + number + `$`)
	// Names become part of paths and addresses.
	namePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$`)
)

func (m Manifest) check() error {
	if !IsVersion(m.Version) {
		return fmt.Errorf("%q isn't a version of %s", m.Version, edition.Current.Title)
	}
	for _, f := range m.Files {
		if !namePattern.MatchString(f.Name) || f.Size < 0 || f.Size > MaxFile || len(f.SHA256) != 2*sha256.Size {
			return fmt.Errorf("%q can't be in a release", f.Name)
		}
	}
	return nil
}

func (m Manifest) File(name string) (File, error) {
	for _, f := range m.Files {
		if f.Name == name {
			return f, nil
		}
	}
	return File{}, fmt.Errorf("version %s has no %s", m.Version, name)
}

// IsVersion is whether this edition can have a release with the version. It's false for builds that were never released,
// such as "dev".
func IsVersion(version string) bool {
	if edition.Current.IsStaging {
		return stagingVersionPattern.MatchString(version)
	}
	return versionPattern.MatchString(version)
}

// IsNewer needs both to be versions.
func IsNewer(version, than string) bool { return semver.Compare("v"+version, "v"+than) > 0 }

// CopyTo creates a new file at path from a source that may not be the right one, in which case it fails with ErrDamaged and
// leaves nothing.
func (f File) CopyTo(path string, from io.Reader) (err error) {
	to, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, os.Remove(path))
		}
	}()
	hash := sha256.New()
	size, err := io.Copy(io.MultiWriter(to, hash), io.LimitReader(from, f.Size+1))
	if err == nil {
		err = to.Sync()
	}
	if err := errors.Join(err, to.Close()); err != nil {
		return err
	}
	wanted, err := hex.DecodeString(f.SHA256)
	if err != nil || size != f.Size || !bytes.Equal(hash.Sum(nil), wanted) {
		return fmt.Errorf("%s: %w", f.Name, ErrDamaged)
	}
	return nil
}
