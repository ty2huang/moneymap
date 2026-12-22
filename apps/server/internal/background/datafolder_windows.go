package background

import (
	"errors"
	"fmt"
	"unsafe"

	"golang.org/x/sys/windows"
)

var errFolderNotOurs = errors.New("another account on this computer made this folder, so what's in it can't be trusted; " +
	"move it somewhere else and install again")

// prepareDataForService needs the service to be installed, because Windows only knows its account then.
func prepareDataForService(dir string) error {
	sid, _, _, err := windows.LookupSID("", account)
	if err != nil {
		return fmt.Errorf("finding the account %s: %w", account, err)
	}
	return prepareData(dir, sid)
}

// prepareData makes the data folder, or takes over one from an earlier install, and limits it to the service,
// administrators and Windows itself. Any account can make folders in ProgramData, and whoever owns one can always open
// it, so it refuses a folder that someone else made first.
func prepareData(dir string, serviceAccount *windows.SID) error {
	// In order: owned by administrators; nothing inherited from ProgramData; then full control for Windows and
	// administrators, and everything but changing rights for the service, here and in everything inside.
	// The format: https://learn.microsoft.com/windows/win32/secauthz/security-descriptor-string-format
	rights, err := windows.SecurityDescriptorFromString(
		"O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1301bf;;;" + serviceAccount.String() + ")")
	if err != nil {
		return err
	}
	path, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return err
	}
	attributes := windows.SecurityAttributes{SecurityDescriptor: rights}
	attributes.Length = uint32(unsafe.Sizeof(attributes))
	err = windows.CreateDirectory(path, &attributes)
	if !errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		return err
	}
	return limitExisting(path, rights)
}

func limitExisting(path *uint16, rights *windows.SECURITY_DESCRIPTOR) error {
	// Checking and changing the same open folder means it can't be swapped in between. Opening a link itself, instead of
	// what it points to, keeps it from passing off someone else's folder as this one.
	folder, err := windows.CreateFile(path, windows.READ_CONTROL|windows.WRITE_DAC|windows.FILE_READ_ATTRIBUTES,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING,
		windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return err
	}
	defer func() { _ = windows.CloseHandle(folder) }()

	var info windows.ByHandleFileInformation
	if err := windows.GetFileInformationByHandle(folder, &info); err != nil {
		return err
	}
	current, err := windows.GetSecurityInfo(folder, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	owner, _, err := current.Owner()
	if err != nil {
		return err
	}
	isFolder := info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0 &&
		info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT == 0
	if !isFolder || !(owner.IsWellKnown(windows.WinBuiltinAdministratorsSid) || owner.IsWellKnown(windows.WinLocalSystemSid)) {
		return errFolderNotOurs
	}
	list, _, err := rights.DACL()
	if err != nil {
		return err
	}
	return windows.SetSecurityInfo(folder, windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, list, nil)
}
