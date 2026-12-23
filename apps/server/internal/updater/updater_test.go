package updater

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/release/releasetest"
)

const (
	testPackage = "server.pkg"
	oldVersion  = "1.0.0"
	newVersion  = "1.1.0"
)

// computer stands in for one with a server. A package's contents are the version that it installs.
type computer struct {
	*Updater
	releases *releasetest.Releases
	inbox    string

	mu        sync.Mutex
	running   string
	installed []string
	// broken versions are installed without working, and refused ones can't be installed at all.
	broken, refused map[string]bool
}

func newComputer(t *testing.T) *computer {
	t.Helper()
	data := t.TempDir()
	c := &computer{
		releases: releasetest.New(t), inbox: filepath.Join(data, "update"), running: oldVersion,
		broken: map[string]bool{}, refused: map[string]bool{},
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		c.mu.Lock()
		defer c.mu.Unlock()
		if c.running == "" {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		_, _ = fmt.Fprintf(w, `{"version":%q}`, c.running)
	}))
	t.Cleanup(server.Close)
	c.Updater = New(Updater{
		Dir: filepath.Join(t.TempDir(), "updater"), Inbox: Inbox{Root: data, Path: "update"}, Keys: c.releases.Keys,
		Version: oldVersion, Package: testPackage, Install: c.install, Health: server.URL,
	})
	c.timing = timing{start: 300 * time.Millisecond, steady: 50 * time.Millisecond, poll: 5 * time.Millisecond, retry: time.Millisecond}
	c.releases.Publish(t, oldVersion, testPackage, oldVersion)
	c.releases.Publish(t, newVersion, testPackage, newVersion)
	return c
}

func (c *computer) install(_ context.Context, path string) error {
	contents, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	version := string(contents)
	c.mu.Lock()
	defer c.mu.Unlock()
	c.installed = append(c.installed, version)
	if c.refused[version] {
		return errors.New("the installer failed")
	}
	c.running = version
	if c.broken[version] {
		c.running = ""
	}
	return nil
}

func (c *computer) fill(t *testing.T, id, newer, old string) {
	t.Helper()
	for folder, version := range map[string]string{NewFolder: newer, OldFolder: old} {
		found, err := c.releases.Version(t.Context(), version)
		if err != nil {
			t.Fatal(err)
		}
		if err := found.Download(t.Context(), testPackage, filepath.Join(c.inbox, folder)); err != nil {
			t.Fatal(err)
		}
	}
	if err := Ask(t.Context(), c.inbox, id); err != nil {
		t.Fatal(err)
	}
}

func (c *computer) expect(t *testing.T, running string, phase Phase, installed ...string) State {
	t.Helper()
	state, err := ReadState(c.Dir)
	if err != nil {
		t.Fatal(err)
	}
	if c.running != running || state.Phase != phase || fmt.Sprint(c.installed) != fmt.Sprint(installed) {
		t.Fatalf("%q is running after installing %v, and the state is %+v", c.running, c.installed, state)
	}
	return state
}

func TestAnUpdate(t *testing.T) {
	c := newComputer(t)
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	c.expect(t, oldVersion, "")

	c.fill(t, "one", newVersion, oldVersion)
	if hasWork, err := c.HasWork(); err != nil || !hasWork {
		t.Fatalf("got %v, %v", hasWork, err)
	}
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	if state := c.expect(t, newVersion, Updated, newVersion); state.RequestID != "one" || state.From != oldVersion || state.To != newVersion {
		t.Fatalf("got %+v", state)
	}

	// It runs again whenever the computer starts, and the inbox may still be there.
	if hasWork, err := c.HasWork(); err != nil || hasWork {
		t.Fatalf("got %v, %v", hasWork, err)
	}
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	c.expect(t, newVersion, Updated, newVersion)
}

func TestGoingBackWhenTheNewVersionDoesNotWork(t *testing.T) {
	t.Run("it doesn't answer", func(t *testing.T) {
		c := newComputer(t)
		c.broken[newVersion] = true
		c.fill(t, "one", newVersion, oldVersion)
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		if state := c.expect(t, oldVersion, Failed, newVersion, oldVersion); state.Problem == "" {
			t.Fatal("it doesn't say why")
		}
	})
	t.Run("it can't be installed", func(t *testing.T) {
		c := newComputer(t)
		c.refused[newVersion] = true
		c.fill(t, "one", newVersion, oldVersion)
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.expect(t, oldVersion, Failed, newVersion, oldVersion)
	})
	t.Run("the old one doesn't either, until the computer restarts", func(t *testing.T) {
		c := newComputer(t)
		c.broken[newVersion], c.refused[oldVersion] = true, true
		c.fill(t, "one", newVersion, oldVersion)
		if err := c.Run(t.Context()); err == nil {
			t.Fatal("it reported no problem")
		}
		c.expect(t, "", GoingBack, newVersion, oldVersion, oldVersion, oldVersion)
		c.refused[oldVersion] = false
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.expect(t, oldVersion, Failed, newVersion, oldVersion, oldVersion, oldVersion, oldVersion)
	})
}

