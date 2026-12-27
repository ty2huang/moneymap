package timezone

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

var icu = windows.NewLazySystemDLL("icu.dll")

// Windows has names of its own for time zones, and its copy of ICU knows which IANA one each is in the computer's country.
func read() string {
	// The first notices a change of the setting, but Windows 10 only has the second.
	for _, function := range []string{"ucal_getHostTimeZone", "ucal_getDefaultTimeZone"} {
		get := icu.NewProc(function)
		if get.Find() != nil {
			continue
		}
		var name [128]uint16
		var status int32 // above 0 is an error
		_, _, _ = get.Call(uintptr(unsafe.Pointer(&name[0])), uintptr(len(name)), uintptr(unsafe.Pointer(&status)))
		if status <= 0 {
			return windows.UTF16ToString(name[:])
		}
	}
	return ""
}
