package updater

import (
	"archive/tar"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/release"
)

// The inbox is a folder with everything for one update. The server fills it, and writes the request last.
const (
	requestName = "request.json"
	// NewFolder and OldFolder in the inbox each have a release's manifest and the one file of it to install. The old one
	// is the release that's installed now, to go back to.
	NewFolder = "new"
	OldFolder = "old"
)

type request struct {
	ID string `json:"id"`
}

// Ask marks the inbox as complete. id has to be a new one each time.
func Ask(ctx context.Context, inbox, id string) error {
	data, err := json.Marshal(request{ID: id})
	if err != nil {
		return err
	}
	return fileswap.Write(ctx, filepath.Join(inbox, requestName), data)
}

// Inbox is a folder that a less trusted account can change. Everything in it is opened through Root, a folder that the
// account can't replace, so that links can't lead anywhere else.
type Inbox struct {
	Root string
	// Path is from Root.
	Path string
}

func (i Inbox) open(name string) (*os.File, error) {
	root, err := os.OpenRoot(i.Root)
	if err != nil {
		return nil, err
	}
	defer func() { _ = root.Close() }()
	file, err := root.Open(filepath.Join(i.Path, name))
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err == nil && !info.Mode().IsRegular() {
		err = fmt.Errorf("%s isn't a file", name)
	}
	if err != nil {
		return nil, errors.Join(err, file.Close())
	}
	return file, nil
}

func (i Inbox) read(name string) ([]byte, error) {
	file, err := i.open(name)
	if err != nil {
		return nil, err
	}
	defer func() { _ = file.Close() }()
	return io.ReadAll(io.LimitReader(file, 1<<20))
}

// Send writes an inbox that has a request, for Receive to read on the other side of a socket.
func Send(to io.Writer, inbox string) error {
	w := tar.NewWriter(to)
	if err := w.AddFS(os.DirFS(inbox)); err != nil {
		return err
	}
	return w.Close()
}

var sentName = regexp.MustCompile(`^(request\.json|(new|old)/[A-Za-z0-9][A-Za-z0-9._-]{0,99})$`)

// Receive replaces an inbox with one that anyone could have sent, so it only limits what that takes. What's in it is
// checked later, like any inbox.
func Receive(ctx context.Context, from io.Reader, inbox string) error {
	if err := fileswap.RemoveAll(ctx, inbox); err != nil {
		return err
	}
	for _, folder := range []string{NewFolder, OldFolder} {
		if err := os.MkdirAll(filepath.Join(inbox, folder), 0o700); err != nil {
			return err
		}
	}
	r := tar.NewReader(from)
	for files := 0; ; {
		header, err := r.Next()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		if header.Typeflag == tar.TypeDir {
			continue
		}
		if files++; files > 5 || header.Typeflag != tar.TypeReg || !sentName.MatchString(header.Name) || header.Size > release.MaxFile {
			return fmt.Errorf("%q can't be in an update", header.Name)
		}
		if err := receiveFile(filepath.Join(inbox, filepath.FromSlash(path.Clean(header.Name))), r); err != nil {
			return err
		}
	}
}

func receiveFile(path string, from io.Reader) error {
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	_, err = io.Copy(file, from)
	return errors.Join(err, file.Close())
}
