package backup

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"

	"filippo.io/age"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// A backup is a SQLite database, compressed with gzip and then encrypted with age, so it can be opened without MoneyMap:
//
//	age -d -i recovery-key.txt backup.db.gz.age | gunzip > records.db

// seal writes the database at from as a backup, and reads it back before giving it its name. sum is the database's.
func seal(ctx context.Context, from, to string, key *age.HybridIdentity) (sum []byte, err error) {
	partial := to + partialExtension
	sum, err = write(ctx, from, partial, key.Recipient())
	if err == nil {
		err = verify(ctx, partial, key, sum)
	}
	if err == nil {
		err = fileswap.RenameDurably(ctx, partial, to)
	}
	if err != nil {
		// Also the finished file, which can be there after a failed RenameDurably. Each try would leave another one.
		for _, path := range []string{partial, to} {
			if removeErr := os.Remove(path); !errors.Is(removeErr, os.ErrNotExist) {
				err = errors.Join(err, removeErr)
			}
		}
	}
	return sum, err
}

// write only makes new files. Other people may be able to change a backup folder, and through a link that they put at to,
// this would overwrite another file.
func write(ctx context.Context, from, to string, recipient age.Recipient) (sum []byte, err error) {
	source, err := os.Open(from)
	if err != nil {
		return nil, err
	}
	defer func() { _ = source.Close() }()
	file, err := os.OpenFile(to, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
	if err != nil {
		return nil, err
	}
	defer func() { err = errors.Join(err, file.Close()) }()

	encrypted, err := age.Encrypt(file, recipient)
	if err != nil {
		return nil, err
	}
	compressed := gzip.NewWriter(encrypted)
	digest := sha256.New()
	if _, err := io.Copy(io.MultiWriter(compressed, digest), reader{ctx, source}); err != nil {
		return nil, err
	}
	if err := compressed.Close(); err != nil {
		return nil, err
	}
	if err := encrypted.Close(); err != nil {
		return nil, err
	}
	return digest.Sum(nil), file.Sync()
}

func verify(ctx context.Context, path string, key age.Identity, sum []byte) error {
	digest := sha256.New()
	if err := open(ctx, path, digest, key); err != nil {
		return fmt.Errorf("reading the backup back: %w", err)
	}
	if !bytes.Equal(digest.Sum(nil), sum) {
		return errors.New("the backup read back differently from how it was written")
	}
	return nil
}

// Open writes the database in a backup to a new file.
func Open(ctx context.Context, from, to string, identities ...age.Identity) (err error) {
	file, err := os.OpenFile(to, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	return errors.Join(open(ctx, from, file, identities...), file.Close())
}

func open(ctx context.Context, from string, to io.Writer, identities ...age.Identity) error {
	file, err := openFile(from)
	if err != nil {
		return openError(err)
	}
	defer func() { _ = file.Close() }()
	return decrypt(ctx, file, to, identities...)
}

func decrypt(ctx context.Context, from io.Reader, to io.Writer, identities ...age.Identity) error {
	source := &source{reader: reader{ctx, from}}

	decrypted, err := age.Decrypt(source, identities...)
	if none := (*age.NoIdentityMatchError)(nil); errors.As(err, &none) {
		return &Error{WrongKey, err}
	}
	if err != nil {
		return source.orDamaged(err)
	}
	database, err := gzip.NewReader(decrypted)
	if err != nil {
		return source.orDamaged(err)
	}
	target := &target{writer: to}
	if _, err := io.Copy(target, database); err != nil {
		if target.err != nil {
			return target.err
		}
		return source.orDamaged(err)
	}
	return nil
}

// reader stops when ctx is done.
type reader struct {
	ctx    context.Context
	reader io.Reader
}

func (r reader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.reader.Read(p)
}

// source and target remember their own errors, to tell a drive that fails from a file that's damaged.
type source struct {
	reader io.Reader
	err    error
}

func (s *source) Read(p []byte) (int, error) {
	n, err := s.reader.Read(p)
	if err != nil && err != io.EOF {
		s.err = err
	}
	return n, err
}

func (s *source) orDamaged(err error) error {
	if s.err != nil {
		return openError(s.err)
	}
	return &Error{Damaged, err}
}

type target struct {
	writer io.Writer
	err    error
}

func (t *target) Write(p []byte) (int, error) {
	n, err := t.writer.Write(p)
	if err != nil {
		t.err = err
	}
	return n, err
}
