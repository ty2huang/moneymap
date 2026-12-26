package live

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"unicode"

	"github.com/coder/websocket"
	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/identity"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
	identityv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/identity/v1"
)

// In bytes, because it goes to the screen of the home computer.
const maxPersonName = 200

func (h *Hub) stillAllows(access Access) bool {
	return h.signIn.StillAllows(access) && h.store.Knows(access.Member.UserID, access.Device)
}

// readProof gives the identity that a device showed that it belongs to.
func (s *session) readProof(proof *homev1.DeviceProof) (*identity.Identity, error) {
	if err := identity.IsFromConnection(proof.GetDeviceKey(), s.channel.Binding(), proof.GetSignature()); err != nil {
		return nil, err
	}
	message := &identityv1.Identity{}
	if err := proto.Unmarshal(proof.GetIdentity(), message); err != nil {
		return nil, err
	}
	shown, err := identity.Read(message)
	if err != nil {
		return nil, err
	}
	if !shown.Has(proof.GetDeviceKey()) {
		return nil, errors.New("the device isn't on its own list")
	}
	return shown, nil
}

// isFor is whether a device may use the access. Otherwise one that was removed could sign in as another one, and get in
// before the household hears of its removal.
func (a Access) isFor(device []byte) bool { return a.Device == nil || bytes.Equal(a.Device, device) }

func (s *session) meet(ctx context.Context, access Access, proof *homev1.DeviceProof) (device []byte, err error) {
	arrival := store.Arrival{Member: access.Member, RoleAt: access.RoleAt, Device: proof.GetDeviceKey()}
	if proof != nil {
		if arrival.Identity, err = s.readProof(proof); err != nil {
			return nil, errors.Join(store.ErrUnknownDevice, err)
		}
		if !access.isFor(arrival.Device) {
			return nil, store.ErrUnknownDevice
		}
	}
	hasChanged, err := s.hub.store.Meet(ctx, arrival)
	if hasChanged {
		s.hub.DropOutdated()
	}
	return arrival.Device, err
}

func (s *session) sendDone(requestID uint32) {
	s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Done{Done: &homev1.Done{}}})
}

func asOwner(access Access) (store.Owner, error) {
	if access.Member.Role != homev1.Role_ROLE_OWNER {
		return store.Owner{}, errOwnersOnly
	}
	return store.Owner{UserID: access.Member.UserID, Device: access.Device}, nil
}

func (s *session) createInvite(ctx context.Context, access Access, requestID uint32, request *homev1.CreateInviteRequest) error {
	owner, err := asOwner(access)
	if err != nil {
		return err
	}
	if !identity.IsInviteKey(request.GetKey()) {
		s.sendError(requestID, homev1.Error_CODE_INVALID, "key")
		return nil
	}
	if err := s.hub.store.CreateInvite(ctx, owner, request.GetKey()); err != nil {
		return err
	}
	s.sendDone(requestID)
	return nil
}

func (s *session) admitPerson(ctx context.Context, access Access, requestID uint32, request *homev1.AdmitPersonRequest) error {
	owner, err := asOwner(access)
	if err != nil {
		return err
	}
	if request.GetUserId() == "" {
		s.sendError(requestID, homev1.Error_CODE_INVALID, "user_id")
		return nil
	}
	joining, err := identity.Read(request.GetIdentity())
	if err != nil {
		s.sendError(requestID, homev1.Error_CODE_INVALID, "identity")
		return nil
	}
	if err := s.hub.store.Admit(ctx, owner, request.GetUserId(), joining, request.GetInviteKey(), request.GetSignature()); err != nil {
		return err
	}
	s.hub.DropOutdated()
	s.sendDone(requestID)
	return nil
}

// recover takes the place of hello for an owner who lost all their devices.
func (s *session) recover(ctx context.Context, requestID uint32, request *homev1.RecoverRequest) {
	access, err := s.hub.signIn.Check(request.GetAccessToken())
	if err != nil {
		s.refuse(ctx, requestID, homev1.Refused_REASON_BAD_TOKEN)
		return
	}
	if access.Member.Role != homev1.Role_ROLE_OWNER {
		s.refuse(ctx, requestID, homev1.Refused_REASON_NO_ACCESS)
		return
	}
	device := request.GetDevice().GetDeviceKey()
	shown, err := s.readProof(request.GetDevice())
	if err != nil || !access.isFor(device) {
		s.refuse(ctx, requestID, homev1.Refused_REASON_UNKNOWN_DEVICE)
		return
	}
	answer := func(message *homev1.ServerMessage) error {
		data, err := encode(requestID, message)
		if err != nil {
			return err
		}
		return s.writeSoon(ctx, data)
	}
	fail := func(problem *homev1.Error) {
		_ = answer(&homev1.ServerMessage{Message: &homev1.ServerMessage_Error{Error: problem}})
		_ = s.socket.Close(websocket.StatusPolicyViolation, "can't let them back in")
	}
	noCode := func() { fail(&homev1.Error{Code: homev1.Error_CODE_NOT_FOUND}) }
	if name := request.GetPersonName(); name == "" || len(name) > maxPersonName || strings.ContainsFunc(name, unicode.IsControl) {
		fail(&homev1.Error{Code: homev1.Error_CODE_INVALID, Field: "person_name"})
		return
	}
	if s.hub.recovery == nil {
		noCode()
		return
	}
	attempt, err := s.hub.recovery.Try(request.GetCpace(), s.channel.Binding())
	if err != nil {
		noCode()
		return
	}
	defer attempt.Close()
	if err := answer(&homev1.ServerMessage{Message: &homev1.ServerMessage_Recover{Recover: &homev1.RecoverResponse{
		Cpace: attempt.CPace, Confirmation: attempt.Confirmation,
	}}}); err != nil {
		return
	}
	msg, err := s.read(ctx)
	if err != nil {
		return
	}
	requestID = msg.GetRequestId()
	err = attempt.Finish(msg.GetFinishRecovery().GetConfirmation(), request.GetPersonName(), func() error {
		if !s.hub.signIn.StillAllows(access) {
			return recovery.ErrNoCode
		}
		return s.hub.store.Recover(ctx, store.Arrival{Member: access.Member, RoleAt: access.RoleAt, Device: device, Identity: shown})
	})
	if errors.Is(err, recovery.ErrNoCode) || errors.Is(err, recovery.ErrWrongCode) {
		noCode()
		return
	}
	if errors.Is(err, store.ErrUnknownDevice) {
		s.refuse(ctx, requestID, homev1.Refused_REASON_UNKNOWN_DEVICE)
		return
	}
	if err != nil {
		slog.Error("letting an owner back in", "error", err)
		_ = s.socket.Close(websocket.StatusInternalError, "couldn't save it")
		return
	}
	s.hub.DropOutdated()
	slog.Info("let an owner back in with the code on this computer")
	_ = answer(&homev1.ServerMessage{Message: &homev1.ServerMessage_Done{Done: &homev1.Done{}}})
	_ = s.socket.Close(websocket.StatusNormalClosure, "")
}
