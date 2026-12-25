package control

import "golang.org/x/sys/unix"

func userOf(socket int) (uint32, error) {
	caller, err := unix.GetsockoptXucred(socket, unix.SOL_LOCAL, unix.LOCAL_PEERCRED)
	if err != nil {
		return 0, err
	}
	return caller.Uid, nil
}
