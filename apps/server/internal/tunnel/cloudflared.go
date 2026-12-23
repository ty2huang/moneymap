package tunnel

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

const (
	// cloudflared doesn't update itself on Windows, so new versions arrive by changing this and the checksums, which
	// are listed with each release at https://github.com/cloudflare/cloudflared/releases.
	version = "2026.12.2"

	downloadLimit = 30 * time.Minute
)

var errChecksum = errors.New("the cloudflared download doesn't match its checksum")

type release struct {
	url, sha256 string
}

var windowsRelease = release{
	url:    "https://github.com/cloudflare/cloudflared/releases/download/" + version + "/cloudflared-windows-amd64.exe",
	sha256: "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
}

var releases = map[string]release{
	"windows/amd64": windowsRelease,
	// Cloudflare has no Windows build for ARM. Windows 11 runs this one there.
	"windows/arm64": windowsRelease,
	"linux/amd64": {
		url:    "https://github.com/cloudflare/cloudflared/releases/download/" + version + "/cloudflared-linux-amd64",
		sha256: "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2",
	},
	"linux/arm64": {
		url:    "https://github.com/cloudflare/cloudflared/releases/download/" + version + "/cloudflared-linux-arm64",
		sha256: "4dcab96c353485a9b7f3919c2762f2875560553469460c821a696b6f16e2d947",
	},
}

func releaseForThisComputer() (release, error) {
	platform := runtime.GOOS + "/" + runtime.GOARCH
	r, ok := releases[platform]
	if !ok {
		return release{}, fmt.Errorf("there's no cloudflared for %s", platform)
	}
	return r, nil
}

// install returns the path of a copy of the release in dir, downloading it if needed. It checks the copy every time,
// since the server that runs it can also write to dir.
func (r release) install(ctx context.Context, dir string) (string, error) {
	name := "cloudflared-" + r.sha256[:12]
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	path := filepath.Join(dir, name)
	if sum, err := fileSum(path); err == nil && sum == r.sha256 {
		return path, nil
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	slog.Info("downloading cloudflared", "version", version)
	partial, err := r.download(ctx, dir)
	if err != nil {
		return "", err
	}
	if err := fileswap.Rename(ctx, partial, path); err != nil {
		return "", errors.Join(err, os.Remove(partial))
	}
	removeOthers(dir, name)
	return path, nil
}

func (r release) download(ctx context.Context, dir string) (path string, err error) {
	ctx, cancel := context.WithTimeout(ctx, downloadLimit)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, r.url, nil)
	if err != nil {
		return "", err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("downloading cloudflared: %s", res.Status)
	}

	file, err := os.CreateTemp(dir, "download-*")
	if err != nil {
		return "", err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, os.Remove(file.Name()))
		}
	}()
	hash := sha256.New()
	_, err = io.Copy(io.MultiWriter(file, hash), res.Body)
	if err := errors.Join(err, file.Chmod(0o700), file.Close()); err != nil {
		return "", fmt.Errorf("downloading cloudflared: %w", err)
	}
	if hex.EncodeToString(hash.Sum(nil)) != r.sha256 {
		return "", errChecksum
	}
	return file.Name(), nil
}

func fileSum(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer func() { _ = file.Close() }()
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

func removeOthers(dir, keep string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if entry.Name() != keep {
			_ = os.Remove(filepath.Join(dir, entry.Name()))
		}
	}
}
