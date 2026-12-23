package background

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

const everyone = "*S-1-1-0"

// The tests give the service's rights to a built-in account, because the service's own exists only once installed.
func testAccount(t *testing.T) *windows.SID {
	t.Helper()
	if !windows.GetCurrentProcessToken().IsElevated() {
		if os.Getenv("CI") != "" {
			t.Fatal("needs administrator rights, which GitHub's Windows computers should have")
		}
		t.Skip("needs administrator rights")
	}
	sid, err := windows.CreateWellKnownSid(windows.WinLocalServiceSid)
	if err != nil {
		t.Fatal(err)
	}
	return sid
}

func rightsOf(t *testing.T, path string) string {
	t.Helper()
	rights, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT,
		windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	return rights.String()
}

func setOwner(t *testing.T, path string, owner *windows.SID) {
	t.Helper()
	if err := windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION, owner, nil, nil, nil); err != nil {
		t.Fatal(err)
	}
}

func checkLimited(t *testing.T, dir string) {
	t.Helper()
	got := rightsOf(t, dir)
	if !strings.HasPrefix(got, "O:BA") || !strings.Contains(got, "D:P") || strings.Count(got, "(") != 3 {
		t.Errorf("rights = %s, want administrators as owner and only three accounts let in", got)
	}
}

func TestNewDataFolderIsLimited(t *testing.T) {
	account, dir := testAccount(t), filepath.Join(t.TempDir(), "data")
	if err := prepareData(dir, account); err != nil {
		t.Fatal(err)
	}
	checkLimited(t, dir)
}

func TestInstallingAgainLimitsWhatIsAlreadyThere(t *testing.T) {
	account, dir := testAccount(t), filepath.Join(t.TempDir(), "data")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "household.db")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	administrators, err := windows.CreateWellKnownSid(windows.WinBuiltinAdministratorsSid)
	if err != nil {
		t.Fatal(err)
	}
	setOwner(t, dir, administrators)
	if out, err := exec.Command("icacls", file, "/grant", everyone+":R").CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	if err := prepareData(dir, account); err != nil {
		t.Fatal(err)
	}
	checkLimited(t, dir)
	if got := rightsOf(t, file); !strings.HasPrefix(got, "O:BA") || strings.Count(got, "(") != 3 || strings.Count(got, ";ID;") != 3 {
		t.Errorf("rights of a file inside = %s, want only the folder's three", got)
	}
}

func TestRefusesAFolderSomeoneElseMade(t *testing.T) {
	account, dir := testAccount(t), filepath.Join(t.TempDir(), "data")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	me, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	setOwner(t, dir, me.User.Sid)
	before := rightsOf(t, dir)
	if err := prepareData(dir, account); !errors.Is(err, errFolderNotOurs) {
		t.Errorf("err = %v, want %v", err, errFolderNotOurs)
	}
	if after := rightsOf(t, dir); after != before {
		t.Errorf("changed the rights from %s to %s", before, after)
	}
}

func makeLink(t *testing.T, link, target string) {
	t.Helper()
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, target).CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
}

func TestRefusesALinkInTheFolder(t *testing.T) {
	account, dir, target := testAccount(t), filepath.Join(t.TempDir(), "data"), t.TempDir()
	if err := prepareData(dir, account); err != nil {
		t.Fatal(err)
	}
	makeLink(t, filepath.Join(dir, "logs"), target)
	before := rightsOf(t, target)
	if err := prepareData(dir, account); !errors.Is(err, errFolderNotOurs) {
		t.Errorf("err = %v, want %v", err, errFolderNotOurs)
	}
	if after := rightsOf(t, target); after != before {
		t.Errorf("changed the rights of the link's target from %s to %s", before, after)
	}
}

func TestRefusesALinkToAnotherFolder(t *testing.T) {
	account, parent := testAccount(t), t.TempDir()
	target, link := filepath.Join(parent, "target"), filepath.Join(parent, "data")
	if err := prepareData(target, account); err != nil {
		t.Fatal(err)
	}
	makeLink(t, link, target)
	if err := prepareData(link, account); !errors.Is(err, errFolderNotOurs) {
		t.Errorf("err = %v, want %v", err, errFolderNotOurs)
	}
}
