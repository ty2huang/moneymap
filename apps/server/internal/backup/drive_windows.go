package backup

import (
	"errors"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Folders on Windows can't have pipes in them.
const dontWait = 0

func isDiskFull(err error) bool {
	return errors.Is(err, windows.ERROR_DISK_FULL) || errors.Is(err, windows.ERROR_HANDLE_DISK_FULL) ||
		errors.Is(err, windows.ERROR_DISK_QUOTA_EXCEEDED)
}

// isUnreachable is for a drive or network folder that's gone.
func isUnreachable(err error) bool {
	for _, gone := range []error{
		windows.ERROR_NOT_READY, windows.ERROR_DEV_NOT_EXIST, windows.ERROR_NO_SUCH_DEVICE, windows.ERROR_DEVICE_NOT_CONNECTED,
		windows.ERROR_BAD_NETPATH, windows.ERROR_BAD_NET_NAME, windows.ERROR_NETNAME_DELETED, windows.ERROR_UNEXP_NET_ERR,
		windows.ERROR_NETWORK_UNREACHABLE, windows.ERROR_HOST_UNREACHABLE, windows.ERROR_SEM_TIMEOUT,
	} {
		if errors.Is(err, gone) {
			return true
		}
	}
	return false
}

func sameDrive(a, b string) (bool, error) {
	first, err := volumeOf(a)
	if err != nil {
		return false, err
	}
	second, err := volumeOf(b)
	return first == second, err
}

func volumeOf(path string) (serial uint32, err error) {
	folder, err := openFolder(path)
	if err != nil {
		return 0, err
	}
	defer func() { _ = windows.CloseHandle(folder) }()
	var info windows.ByHandleFileInformation
	if err := windows.GetFileInformationByHandle(folder, &info); err != nil {
		return 0, err
	}
	return info.VolumeSerialNumber, nil
}

var getSyncRootInfo = windows.NewLazySystemDLL("cldapi.dll").NewProc("CfGetSyncRootInfoByHandle")

// isKnownToSync asks Windows if a cloud storage app, such as OneDrive or Dropbox, keeps the folder in sync. Some don't
// tell Windows, such as Google Drive when it mirrors files.
// https://learn.microsoft.com/windows/win32/api/cfapi/nf-cfapi-cfgetsyncrootinfobyhandle
func isKnownToSync(path string) bool {
	if getSyncRootInfo.Find() != nil {
		return false
	}
	folder, err := openFolder(path)
	if err != nil {
		return false
	}
	defer func() { _ = windows.CloseHandle(folder) }()
	const basicInfo = 0
	var syncRootID int64
	// It fails for a folder that isn't in a synced one.
	result, _, _ := getSyncRootInfo.Call(uintptr(folder), basicInfo, uintptr(unsafe.Pointer(&syncRootID)),
		unsafe.Sizeof(syncRootID), 0)
	return result == 0
}

func openFolder(path string) (windows.Handle, error) {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return 0, err
	}
	return windows.CreateFile(name, windows.FILE_READ_ATTRIBUTES,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING,
		windows.FILE_FLAG_BACKUP_SEMANTICS, 0)
}
