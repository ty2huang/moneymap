package control

import "golang.org/x/sys/unix"

func userOf(socket int) (uint32, error) {
	caller, err := unix.GetsockoptUcred(socket, unix.SOL_SOCKET, unix.SO_PEERCRED)
	if err != nil {
		return 0, err
	}
	return caller.Uid, nil
}
