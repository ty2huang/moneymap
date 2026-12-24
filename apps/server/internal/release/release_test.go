package release_test

import (
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	"github.com/ty2huang/moneymap/apps/server/internal/release"
	"github.com/ty2huang/moneymap/apps/server/internal/release/releasetest"
)

func TestDownloadingARelease(t *testing.T) {
	releases := releasetest.New(t)
	releases.Publish(t, "1.0.0", "server", "the old server")
	releases.Publish(t, "1.1.0", "server", "the new server")

	latest, err := releases.Latest(t.Context())
	if err != nil || latest.Version != "1.1.0" {
		t.Fatalf("the latest is %q, %v", latest.Version, err)
	}
	old, err := releases.Version(t.Context(), "1.0.0")
	if err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(t.TempDir(), "old")
	if err := old.Download(t.Context(), "server", dir); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(filepath.Join(dir, "server")); string(got) != "the old server" {
		t.Fatalf("downloaded %q, %v", got, err)
	}
	signed, err := os.ReadFile(filepath.Join(dir, release.ManifestName))
	if err != nil {
		t.Fatal(err)
	}
	if m, err := releases.Keys.Read(signed); err != nil || m.Version != "1.0.0" {
		t.Fatalf("the manifest beside it says %q, %v", m.Version, err)
	}
}

func TestAFileThatWasSwappedIsRefused(t *testing.T) {
	for name, contents := range map[string]string{
		"as long":  "THE NEW SERVER",
		"longer":   "the new server and more",
		"cut off":  "the new",
		"is empty": "",
	} {
		t.Run(name, func(t *testing.T) {
			releases := releasetest.New(t)
			folder := releases.Publish(t, "1.1.0", "server", "the new server")
			releasetest.Write(t, filepath.Join(folder, "server"), contents)
			latest, err := releases.Latest(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			dir := filepath.Join(t.TempDir(), "new")
			if err := latest.Download(t.Context(), "server", dir); !errors.Is(err, release.ErrDamaged) {
				t.Fatalf("got %v", err)
			}
			if _, err := os.Stat(filepath.Join(dir, "server")); err == nil {
				t.Fatal("it kept the file")
			}
		})
	}
}

func TestOnlyMoneyMapCanSignARelease(t *testing.T) {
	releases := releasetest.New(t)
	folder := releases.Publish(t, "1.1.0", "server", "the new server")
	path := filepath.Join(folder, release.ManifestName)
	genuine, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	refuse := func(what string) {
		t.Helper()
		if _, err := releases.Latest(t.Context()); !errors.Is(err, release.ErrNotGenuine) {
			t.Fatalf("%s: got %v", what, err)
		}
	}

	_, other, _ := ed25519.GenerateKey(nil)
	releases.Sign(t, "1.1.0", folder, other)
	refuse("signed with another key")

	var parts struct{ Manifest, Signature []byte }
	if err := json.Unmarshal(genuine, &parts); err != nil {
		t.Fatal(err)
	}
	parts.Manifest = []byte(strings.Replace(string(parts.Manifest), "1.1.0", "9.9.9", 1))
	changed, _ := json.Marshal(map[string][]byte{"manifest": parts.Manifest, "signature": parts.Signature})
	releasetest.Write(t, path, string(changed))
	refuse("changed after it was signed")

	parts.Signature = ed25519.Sign(releases.Key, parts.Manifest)
	reused, _ := json.Marshal(map[string][]byte{"manifest": parts.Manifest, "signature": parts.Signature})
	releasetest.Write(t, path, string(reused))
	refuse("signed as something else")

	releasetest.Write(t, path, "<html>")
	refuse("not a manifest")

	releasetest.Write(t, path, string(genuine))
	if _, err := releases.Latest(t.Context()); err != nil {
		t.Fatal(err)
	}
}

func TestARereleasedOldVersionIsNoticed(t *testing.T) {
	releases := releasetest.New(t)
	old := releases.Publish(t, "1.0.0", "server", "the old server")
	releases.Publish(t, "1.1.0", "server", "the new server")
	releases.Sign(t, "0.9.0", old, releases.Key)
	if _, err := releases.Version(t.Context(), "1.0.0"); err == nil {
		t.Fatal("it took version 0.9.0 for 1.0.0")
	}
}

func TestNamesThatLeadElsewhereAreRefused(t *testing.T) {
	_, key, _ := ed25519.GenerateKey(nil)
	for _, name := range []string{"../server", `..\server`, "/server", "a/b", "", ".hidden", "C:server"} {
		m := release.Manifest{Version: "1.0.0", Files: []release.File{{Name: name, SHA256: strings.Repeat("0", 64)}}}
		if _, err := m.Sign(key); err == nil {
			t.Errorf("%q was accepted", name)
		}
	}
}

func TestVersionsAreComparedAsNumbers(t *testing.T) {
	if !release.IsNewer("1.10.0", "1.9.9") || release.IsNewer("1.9.0", "1.9.0") || release.IsNewer("0.9.9", "1.0.0") {
		t.Fatal("wrong order")
	}
	for _, version := range []string{"dev", "", "1.2", "v1.2.3", "1.2.3-beta", "01.2.3"} {
		if release.IsVersion(version) {
			t.Errorf("%q was taken for a version", version)
		}
	}
}

func use(t *testing.T, e edition.Edition) {
	t.Helper()
	before := edition.Current
	edition.Current = e
	t.Cleanup(func() { edition.Current = before })
}

func TestStagingVersions(t *testing.T) {
	for _, version := range []string{"0.3.1-staging.4", "0.3.1-staging.10"} {
		if release.IsVersion(version) {
			t.Errorf("the real server took %q", version)
		}
	}
	use(t, edition.Staging)
	for _, version := range []string{"0.3.1-staging.4", "0.3.1-staging.10"} {
		if !release.IsVersion(version) {
			t.Errorf("%q wasn't taken for a version", version)
		}
	}
	for _, version := range []string{"0.3.1", "0.3.1-staging", "0.3.1-staging.04", "0.3.1-staging.4.1", "0.3.1-beta.4"} {
		if release.IsVersion(version) {
			t.Errorf("%q was taken for a version", version)
		}
	}
	for _, order := range [][2]string{
		{"0.3.1-staging.9", "0.3.1-staging.10"}, {"0.3.1-staging.10", "0.4.1-staging.11"},
	} {
		if !release.IsNewer(order[1], order[0]) || release.IsNewer(order[0], order[1]) {
			t.Errorf("%s isn't newer than %s", order[1], order[0])
		}
	}
}

func TestTheEditionsRefuseEachOthersReleases(t *testing.T) {
	real, err := release.Published()
	if err != nil || len(real.Keys) == 0 {
		t.Fatalf("got %v, %v", real.Keys, err)
	}
	use(t, edition.Staging)
	staging, err := release.Published()
	if err != nil || len(staging.Keys) == 0 {
		t.Fatalf("got %v, %v", staging.Keys, err)
	}
	for _, key := range staging.Keys {
		if slices.ContainsFunc(real.Keys, func(k ed25519.PublicKey) bool { return k.Equal(key) }) {
			t.Fatal("they trust the same key")
		}
	}
	if real.Newest == staging.Newest {
		t.Fatal("they look in the same place")
	}
}
