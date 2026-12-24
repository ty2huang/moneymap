package live

import (
	"log/slog"

	"google.golang.org/protobuf/proto"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const maxPlaceName = 64

// moved tells the other apps where this one is now. An app that isn't loaded yet has no place.
func (h *Hub) moved(s *session, place *homev1.Presence) {
	h.mu.Lock()
	defer h.mu.Unlock()
	app, ok := h.live[s]
	if !ok {
		return
	}
	place = placeIn(place)
	if proto.Equal(app.place, place) {
		return
	}
	app.place = place
	h.tellOthers(s, app)
}

// placeIn is nil for someone who isn't on any page.
func placeIn(place *homev1.Presence) *homev1.Presence {
	if place.GetPage() == homev1.Page_PAGE_UNSPECIFIED {
		return nil
	}
	known := &homev1.Presence{Page: place.GetPage()}
	if len(place.GetRecordId()) <= maxPlaceName && len(place.GetField()) <= maxPlaceName {
		known.RecordId, known.Field = place.GetRecordId(), place.GetField()
	}
	return known
}

// tellOthers must be called with mu held.
func (h *Hub) tellOthers(s *session, app *liveApp) {
	data, err := encodePlace(s, app)
	if err != nil {
		slog.Error("telling apps where someone is", "error", err)
		return
	}
	for other := range h.live {
		if other != s {
			other.queue(data)
		}
	}
}

// tellAboutOthers must be called with mu held.
func (h *Hub) tellAboutOthers(s *session) error {
	for other, app := range h.live {
		if other == s || app.place == nil {
			continue
		}
		data, err := encodePlace(other, app)
		if err != nil {
			return err
		}
		s.queue(data)
	}
	return nil
}

func encodePlace(s *session, app *liveApp) ([]byte, error) {
	return encode(0, &homev1.ServerMessage{Message: &homev1.ServerMessage_Presence{Presence: &homev1.PresenceUpdate{
		SessionId: s.id, UserId: app.access.Member.UserID, Presence: app.place,
	}}})
}
