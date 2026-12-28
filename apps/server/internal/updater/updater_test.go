package updater

import (
	"archive/tar"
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
	testPackage   = "server.pkg"
	firstRequest  = "20d9b470-5178-42fa-a796-1c07e1a3aa56"
	secondRequest = "38ace9e9-27c7-404a-b7f2-2a0eb6014044"
	oldVersion    = "1.0.0"
	newVersion    = "1.1.0"
)

// computer stands in for one with a server. A package's contents are the version that it installs.
type computer struct {
	*Updater
	releases  *releasetest.Releases
	inbox     string
	downloads string

	mu        sync.Mutex
	running   string
	program   string
	installed []string
	// broken versions are installed without working, and refused ones can't be installed at all.
	broken, refused map[string]bool
}

func newComputer(t *testing.T) *computer {
	t.Helper()
	data := t.TempDir()
	c := &computer{
		releases: releasetest.New(t), inbox: filepath.Join(data, "update"), running: oldVersion, program: oldVersion,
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
		Installed: func(context.Context) (string, error) {
			c.mu.Lock()
			defer c.mu.Unlock()
			return c.program, nil
		},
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
	c.running, c.program = version, version
	if c.broken[version] {
		c.running = ""
	}
	return nil
}

func (c *computer) fill(t *testing.T, id, newer, old string) {
	t.Helper()
	dir, err := Downloads(t.Context(), c.inbox, testPackage)
	if err != nil {
		t.Fatal(err)
	}
	c.downloads = dir
	for folder, version := range map[string]string{NewFolder: newer, OldFolder: old} {
		found, err := c.releases.Version(t.Context(), version)
		if err != nil {
			t.Fatal(err)
		}
		if err := found.Download(t.Context(), testPackage, filepath.Join(dir, folder)); err != nil {
			t.Fatal(err)
		}
	}
	if err := Ask(t.Context(), dir, id); err != nil {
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

	c.fill(t, firstRequest, newVersion, oldVersion)
	if hasWork, err := c.HasWork(); err != nil || !hasWork {
		t.Fatalf("got %v, %v", hasWork, err)
	}
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	if state := c.expect(t, newVersion, Updated, newVersion); state.RequestID != firstRequest || state.From != oldVersion || state.To != newVersion {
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
		c.fill(t, firstRequest, newVersion, oldVersion)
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
		c.fill(t, firstRequest, newVersion, oldVersion)
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.expect(t, oldVersion, Failed, newVersion)
	})
	t.Run("it can't be installed completely", func(t *testing.T) {
		c := newComputer(t)
		c.Install = func(ctx context.Context, path string) error {
			err := c.install(ctx, path)
			if c.program == newVersion {
				c.running = oldVersion
				return errors.New("the installer failed")
			}
			return err
		}
		c.fill(t, firstRequest, newVersion, oldVersion)
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.expect(t, oldVersion, Failed, newVersion, oldVersion)
	})
	t.Run("the old one doesn't either, until the computer restarts", func(t *testing.T) {
		c := newComputer(t)
		c.broken[newVersion], c.refused[oldVersion] = true, true
		c.fill(t, firstRequest, newVersion, oldVersion)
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
	cutOff := func(t *testing.T, c *computer) {
		t.Helper()
		ctx, cancel := context.WithCancel(t.Context())
		c.Install = func(ctx context.Context, _ string) error {
			cancel()
			return ctx.Err()
		}
		if err := c.Run(ctx); err == nil {
			t.Fatal("it wasn't cut off")
		}
		c.Install = c.install
	}
	for name, running := range map[string]string{
		"before anything changed": oldVersion, "once the new version was there": newVersion, "with nothing that works": "",
	} {
		t.Run(name, func(t *testing.T) {
			c := newComputer(t)
			c.fill(t, firstRequest, newVersion, oldVersion)
			cutOff(t, c)
			c.expect(t, oldVersion, Installing)
			c.running = running
			if err := c.Run(t.Context()); err != nil {
				t.Fatal(err)
			}
			c.expect(t, newVersion, Updated, newVersion)
		})
	}
	t.Run("again and again", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, firstRequest, newVersion, oldVersion)
		for range mostStarts {
			cutOff(t, c)
		}
		if err := c.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.expect(t, oldVersion, Failed, oldVersion)
	})
}

func TestAStateThatCannotBeRead(t *testing.T) {
	c := newComputer(t)
	if err := errors.Join(os.MkdirAll(c.Dir, 0o755), os.WriteFile(statePath(c.Dir), []byte("{"), 0o600)); err != nil {
		t.Fatal(err)
	}
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	c.expect(t, oldVersion, "")
}

func TestARequestDuringAnUpdate(t *testing.T) {
	const newest = "1.2.0"
	c := newComputer(t)
	c.releases.Publish(t, newest, testPackage, newest)
	c.fill(t, firstRequest, newVersion, oldVersion)
	c.Install = func(ctx context.Context, path string) error {
		if c.program == oldVersion {
			c.fill(t, secondRequest, newest, newVersion)
		}
		return c.install(ctx, path)
	}
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	if state := c.expect(t, newest, Updated, newVersion, newest); state.RequestID != secondRequest || state.From != newVersion {
		t.Fatalf("got %+v", state)
	}
}

func TestCleaningTheInbox(t *testing.T) {
	c := newComputer(t)
	c.fill(t, firstRequest, newVersion, oldVersion)
	for _, last := range []struct {
		requestID string
		isKept    bool
	}{{"none", true}, {firstRequest, false}} {
		if err := Clean(t.Context(), c.inbox, State{RequestID: last.requestID}); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(c.inbox); (err == nil) != last.isKept {
			t.Fatalf("after request %q: %v", last.requestID, err)
		}
	}
}

func TestDownloadsKeepPersonalCopiesOfTheSameFiles(t *testing.T) {
	c := newComputer(t)
	for _, name := range downloadFiles(testPackage) {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(c.inbox, name)), 0o700); err != nil {
			t.Fatal(err)
		}
		releasetest.Write(t, filepath.Join(c.inbox, name), "my copy")
	}
	if err := Clean(t.Context(), c.inbox, State{Package: testPackage}); err != nil {
		t.Fatal(err)
	}
	c.fill(t, firstRequest, newVersion, oldVersion)
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	last := c.expect(t, newVersion, Updated, newVersion)
	if err := Clean(t.Context(), c.inbox, last); err != nil {
		t.Fatal(err)
	}
	for _, name := range downloadFiles(testPackage) {
		if data, err := os.ReadFile(filepath.Join(c.inbox, name)); err != nil || string(data) != "my copy" {
			t.Errorf("%s: %q, %v", name, data, err)
		}
	}
}

