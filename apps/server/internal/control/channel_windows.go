package control

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"unsafe"

	"github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
)

const (
	whoMayCall = "only administrators of this computer can control MoneyMap Server"

	// Read and write, without the right to open more ends of the server's pipe, with which a caller could pose as it.
	callerRights = windows.FILE_GENERIC_READ | windows.FILE_GENERIC_WRITE&^windows.FILE_APPEND_DATA
)

const maxPath = 32767 // characters

var procImpersonateNamedPipeClient = windows.NewLazySystemDLL("advapi32.dll").NewProc("ImpersonateNamedPipeClient")

func addressFor(dataDir string) (string, error) {
	dir, err := filepath.Abs(dataDir)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256([]byte(strings.ToLower(dir)))
	return `\\.\pipe\MoneyMap-` + hex.EncodeToString(sum[:8]), nil
}

func listen(address string) (net.Listener, error) {
	self, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return nil, err
	}
	// Everyone signed in to this computer can connect, and checkCaller sends most away. This list can't tell who is an
	// administrator, because Windows hides that from it for programs that aren't elevated.
	// The format: https://learn.microsoft.com/windows/win32/secauthz/security-descriptor-string-format
	rights := fmt.Sprintf("D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GA;;;%s)(A;;%#x;;;AU)", self.User.Sid, uint32(callerRights))
	listener, err := winio.ListenPipe(address, &winio.PipeConfig{SecurityDescriptor: rights})
	if errors.Is(err, windows.ERROR_ACCESS_DENIED) || errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		return nil, fmt.Errorf("another MoneyMap Server is using this data folder: %w", err)
	}
	return listener, err
}

func dial(ctx context.Context, address string) (net.Conn, error) {
	conn, err := winio.DialPipeAccessImpLevel(ctx, address, uint32(callerRights), winio.PipeImpLevelIdentification)
	if err != nil {
		return nil, err
	}
	if err := checkServer(conn); err != nil {
		return nil, errors.Join(err, conn.Close())
	}
	return conn, nil
}

func isNothingThere(err error) bool { return errors.Is(err, windows.ERROR_FILE_NOT_FOUND) }

func handleOf(conn net.Conn) windows.Handle {
	return windows.Handle(conn.(interface{ Fd() uintptr }).Fd())
}

// checkServer keeps another account from posing as the server while it isn't running.
func checkServer(conn net.Conn) error {
	security, err := windows.GetSecurityInfo(handleOf(conn), windows.SE_KERNEL_OBJECT, windows.OWNER_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	owner, _, err := security.Owner()
	if err != nil {
		return err
	}
	self, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return err
	}
	if owner.Equals(self.User.Sid) || owner.IsWellKnown(windows.WinBuiltinAdministratorsSid) || owner.IsWellKnown(windows.WinLocalSystemSid) {
		return nil
	}
	if account, err := background.ServiceAccount(); err == nil && owner.Equals(account) {
		return nil
	}
	return fmt.Errorf("another account (%s) is posing as MoneyMap Server", owner)
}

// checkCaller needs something to have been read from conn, or Windows won't say who is calling.
func checkCaller(conn net.Conn) error {
	caller, err := callerToken(conn)
	if err != nil {
		return err
	}
	defer func() { _ = caller.Close() }()
	user, err := caller.GetTokenUser()
	if err != nil {
		return err
	}
	self, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return err
	}
	if user.User.Sid.Equals(self.User.Sid) || user.User.Sid.IsWellKnown(windows.WinLocalSystemSid) {
		return nil
	}
	groups, err := caller.GetTokenGroups()
	if err != nil {
		return err
	}
	for _, group := range groups.AllGroups() {
		// Without elevation, an administrator still has this group, but only for denying them things.
		if group.Sid.IsWellKnown(windows.WinBuiltinAdministratorsSid) {
			return nil
		}
	}
	return fmt.Errorf("called by %s", user.User.Sid)
}

func callerToken(conn net.Conn) (token windows.Token, err error) {
	runtime.LockOSThread()
	if ok, _, err := procImpersonateNamedPipeClient.Call(uintptr(handleOf(conn))); ok == 0 {
		runtime.UnlockOSThread()
		return 0, fmt.Errorf("finding out who is calling: %w", err)
	}
	err = windows.OpenThreadToken(windows.CurrentThread(), windows.TOKEN_QUERY, true, &token)
	if revertErr := windows.RevertToSelf(); revertErr != nil {
		// The thread is still the caller, so it stays locked, and Go ends it with this goroutine.
		return 0, errors.Join(err, revertErr)
	}
	runtime.UnlockOSThread()
	return token, err
}

// networkPath turns a path on a drive letter that stands for a network folder into the network folder's own path, because
// each account has its own such letters.
func networkPath(path string) string {
	drive := filepath.VolumeName(path)
	if len(drive) != 2 {
		return path
	}
	letter, err := windows.UTF16PtrFromString(drive)
	if err != nil {
		return path
	}
	remote := make([]uint16, maxPath)
	size := uint32(len(remote))
	if code, _, _ := procWNetGetConnection.Call(
		uintptr(unsafe.Pointer(letter)), uintptr(unsafe.Pointer(&remote[0])), uintptr(unsafe.Pointer(&size)),
	); code != 0 {
		return path
	}
	return filepath.Join(windows.UTF16ToString(remote), path[len(drive):])
}

var procWNetGetConnection = windows.NewLazySystemDLL("mpr.dll").NewProc("WNetGetConnectionW")

// giveAccess lets the service change what's in a folder, or read a file.
func giveAccess(path string) error {
	service, err := background.ServiceAccount()
	if err != nil {
		return err
	}
	current, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	list, _, err := current.DACL()
	if err != nil {
		return err
	}
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	access := windows.EXPLICIT_ACCESS{
		AccessPermissions: windows.GENERIC_READ,
		AccessMode:        windows.GRANT_ACCESS,
		Trustee: windows.TRUSTEE{
			TrusteeForm: windows.TRUSTEE_IS_SID, TrusteeType: windows.TRUSTEE_IS_USER, TrusteeValue: windows.TrusteeValueFromSID(service),
		},
	}
	if info.IsDir() {
		access.AccessPermissions = windows.GENERIC_READ | windows.GENERIC_WRITE | windows.GENERIC_EXECUTE | windows.DELETE
		access.Inheritance = windows.SUB_CONTAINERS_AND_OBJECTS_INHERIT
	}
	merged, err := windows.ACLFromEntries([]windows.EXPLICIT_ACCESS{access}, list)
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION, nil, nil, merged, nil)
}
