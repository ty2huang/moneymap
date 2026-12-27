package timezone

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	kernel = windows.NewLazySystemDLL("kernel32.dll")
	// Windows' copy of https://icu.unicode.org, which knows which IANA zones are in each of Windows' own.
	icu = windows.NewLazySystemDLL("icu.dll")
)

// ICU can also read the setting itself, but on Windows 10 it only does that once.
func read(last string) string { return setting().name(last, country()) }

type zoneSetting struct {
	zone string // what Windows calls it in every language, such as "Eastern Standard Time", or "" if it can't tell
	// "Adjust for daylight saving time automatically" is off, which keeps the computer this many seconds east of UTC.
	isFixed bool
	offset  int
}

func (s zoneSetting) name(last, country string) string {
	name := last
	if inWindows(last) != s.zone {
		name = inIANA(s.zone, country)
	}
	if s.isFixed {
		return withoutDaylightSaving(name, s.offset)
	}
	return name
}

func setting() zoneSetting {
	var info struct {
		windows.Timezoneinformation
		KeyName          [128]uint16
		DaylightDisabled bool
	}
	const invalid = 0xffffffff
	if result, _, _ := kernel.NewProc("GetDynamicTimeZoneInformation").Call(uintptr(unsafe.Pointer(&info))); uint32(result) == invalid {
		return zoneSetting{}
	}
	return zoneSetting{
		zone: windows.UTF16ToString(info.KeyName[:]), isFixed: info.DaylightDisabled, offset: -60 * int(info.Bias+info.StandardBias),
	}
}

// country is a code such as CA, from the settings of the account that this runs as. For a service that can be another
// country than the person's.
func country() string {
	var code [16]uint16
	lookUp := kernel.NewProc("GetUserDefaultGeoName")
	if lookUp.Find() == nil {
		_, _, _ = lookUp.Call(uintptr(unsafe.Pointer(&code[0])), uintptr(len(code)))
	}
	return windows.UTF16ToString(code[:])
}

// inWindows is the zone of Windows that an IANA one is in, or "" if there's none.
func inWindows(iana string) string {
	name, err := windows.UTF16FromString(iana)
	lookUp := icu.NewProc("ucal_getWindowsTimeZoneID")
	if err != nil || lookUp.Find() != nil {
		return ""
	}
	var zone [128]uint16
	var status int32
	_, _, _ = lookUp.Call(uintptr(unsafe.Pointer(&name[0])), uintptr(len(name)-1),
		uintptr(unsafe.Pointer(&zone[0])), uintptr(len(zone)), uintptr(unsafe.Pointer(&status)))
	return answer(zone[:], status)
}

// inIANA is the best known IANA zone in the country, or in the world if the country has none in this zone of Windows.
func inIANA(zone, country string) string {
	name, err := windows.UTF16FromString(zone)
	code, codeErr := windows.ByteSliceFromString(country)
	lookUp := icu.NewProc("ucal_getTimeZoneIDForWindowsID")
	if err != nil || codeErr != nil || lookUp.Find() != nil {
		return ""
	}
	var iana [128]uint16
	var status int32
	_, _, _ = lookUp.Call(uintptr(unsafe.Pointer(&name[0])), uintptr(len(name)-1), uintptr(unsafe.Pointer(&code[0])),
		uintptr(unsafe.Pointer(&iana[0])), uintptr(len(iana)), uintptr(unsafe.Pointer(&status)))
	return answer(iana[:], status)
}

func answer(text []uint16, status int32) string {
	if status > 0 { // ICU's errors are above 0, and its warnings below.
		return ""
	}
	return windows.UTF16ToString(text)
}
