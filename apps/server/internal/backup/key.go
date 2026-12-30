package backup

import (
	"bytes"
	"context"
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
	all []*age.HybridIdentity
}

func loadKeys(ctx context.Context, path string) (*keys, error) {
	k, err := readKeys(path)
	if !errors.Is(err, fs.ErrNotExist) {
		return k, err
	}
	made, err := age.GenerateHybridIdentity()
	if err != nil {
		return nil, err
	}
	if err := fileswap.Write(ctx, path, []byte(made.String()+"\n")); err != nil {
		return nil, err
	}
	return &keys{all: []*age.HybridIdentity{made}}, nil
}

func readKeys(path string) (*keys, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	k := &keys{}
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

// identities are all of them, for opening backups.
func (k *keys) identities() []age.Identity {
	var all []age.Identity
	for _, one := range k.all {
		all = append(all, one)
	}
	return all
}

// parseKey reads a recovery key the way people paste or type it: broken over lines, or in lower case.
func parseKey(typed string) (*age.HybridIdentity, error) {
	key, err := age.ParseHybridIdentity(strings.ToUpper(strings.Join(strings.Fields(typed), "")))
	if err != nil {
		return nil, &Error{BadKey, err}
	}
	return key, nil
}
