package backup

import "time"

const driveTimeout = 2 * time.Second

// driveCheck finds out if a folder is on the records' drive. A drive that doesn't answer can block it for as long as it
// likes, so only one runs at a time.
type driveCheck struct {
	folder string
	done   chan struct{}
	isSame bool // once done, false for a folder that's known to sync
}

// isOnSameDrive is false if the folder's drive isn't there or doesn't answer soon, because then it's another one.
func (b *Backups) isOnSameDrive(folder string) bool {
	b.mu.Lock()
	check := b.drive
	if check == nil || check.folder != folder {
		check = &driveCheck{folder: folder, done: make(chan struct{})}
		b.drive = check
		go func() {
			isSame, _ := sameDrive(b.dir, folder)
			check.isSame = isSame && !isKnownToSync(folder)
			close(check.done)
			b.mu.Lock()
			defer b.mu.Unlock()
			if b.drive == check {
				b.drive = nil
			}
		}()
	}
	b.mu.Unlock()
	timeout := time.NewTimer(driveTimeout)
	defer timeout.Stop()
	select {
	case <-check.done:
		return check.isSame
	case <-timeout.C:
		return false
	}
}
