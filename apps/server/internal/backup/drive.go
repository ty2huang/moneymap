package backup

import (
	"context"
	"time"

	"golang.org/x/sync/singleflight"
)

const driveTimeout = 2 * time.Second

// soon does something with a folder, but only waits for it until ctx is done, because a drive that doesn't answer can take
// as long as it likes and can't be cancelled. While that goes on, others with the same key wait for the same answer, so that
// they don't pile up. They get the same value, so nobody may change it.
func soon[T any](ctx context.Context, group *singleflight.Group, key string, do func() (T, error)) (T, error) {
	answer := group.DoChan(key, func() (any, error) { return do() })
	select {
	case got := <-answer:
		return got.Val.(T), got.Err
	case <-ctx.Done():
		var none T
		return none, ctx.Err()
	}
}

// isOnSameDrive is false if the folder's drive isn't there or doesn't answer soon, because then it's another one. It's also
// false for a folder that's known to sync.
func (b *Backups) isOnSameDrive(folder string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), driveTimeout)
	defer cancel()
	isSame, err := soon(ctx, &b.slow, "drive "+folder, func() (bool, error) {
		isSame, err := sameDrive(b.dir, folder)
		return isSame && !isKnownToSync(folder), err
	})
	return err == nil && isSame
}
