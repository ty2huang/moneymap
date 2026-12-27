package updater

import (
	"archive/tar"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"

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

	// maxText is more than any manifest or request has.
	maxText = 1 << 20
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
	return io.ReadAll(io.LimitReader(file, maxText))
}

// Clean removes the last download unless the updater still has to do what it asks.
func Clean(ctx context.Context, inbox, packageName string, last State) error {
	data, err := os.ReadFile(filepath.Join(inbox, requestName))
	if err == nil {
		var asked request
		if err := json.Unmarshal(data, &asked); err != nil || asked.ID != last.RequestID {
			return err
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return Clear(ctx, inbox, packageName)
}

// Clear removes only the files we stage. A backup folder may also be here, and its configured path can be
// unreachable even when its contents are accessible locally.
func Clear(ctx context.Context, inbox, packageName string) error {
	if !filepath.IsLocal(packageName) || filepath.Base(packageName) != packageName || packageName == "." {
		return fmt.Errorf("invalid package name %q", packageName)
	}
	dirs := []string{inbox, filepath.Join(inbox, NewFolder), filepath.Join(inbox, OldFolder)}
	for _, dir := range dirs {
		info, err := os.Lstat(dir)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		if !info.IsDir() {
			return fmt.Errorf("expected an update directory at %s", dir)
		}
	}
	paths := sent(packageName)
	// Invalidate the request before removing any files it needs.
	for i := len(paths) - 1; i >= 0; i-- {
		file := filepath.Join(inbox, paths[i])
		info, err := os.Lstat(file)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("expected an update file at %s", file)
		}
		if err := fileswap.Remove(ctx, file); err != nil {
			return err
		}
	}
	for i := len(dirs) - 1; i >= 0; i-- {
		if entries, err := os.ReadDir(dirs[i]); err == nil && len(entries) == 0 {
			if err := fileswap.Remove(ctx, dirs[i]); err != nil {
				return err
			}
		}
	}
	return nil
}

// sent is what Send writes, in this order: each manifest is before its package, because it says how big that can be.
func sent(packageName string) []string {
	return []string{
		path.Join(NewFolder, release.ManifestName), path.Join(NewFolder, packageName),
		path.Join(OldFolder, release.ManifestName), path.Join(OldFolder, packageName),
		requestName,
	}
}

// Send writes an inbox that has a request, for Receive to read on the other side of a socket.
func Send(to io.Writer, inbox, packageName string) error {
	w := tar.NewWriter(to)
	for _, name := range sent(packageName) {
		if err := sendFile(w, inbox, name); err != nil {
			return err
		}
	}
	return w.Close()
}

func sendFile(w *tar.Writer, inbox, name string) error {
	file, err := os.Open(filepath.Join(inbox, filepath.FromSlash(name)))
	if err != nil {
		return err
	}
	defer func() { _ = file.Close() }()
	info, err := file.Stat()
	if err != nil {
		return err
	}
	if err := w.WriteHeader(&tar.Header{Name: name, Size: info.Size(), Mode: 0o600}); err != nil {
		return err
	}
	_, err = io.Copy(w, file)
	return err
}

// Receive replaces the inbox with one that anyone could have sent. So that nobody can fill the disk with it, it only
// takes files that MoneyMap signed. Run checks them again, like in any inbox.
func (u *Updater) Receive(ctx context.Context, from io.Reader) error {
	inbox := filepath.Join(u.Inbox.Root, u.Inbox.Path)
	if err := fileswap.RemoveAll(ctx, inbox); err != nil {
		return err
	}
	r := tar.NewReader(from)
	var manifest release.Manifest
	for _, name := range sent(u.Package) {
		header, err := r.Next()
		if err != nil {
			return err
		}
		if header.Name != name || header.Typeflag != tar.TypeReg {
			return fmt.Errorf("an update has %q where %q should be", header.Name, name)
		}
		to := filepath.Join(inbox, filepath.FromSlash(name))
		if path.Base(name) == u.Package {
			file, err := manifest.File(u.Package)
			if err != nil {
				return err
			}
			if err := file.CopyTo(to, r); err != nil {
				return err
			}
			continue
		}
		data, err := io.ReadAll(io.LimitReader(r, maxText))
		if err != nil {
			return err
		}
		if path.Base(name) == release.ManifestName {
			if manifest, err = u.Keys.Read(data); err != nil {
				return err
			}
		}
		if err := os.MkdirAll(filepath.Dir(to), 0o700); err != nil {
			return err
		}
		if err := os.WriteFile(to, data, 0o600); err != nil {
			return err
		}
	}
	return nil
}
