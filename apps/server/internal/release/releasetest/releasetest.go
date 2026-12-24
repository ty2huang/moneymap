// Package releasetest publishes made-up releases for tests.
package releasetest

import (
	"crypto/ed25519"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/ty2huang/moneymap/apps/server/internal/release"
)

type Releases struct {
	release.Source
	Key    ed25519.PrivateKey
	folder string

	mu     sync.Mutex
	latest string
}

func New(t *testing.T) *Releases {
	t.Helper()
	public, private, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	r := &Releases{Key: private, folder: t.TempDir()}
	files := http.FileServer(http.Dir(r.folder))
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		r.mu.Lock()
		request.URL.Path = strings.Replace(request.URL.Path, "/latest/download/", "/download/v"+r.latest+"/", 1)
		r.mu.Unlock()
		files.ServeHTTP(w, request)
	}))
	t.Cleanup(server.Close)
	r.Source = release.Source{Address: server.URL, Newest: "/latest/download/", Keys: release.Keys{public}}
	return r
}

// Publish makes a release the latest, with one file that has contents. It returns its folder.
func (r *Releases) Publish(t *testing.T, version, file, contents string) string {
	t.Helper()
	folder := filepath.Join(r.folder, "download", "v"+version)
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	Write(t, filepath.Join(folder, file), contents)
	r.Sign(t, version, folder, r.Key)
	r.mu.Lock()
	defer r.mu.Unlock()
	r.latest = version
	return folder
}

func (r *Releases) Sign(t *testing.T, version, folder string, key ed25519.PrivateKey) {
	t.Helper()
	m, err := release.Describe(version, folder)
	if err != nil {
		t.Fatal(err)
	}
	signed, err := m.Sign(key)
	if err != nil {
		t.Fatal(err)
	}
	Write(t, filepath.Join(folder, release.ManifestName), string(signed))
}

func Write(t *testing.T, path, contents string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(contents), 0o600); err != nil {
		t.Fatal(err)
	}
}
