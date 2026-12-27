package release

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// Set when building the servers that the installers' tests update. Anyone who could change them could also change the
// rest of the program.
var (
	// The edition's own if empty.
	publicKeys string
	address    = "https://github.com/ty2huang/moneymap/releases"
)

const (
	maxManifest = 1 << 20
	fileLimit   = time.Hour
	askLimit    = time.Minute
)

// Source is where releases are published.
type Source struct {
	// Address has the releases at /download/v1.2.3/, as on GitHub.
	Address string
	// Newest is where the newest one's manifest is, after Address.
	Newest string
	Keys   Keys
}

// Published is where this server's releases are.
func Published() (Source, error) {
	keys, err := ParseKeys(cmp.Or(publicKeys, edition.Current.UpdateKeys))
	return Source{Address: address, Newest: edition.Current.NewestRelease, Keys: keys}, err
}

// Release is a genuine manifest, and where its files are.
type Release struct {
	Manifest
	signed []byte
	folder string
}

func (s Source) Latest(ctx context.Context) (Release, error) {
	latest, err := s.read(ctx, s.Address+s.Newest)
	if err != nil {
		return Release{}, err
	}
	// Another release can become the latest before its files are downloaded.
	latest.folder = s.folderOf(latest.Version)
	return latest, nil
}

func (s Source) Version(ctx context.Context, version string) (Release, error) {
	found, err := s.read(ctx, s.folderOf(version))
	if err == nil && found.Version != version {
		err = fmt.Errorf("the release of version %s says it's %s", version, found.Version)
	}
	return found, err
}

func (s Source) folderOf(version string) string { return s.Address + "/download/v" + version + "/" }

func (s Source) read(ctx context.Context, folder string) (Release, error) {
	ctx, cancel := context.WithTimeout(ctx, askLimit)
	defer cancel()
	body, err := get(ctx, folder+ManifestName)
	if err != nil {
		return Release{}, err
	}
	defer func() { _ = body.Close() }()
	signed, err := io.ReadAll(io.LimitReader(body, maxManifest))
	if err != nil {
		return Release{}, err
	}
	m, err := s.Keys.Read(signed)
	return Release{Manifest: m, signed: signed, folder: folder}, err
}

// Download replaces only the manifest and the requested file in dir.
func (r Release) Download(ctx context.Context, name, dir string) error {
	file, err := r.File(name)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, fileLimit)
	defer cancel()
	body, err := get(ctx, r.folder+name)
	if err != nil {
		return err
	}
	defer func() { _ = body.Close() }()
	path := filepath.Join(dir, name)
	if info, err := os.Lstat(path); err == nil && info.Mode().IsRegular() {
		if err := fileswap.Remove(ctx, path); err != nil {
			return err
		}
	}
	if err := file.CopyTo(path, body); err != nil {
		return err
	}
	return fileswap.Write(ctx, filepath.Join(dir, ManifestName), r.signed)
}

func get(ctx context.Context, url string) (io.ReadCloser, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, err
	}
	if response.StatusCode != http.StatusOK {
		_ = response.Body.Close()
		return nil, fmt.Errorf("downloading %s: %s", url, response.Status)
	}
	return response.Body, nil
}
