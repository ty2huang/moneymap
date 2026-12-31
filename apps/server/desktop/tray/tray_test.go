package tray

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image/color"
	"image/png"
	"os"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

func TestOneLookSaysHowTheServerIsDoing(t *testing.T) {
	online := func(change func(*controlv1.GetStatusResponse)) *controlv1.GetStatusResponse {
		status := &controlv1.GetStatusResponse{
			Paired: true, Connected: true, WebOrigin: "https://app.example",
			Backup: &controlv1.BackupStatus{}, Update: &controlv1.UpdateStatus{},
		}
		change(status)
		return status
	}
	for name, test := range map[string]struct {
		status    *controlv1.GetStatusResponse
		err       error
		installed background.State
		want      Health
	}{
		"online": {
			status: online(func(*controlv1.GetStatusResponse) {}),
			want:   Health{Text: "Your records are online", CanStop: true},
		},
		"backing up": {
			status: online(func(s *controlv1.GetStatusResponse) { s.Backup.Busy = true }),
			want:   Health{Text: "Your records are online"},
		},
		"updating": {
			status: online(func(s *controlv1.GetStatusResponse) {
				s.Connected, s.Update.State = false, controlv1.UpdateState_UPDATE_STATE_INSTALLING
			}),
			want: Health{Text: "Updating…"},
		},
		"backup failed": {
			status: online(func(s *controlv1.GetStatusResponse) { s.Backup.Problem = &controlv1.Problem{} }),
			want:   Health{Mark: NeedsAttention, Text: "The last backup failed", CanStop: true},
		},
		"not paired": {
			status: online(func(s *controlv1.GetStatusResponse) { s.Paired = false }),
			want:   Health{Mark: NeedsAttention, Text: "Not paired yet", CanStop: true},
		},
		"waiting for an owner to approve a move": {
			status: online(func(s *controlv1.GetStatusResponse) {
				s.Paired, s.MovingIn, s.MoveCode = false, true, "ABC234"
			}),
			want: Health{Mark: NeedsAttention, Text: "Waiting for you to type its code", CanStop: true},
		},
		"stopped": {
			err: control.ErrNotRunning, installed: background.Stopped,
			want: Health{Mark: IsStopped, Text: "Stopped", CanStart: true},
		},
		"replaced by an update": {
			err: control.ErrNotRunning, installed: background.Updating,
			want: Health{Text: "Updating…"},
		},
		"broken": {
			err:  errors.New("broken"),
			want: Health{Mark: NeedsAttention, Text: "Something went wrong"},
		},
	} {
		if got := new(Watcher).Look(time.Now(), test.status, test.err, test.installed); got != test.want {
			t.Errorf("%s: got %+v, want %+v", name, got, test.want)
		}
	}
}

func TestShortTroubleNeedsNoAttention(t *testing.T) {
	var w Watcher
	start := time.Now()
	offline := &controlv1.GetStatusResponse{Paired: true, WebOrigin: "https://app.example"}
	online := &controlv1.GetStatusResponse{Paired: true, WebOrigin: "https://app.example", Connected: true}
	for _, step := range []struct {
		after  time.Duration
		status *controlv1.GetStatusResponse
		want   Mark
	}{
		{0, offline, NoMark}, {30 * time.Second, offline, NoMark}, {40 * time.Second, online, NoMark},
		{70 * time.Second, offline, NoMark}, {2 * time.Minute, offline, NoMark}, {130 * time.Second, offline, NeedsAttention},
	} {
		if got := w.Look(start.Add(step.after), step.status, nil, background.Down); got.Mark != step.want {
			t.Errorf("after %v: got %+v", step.after, got)
		}
	}
}

func TestEverySizeOfTheIconGetsTheMark(t *testing.T) {
	for _, path := range []string{"../packaging/icon.ico", "../packaging/staging/icon.ico"} {
		ico, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		marked, err := Marked(ico, NeedsAttention)
		if err != nil {
			t.Fatal(err)
		}
		count := int(binary.LittleEndian.Uint16(marked[4:]))
		if count != 11 {
			t.Errorf("%s has %d sizes", path, count)
		}
		for i := range count {
			entry := marked[headerSize+i*entrySize:]
			offset := binary.LittleEndian.Uint32(entry[12:])
			drawn, err := png.Decode(bytes.NewReader(marked[offset:][:binary.LittleEndian.Uint32(entry[8:])]))
			if err != nil {
				t.Fatal(err)
			}
			size := drawn.Bounds().Dx()
			if width := int(entry[0]); width != size%256 {
				t.Errorf("the entry says %d for a size of %d", width, size)
			}
			at := size * 71 / 100
			if got := color.NRGBAModel.Convert(drawn.At(at, at)); got != red {
				t.Errorf("%s at size %d: the mark is %v", path, size, got)
			}
		}
	}
}
