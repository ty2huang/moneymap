package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"google.golang.org/protobuf/encoding/protojson"

	"github.com/ty2huang/moneymap/apps/server/internal/live"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func TestHealth(t *testing.T) {
	res := httptest.NewRecorder()
	get(res, Options{}, "localhost:47821", "/healthz")

	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", res.Code, http.StatusOK)
	}
	var status homev1.ServerStatus
	if err := protojson.Unmarshal(res.Body.Bytes(), &status); err != nil {
		t.Fatalf("body is not a ServerStatus: %v", err)
	}
	if status.Version != Version {
		t.Errorf("version = %q, want %q", status.Version, Version)
	}
}

func get(res *httptest.ResponseRecorder, options Options, host, path string) {
	options.Live = http.NotFoundHandler()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Host = host
	New(options).ServeHTTP(res, req)
}

func TestOnlyAnswersToHomeNetworkAddresses(t *testing.T) {
	for host, want := range map[string]int{
		"localhost:47821":    http.StatusOK,
		"192.168.1.20:47821": http.StatusOK,
		"[::1]:47821":        http.StatusOK,
		"127.0.0.1":          http.StatusOK,
		"evil.example:47821": http.StatusMisdirectedRequest,
		"":                   http.StatusMisdirectedRequest,
	} {
		res := httptest.NewRecorder()
		get(res, Options{}, host, "/healthz")
		if res.Code != want {
			t.Errorf("host %q: status = %d, want %d", host, res.Code, want)
		}
	}
}

func TestMembersAreOnlyListedInLocalMode(t *testing.T) {
	res := httptest.NewRecorder()
	get(res, Options{}, "localhost", "/api/local/members")
	if res.Code != http.StatusNotFound {
		t.Errorf("status = %d, want %d", res.Code, http.StatusNotFound)
	}
	res = httptest.NewRecorder()
	get(res, Options{LocalMembers: []live.LocalMember{{UserID: "u_1", Name: "One", Role: "owner"}}}, "localhost", "/api/local/members")
	if got, want := strings.TrimSpace(res.Body.String()), `[{"userId":"u_1","name":"One","role":"owner"}]`; got != want {
		t.Errorf("got %s, want %s", got, want)
	}
}

func TestServesTheWebApp(t *testing.T) {
	dir := t.TempDir()
	for name, text := range map[string]string{"index.html": "the app", "app.js": "code"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for path, want := range map[string]string{"/": "the app", "/transactions": "the app", "/app.js": "code", "/gone.js": "404 page not found\n"} {
		res := httptest.NewRecorder()
		get(res, Options{WebDir: dir}, "localhost", path)
		if got := res.Body.String(); got != want {
			t.Errorf("%s: got %q, want %q", path, got, want)
		}
	}
}
