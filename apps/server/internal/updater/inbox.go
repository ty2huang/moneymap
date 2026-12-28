package updater

import (
	"archive/tar"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"

	"github.com/google/uuid"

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

// Ask marks the inbox as complete. id must be a fresh UUID.
func Ask(ctx context.Context, inbox, id string) error {
	if err := uuid.Validate(id); err != nil {
		return err
	}
	data, err := json.Marshal(request{ID: id})
	if err != nil {
		return err
	}
	return createDurably(ctx, filepath.Join(inbox, requestName), data)
}

func createDurably(ctx context.Context, file string, data []byte) error {
	if err := fileswap.Create(file, data); err != nil {
		return err
	}
	return fileswap.Sync(ctx, file)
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

const (
	downloadDir = ".moneymap-download"
	packageFile = "package"
)

func checkPackageName(name string) error {
	if !filepath.IsLocal(name) || filepath.Base(name) != name || name == "." {
		return fmt.Errorf("invalid package name %q", name)
	}
	return nil
}

// Downloads returns the directory to stage both releases in. Older servers used new and old directly
// in the inbox, where people may have put their own copies of the same files.
func Downloads(ctx context.Context, inbox, packageName string) (string, error) {
	if err := checkPackageName(packageName); err != nil {
		return "", err
	}
	if err := clearDownloads(ctx, inbox, ""); err != nil {
		return "", err
	}
	// An old server may have stopped after asking, before the updater accepted its request.
	id, err := requestID(inbox)
	if err != nil {
		return "", err
	}
	if id != "" {
		if err := removeUpdateFile(ctx, filepath.Join(inbox, requestName)); err != nil {
			return "", err
		}
	}
	dir := filepath.Join(inbox, downloadDir)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	for _, folder := range []string{NewFolder, OldFolder} {
		if err := checkDirectory(filepath.Join(dir, folder)); err != nil {
			return "", err
		}
	}
	for _, name := range downloadFiles(packageName) {
		file := filepath.Join(dir, name)
		if _, err := os.Lstat(file); !errors.Is(err, fs.ErrNotExist) {
			if err == nil {
				err = fs.ErrExist
			}
			return "", fmt.Errorf("reserving %s: %w", file, err)
		}
	}
	// A power cut or a switch to a different installer can leave either download unfinished.
	if err := createDurably(ctx, filepath.Join(dir, packageFile), []byte(packageName)); err != nil {
		return "", err
	}
	return dir, nil
}

// Clean removes the last download unless the updater still has to do what it asks.
func Clean(ctx context.Context, inbox string, last State) error {
	id, err := requestID(inbox)
	if err != nil || id != "" && id != last.RequestID {
		return err
	}
	if id == "" {
		return clearDownloads(ctx, inbox, "")
	}
	return clearDownloads(ctx, inbox, last.Package)
}

func requestID(inbox string) (string, error) {
	file := filepath.Join(inbox, requestName)
	info, err := os.Lstat(file)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	var asked request
	if info.Mode().IsRegular() && info.Size() <= maxText {
		data, err := os.ReadFile(file)
		if err != nil {
			return "", err
		}
		if json.Unmarshal(data, &asked) == nil && uuid.Validate(asked.ID) == nil {
			encoded, err := json.Marshal(asked)
			if err == nil && bytes.Equal(bytes.TrimSpace(data), encoded) {
				return asked.ID, nil
			}
		}
	}
	return "", fmt.Errorf("%s isn't an update request; move it aside first", file)
}

func clearDownloads(ctx context.Context, inbox, legacyPackage string) error {
	dir := filepath.Join(inbox, downloadDir)
	dirs := []string{inbox, dir}
	for _, folder := range dirs {
		if err := checkDirectory(folder); err != nil {
			return err
		}
	}
	marker := filepath.Join(dir, packageFile)
	packageName := legacyPackage
	info, err := os.Lstat(marker)
	if errors.Is(err, fs.ErrNotExist) {
		if legacyPackage == "" {
			return nil
		}
		// Before the dedicated directory, only a request matching the updater's state identifies our files.
		dir, dirs, marker = inbox, dirs[:1], ""
	} else if err != nil {
		return err
	} else {
		if !info.Mode().IsRegular() || info.Size() > maxText {
			return fmt.Errorf("invalid update marker at %s", marker)
		}
		data, err := os.ReadFile(marker)
		if err != nil {
			return err
		}
		packageName = string(data)
	}
	if err := checkPackageName(packageName); err != nil {
		return err
	}
	for _, name := range []string{NewFolder, OldFolder} {
		folder := filepath.Join(dir, name)
		if err := checkDirectory(folder); err != nil {
			return err
		}
		dirs = append(dirs, folder)
	}
	if marker != "" {
		if _, err := requestID(inbox); err != nil {
			return err
		}
		if err := removeUpdateFile(ctx, filepath.Join(inbox, requestName)); err != nil {
			return err
		}
	}
	for _, name := range downloadFiles(packageName) {
		if err := removeUpdateFile(ctx, filepath.Join(dir, name)); err != nil {
			return err
		}
	}
	// Keep the only record of which package to remove until both downloads are gone.
	if marker == "" {
		marker = filepath.Join(inbox, requestName)
	}
	if err := fileswap.Remove(ctx, marker); err != nil {
		return err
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

func checkDirectory(folder string) error {
	info, err := os.Lstat(folder)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("expected an update directory at %s", folder)
	}
	return nil
}

// The updater may also be finishing a request from an earlier server, or receiving it over a socket.
func (i Inbox) downloads() (Inbox, error) {
	_, err := i.read(filepath.Join(downloadDir, packageFile))
	if errors.Is(err, fs.ErrNotExist) {
		return i, nil
	}
	i.Path = filepath.Join(i.Path, downloadDir)
	return i, err
}

func removeUpdateFile(ctx context.Context, file string) error {
	info, err := os.Lstat(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("expected an update file at %s", file)
	}
	return fileswap.Remove(ctx, file)
}

// sent is what Send writes, in this order: each manifest is before its package, because it says how big that can be.
func sent(packageName string) []string {
	return append(downloadFiles(packageName), requestName)
}

func downloadFiles(packageName string) []string {
	return []string{
		path.Join(NewFolder, release.ManifestName), path.Join(NewFolder, packageName),
		path.Join(OldFolder, release.ManifestName), path.Join(OldFolder, packageName),
	}
}

// Send writes an inbox that has a request, for Receive to read on the other side of a socket.
func Send(to io.Writer, inbox, packageName string) error {
	downloads, err := (Inbox{Root: inbox}).downloads()
	if err != nil {
		return err
	}
	w := tar.NewWriter(to)
	for _, name := range sent(packageName) {
		folder := inbox
		if name != requestName {
			folder = filepath.Join(inbox, downloads.Path)
		}
		if err := sendFile(w, folder, name); err != nil {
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