func TestFinishingAnUpdateThatWasCutOff(t *testing.T) {
	cutOff := func(t *testing.T) *computer {
		c := newComputer(t)
		c.fill(t, "one", newVersion, oldVersion)
		ctx, cancel := context.WithCancel(t.Context())
		c.Install = func(ctx context.Context, _ string) error {
			cancel()
			return ctx.Err()
		}
		if err := c.Run(ctx); err == nil {
			t.Fatal("it wasn't cut off")
		}
		c.Install = c.install
		return c
	}
	t.Run("before anything changed", func(t *testing.T) {
		c := cutOff(t)
		c.expect(t, oldVersion, Installing)
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.expect(t, oldVersion, Failed)
	})
	t.Run("once the new version was there", func(t *testing.T) {
		c := cutOff(t)
		c.running = newVersion
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.expect(t, newVersion, Updated)
	})
	t.Run("with nothing that works", func(t *testing.T) {
		c := cutOff(t)
		c.running = ""
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.expect(t, oldVersion, Failed, oldVersion)
	})
}

func TestTheUpdaterDoesNotTrustTheInbox(t *testing.T) {
	refuse := func(t *testing.T, c *computer) {
		t.Helper()
		if err := c.Run(t.Context()); err == nil {
			t.Fatal("it reported no problem")
		}
		c.expect(t, oldVersion, Failed)
	}
	t.Run("a package that was swapped", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, "one", newVersion, oldVersion)
		releasetest.Write(t, filepath.Join(c.inbox, NewFolder, testPackage), "9.9.9")
		refuse(t, c)
	})
	t.Run("a way back that was swapped", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, "one", newVersion, oldVersion)
		releasetest.Write(t, filepath.Join(c.inbox, OldFolder, testPackage), "9.9.9")
		refuse(t, c)
	})
	t.Run("a release that others signed", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, "one", newVersion, oldVersion)
		c.releases.Sign(t, newVersion, filepath.Join(c.inbox, NewFolder), releasetest.New(t).Key)
		refuse(t, c)
	})
	t.Run("an older version", func(t *testing.T) {
		c := newComputer(t)
		c.releases.Publish(t, "0.9.0", testPackage, "0.9.0")
		c.fill(t, "one", "0.9.0", oldVersion)
		refuse(t, c)
	})
	t.Run("another version to go back to", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, "one", newVersion, newVersion)
		refuse(t, c)
	})
	t.Run("a link to somewhere else", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, "one", newVersion, oldVersion)
		file := filepath.Join(c.inbox, NewFolder, testPackage)
		elsewhere := filepath.Join(t.TempDir(), "file")
		if err := os.Rename(file, elsewhere); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(elsewhere, file); err != nil {
			t.Skip("this account can't make links:", err)
		}
		refuse(t, c)
	})
}

func TestSendingAnInbox(t *testing.T) {
	c := newComputer(t)
	c.fill(t, "one", newVersion, oldVersion)
	var sent bytes.Buffer
	if err := Send(&sent, c.inbox); err != nil {
		t.Fatal(err)
	}
	if err := Receive(t.Context(), &sent, c.inbox); err != nil {
		t.Fatal(err)
	}
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	c.expect(t, newVersion, Updated, newVersion)
}

func TestReceivingOnlyTakesAnInbox(t *testing.T) {
	for _, name := range []string{"other.txt", "new/deeper/file", "new-one/file", "state.json"} {
		t.Run(name, func(t *testing.T) {
			from := t.TempDir()
			if err := os.MkdirAll(filepath.Join(from, filepath.Dir(name)), 0o700); err != nil {
				t.Fatal(err)
			}
			releasetest.Write(t, filepath.Join(from, name), "x")
			var sent bytes.Buffer
			if err := Send(&sent, from); err != nil {
				t.Fatal(err)
			}
			if err := Receive(t.Context(), &sent, filepath.Join(t.TempDir(), "update")); err == nil {
				t.Fatal("it was accepted")
			}
		})
	}
}
