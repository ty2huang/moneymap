package background

import "testing"

func TestAServerThatAPersonStoppedIsNotDown(t *testing.T) {
	for shown, want := range map[string]State{
		"Result=success\nLoadState=loaded\nActiveState=inactive\n":     Stopped,
		"Result=success\nLoadState=loaded\nActiveState=deactivating\n": Stopping,
		"Result=success\nLoadState=not-found\nActiveState=inactive\n":  NotInstalled,
		"Result=exit-code\nLoadState=loaded\nActiveState=activating\n": Down,
		"Result=exit-code\nLoadState=loaded\nActiveState=inactive\n":   Down,
		"Result=success\nLoadState=loaded\nActiveState=active\n":       Down,
	} {
		if got := stateFrom(shown, false); got != want {
			t.Errorf("%q: got %v, want %v", shown, got, want)
		}
	}
	if got := stateFrom("Result=success\nLoadState=loaded\nActiveState=inactive\n", true); got != Updating {
		t.Errorf("during an update: got %v", got)
	}
}
