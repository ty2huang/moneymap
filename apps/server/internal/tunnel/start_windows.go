package tunnel

import (
	"errors"
	"os/exec"
	"unsafe"

	"golang.org/x/sys/windows"
)

// startTied starts a program that ends when this one does, even after a crash. Call release from the same goroutine
// once the program has exited.
//
// Windows can only ask a program to stop through a console, which a service doesn't have, so stopping it cuts off open
// requests.
func startTied(cmd *exec.Cmd) (release func(), err error) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return nil, err
	}
	release = func() { _ = windows.CloseHandle(job) }
	limits := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{
		BasicLimitInformation: windows.JOBOBJECT_BASIC_LIMIT_INFORMATION{
			LimitFlags: windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
		},
	}
	if _, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); err != nil {
		release()
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		release()
		return nil, err
	}
	var assignErr error
	err = cmd.Process.WithHandle(func(process uintptr) {
		assignErr = windows.AssignProcessToJobObject(job, windows.Handle(process))
	})
	if err := errors.Join(err, assignErr); err != nil {
		err = errors.Join(err, cmd.Process.Kill())
		_ = cmd.Wait()
		release()
		return nil, err
	}
	return release, nil
}
