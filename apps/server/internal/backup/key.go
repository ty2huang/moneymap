package backup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"strings"

	"filippo.io/age"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// keys holds the recovery keys in an age identity file, one on each line. New backups use the last. The others are ones
// it replaced, which open older backups. They're no secret from anyone who can read the file, because the records are
// right beside it.
type keys struct {
	path string
	all  []*age.HybridIdentity
}

func loadKeys(ctx context.Context, path string) (*keys, error) {
	k := &keys{path: path}
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		made, err := age.GenerateHybridIdentity()
		if err != nil {
			return nil, err
		}
		return k, k.add(ctx, made)
	}
	if err != nil {
		return nil, err
	}
	identities, err := age.ParseIdentities(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	for _, identity := range identities {
		key, ok := identity.(*age.HybridIdentity)
		if !ok {
			return nil, fmt.Errorf("%s has a key that MoneyMap didn't make", path)
		}
		k.all = append(k.all, key)
	}
	return k, nil
}

func (k *keys) current() *age.HybridIdentity { return k.all[len(k.all)-1] }

// fingerprint is a short name for the key that new backups use. It doesn't give the key away.
func (k *keys) fingerprint() string {
	sum := sha256.Sum256([]byte(k.current().Recipient().String()))
	return hex.EncodeToString(sum[:])
}

// add makes key the one that new backups use.
func (k *keys) add(ctx context.Context, key *age.HybridIdentity) error {
	var all []*age.HybridIdentity
	for _, old := range k.all {
		if old.String() != key.String() {
			all = append(all, old)
		}
	}
	all = append(all, key)
	var file strings.Builder
	for _, one := range all {
		fmt.Fprintln(&file, one)
	}
	if err := fileswap.Write(ctx, k.path, []byte(file.String())); err != nil {
		return err
	}
	k.all = all
	return nil
}

// parseKey reads a recovery key the way people paste or type it: broken over lines, or in lower case.
func parseKey(typed string) (*age.HybridIdentity, error) {
	key, err := age.ParseHybridIdentity(strings.ToUpper(strings.Join(strings.Fields(typed), "")))
	if err != nil {
		return nil, &Error{BadKey, err}
	}
	return key, nil
}