func TestUnrecognizedRequestIsNeverReplaced(t *testing.T) {
	c := newComputer(t)
	if err := os.Mkdir(c.inbox, 0o700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(c.inbox, requestName)
	const contents = `{"id":"invoice","notes":"mine"}`
	releasetest.Write(t, file, contents)
	if pending, err := c.HasWork(); err != nil || pending {
		t.Fatalf("unexpected update: %v, %v", pending, err)
	}
	if err := Discard(c.Dir, c.inbox); err != nil {
		t.Fatal(err)
	}
	c.fill(t, firstRequest, newVersion, oldVersion)
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	c.expect(t, newVersion, Updated, newVersion)
	if err := Discard(c.Dir, c.inbox); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(file); err != nil || string(data) != contents {
		t.Errorf("request: %q, %v", data, err)
	}
}

func TestCleanupAfterChangingInstaller(t *testing.T) {
	for _, legacy := range []bool{false, true} {
		c := newComputer(t)
		c.fill(t, firstRequest, newVersion, oldVersion)
		last := State{RequestID: firstRequest, Package: testPackage}
		if legacy {
			for _, name := range []string{NewFolder, OldFolder, requestName} {
				if err := os.Rename(filepath.Join(c.downloads, name), filepath.Join(c.inbox, name)); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.RemoveAll(c.downloads); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(c.Dir, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := last.save(t.Context(), c.Dir); err != nil {
				t.Fatal(err)
			}
			locked := filepath.Join(c.inbox, OldFolder, testPackage)
			if err := os.Rename(locked, locked+".saved"); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(locked, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := Discard(c.Dir, c.inbox); err == nil {
				t.Fatal("cleanup succeeded with a directory in place of an installer")
			}
			if id, err := requestID(c.inbox); err != nil || id != last.RequestID {
				t.Fatalf("lost the request needed to retry: %q, %v", id, err)
			}
			if err := os.Remove(locked); err != nil {
				t.Fatal(err)
			}
			if err := os.Rename(locked+".saved", locked); err != nil {
				t.Fatal(err)
			}
			if err := Discard(c.Dir, c.inbox); err != nil {
				t.Fatal(err)
			}
		} else {
			if err := Discard(c.Dir, c.inbox); err != nil {
				t.Fatal(err)
			}
			last = State{Package: "another.deb"}
		}
		if err := Clean(t.Context(), c.inbox, last); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(c.inbox); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("legacy %v: still there: %v", legacy, err)
		}
	}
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
		c.fill(t, firstRequest, newVersion, oldVersion)
		releasetest.Write(t, filepath.Join(c.downloads, NewFolder, testPackage), "9.9.9")
		refuse(t, c)
	})
	t.Run("a way back that was swapped", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, firstRequest, newVersion, oldVersion)
		releasetest.Write(t, filepath.Join(c.downloads, OldFolder, testPackage), "9.9.9")
		refuse(t, c)
	})
	t.Run("a release that others signed", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, firstRequest, newVersion, oldVersion)
		c.releases.Sign(t, newVersion, filepath.Join(c.downloads, NewFolder), releasetest.New(t).Key)
		refuse(t, c)
	})
	t.Run("an older version", func(t *testing.T) {
		c := newComputer(t)
		c.releases.Publish(t, "0.9.0", testPackage, "0.9.0")
		c.fill(t, firstRequest, "0.9.0", oldVersion)
		refuse(t, c)
	})
	t.Run("another version to go back to", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, firstRequest, newVersion, newVersion)
		refuse(t, c)
	})
	t.Run("a link to somewhere else", func(t *testing.T) {
		c := newComputer(t)
		c.fill(t, firstRequest, newVersion, oldVersion)
		file := filepath.Join(c.downloads, NewFolder, testPackage)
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
	c.fill(t, firstRequest, newVersion, oldVersion)
	var sent bytes.Buffer
	if err := Send(&sent, c.inbox, testPackage); err != nil {
		t.Fatal(err)
	}
	if err := c.Receive(t.Context(), &sent); err != nil {
		t.Fatal(err)
	}
	if err := c.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	c.expect(t, newVersion, Updated, newVersion)
}

func TestReceivingOnlyTakesWhatMoneyMapSigned(t *testing.T) {
	refuse := func(t *testing.T, c *computer, sent *bytes.Buffer) {
		t.Helper()
		if err := c.Receive(t.Context(), sent); err == nil {
			t.Fatal("it was accepted")
		}
		if _, err := os.Stat(filepath.Join(c.inbox, NewFolder, testPackage)); err == nil {
			t.Fatal("it kept the package")
		}
	}
	t.Run("nothing", func(t *testing.T) { refuse(t, newComputer(t), &bytes.Buffer{}) })
	t.Run("another file", func(t *testing.T) {
		var sent bytes.Buffer
		w := tar.NewWriter(&sent)
		if err := w.WriteHeader(&tar.Header{Name: "../state.json", Mode: 0o600}); err != nil {
			t.Fatal(err)
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		refuse(t, newComputer(t), &sent)
	})
	for name, change := range map[string]func(t *testing.T, c *computer){
		"a bigger package": func(t *testing.T, c *computer) {
			releasetest.Write(t, filepath.Join(c.downloads, NewFolder, testPackage), newVersion+" and more")
		},
		"a release that others signed": func(t *testing.T, c *computer) {
			c.releases.Sign(t, newVersion, filepath.Join(c.downloads, NewFolder), releasetest.New(t).Key)
		},
	} {
		t.Run(name, func(t *testing.T) {
			c := newComputer(t)
			c.fill(t, firstRequest, newVersion, oldVersion)
			change(t, c)
			var sent bytes.Buffer
			if err := Send(&sent, c.inbox, testPackage); err != nil {
				t.Fatal(err)
			}
			refuse(t, c, &sent)
		})
	}
}
