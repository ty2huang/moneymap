package backup

import (
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// syncFolder registers the folder with Windows, as OneDrive does with its own.
// https://learn.microsoft.com/windows/win32/api/cfapi/nf-cfapi-cfregistersyncroot
func syncFolder(t *testing.T, folder string) {
	t.Helper()
	text := func(s string) *uint16 {
		p, err := windows.UTF16PtrFromString(s)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	registration := struct {
		size               uint32
		name, version      *uint16
		rootIdentity       uintptr
		rootIdentityLength uint32
		fileIdentity       uintptr
		fileIdentityLength uint32
		provider           windows.GUID
	}{name: text("MoneyMap test"), version: text("1")}
	registration.size = uint32(unsafe.Sizeof(registration))
	// With these, Windows never asks the app that syncs for a file, and there's none here.
	const alwaysFull = 3
	policies := struct {
		size                           uint32
		hydration, hydrationModifier   uint16
		population, populationModifier uint16
		inSync, hardLink, placeholders uint32
	}{hydration: alwaysFull, population: alwaysFull}
	policies.size = uint32(unsafe.Sizeof(policies))

	cloud := windows.NewLazySystemDLL("cldapi.dll")
	path := text(folder)
	result, _, _ := cloud.NewProc("CfRegisterSyncRoot").Call(uintptr(unsafe.Pointer(path)),
		uintptr(unsafe.Pointer(&registration)), uintptr(unsafe.Pointer(&policies)), 0)
	if result != 0 {
		t.Fatalf("CfRegisterSyncRoot: %#x", uint32(result))
	}
	t.Cleanup(func() {
		result, _, _ := cloud.NewProc("CfUnregisterSyncRoot").Call(uintptr(unsafe.Pointer(path)))
		if result != 0 {
			t.Errorf("CfUnregisterSyncRoot: %#x", uint32(result))
		}
	})
}
