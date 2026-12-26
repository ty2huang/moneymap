package home

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/sha256"
	"net/http/httptest"
	"testing"
	"time"

	"filippo.io/cpace"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/identity"
	"github.com/ty2huang/moneymap/apps/server/internal/identity/identitytest"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
	identityv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/identity/v1"
)

type people struct {
	t      *testing.T
	home   *Home
	url    string
	public ed25519.PublicKey
	key    ed25519.PrivateKey
}

func withPeople(t *testing.T) *people {
	t.Helper()
	public, private, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	server := httptest.NewServer(h)
	t.Cleanup(server.Close)
	assign(t, h, assignment(public, oneHousehold))
	return &people{t, h, server.URL, public, private}
}

func (p *people) token(user, role string) string {
	p.t.Helper()
	return issueTo(p.t, p.key, user, role, oneHousehold, time.Now())
}

func (p *people) signIn(user, role string, device identitytest.Device, shown *identityv1.Identity) (channel.Conn, *homev1.ServerMessage) {
	p.t.Helper()
	return greet(p.t, p.home, p.url, func(conn channel.Conn) *homev1.Hello {
		return &homev1.Hello{Protocol: 3, AccessToken: p.token(user, role), Device: device.Prove(shown, conn.Binding())}
	})
}

func (p *people) wantIn(user, role string, device identitytest.Device, shown *identityv1.Identity) channel.Conn {
	p.t.Helper()
	conn, answer := p.signIn(user, role, device, shown)
	if answer.GetWelcome() == nil {
		p.t.Fatalf("got %v for %s", answer, user)
	}
	return conn
}

func (p *people) wantRefused(user, role string, device identitytest.Device, shown *identityv1.Identity) {
	p.t.Helper()
	if _, answer := p.signIn(user, role, device, shown); answer.GetRefused().GetReason() != homev1.Refused_REASON_UNKNOWN_DEVICE {
		p.t.Errorf("got %v for %s", answer, user)
	}
}

func load() *homev1.ClientMessage {
	return &homev1.ClientMessage{Message: &homev1.ClientMessage_Load{Load: &homev1.LoadRequest{}}}
}

func (p *people) wantGone(conn channel.Conn) {
	p.t.Helper()
	data, err := proto.Marshal(load())
	if err != nil {
		p.t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(p.t.Context(), 10*time.Second)
	defer cancel()
	_ = conn.Write(ctx, data)
	if data, err := conn.Read(ctx); err == nil || ctx.Err() != nil {
		p.t.Errorf("still connected: got %q, %v", data, err)
	}
}

func invite(key []byte) *homev1.ClientMessage {
	return &homev1.ClientMessage{Message: &homev1.ClientMessage_CreateInvite{CreateInvite: &homev1.CreateInviteRequest{Key: key}}}
}

func admit(user string, joining *identityv1.Identity, with identitytest.Invite) *homev1.ClientMessage {
	return &homev1.ClientMessage{Message: &homev1.ClientMessage_AdmitPerson{AdmitPerson: &homev1.AdmitPersonRequest{
		UserId: user, Identity: joining, InviteKey: with.Public(), Signature: with.Join(joining),
		AskedAt: timestamppb.New(time.Now().Add(-2 * time.Second)),
	}}}
}

func TestAnAppWithoutADeviceIsToldToUpdateOnceDevicesAreChecked(t *testing.T) {
	p := withPeople(t)
	old, answer := signInTo(t, p.home, p.url, p.key, oneHousehold)
	if answer.GetWelcome() == nil {
		t.Fatalf("got %v before devices were checked", answer)
	}
	phone := identitytest.NewDevice(t)
	p.wantIn("jordan", "owner", phone, phone.Start())
	p.wantGone(old)
	if _, answer := signInTo(t, p.home, p.url, p.key, oneHousehold); answer.GetRefused().GetReason() != homev1.Refused_REASON_APP_TOO_OLD {
		t.Errorf("got %v for an old app", answer)
	}
	if _, answer := greet(t, p.home, p.url, func(channel.Conn) *homev1.Hello {
		return &homev1.Hello{Protocol: 3, AccessToken: p.token("jordan", "owner")}
	}); answer.GetRefused().GetReason() != homev1.Refused_REASON_UNKNOWN_DEVICE {
		t.Errorf("got %v without a device", answer)
	}
}

func TestAProofFromAnotherConnectionIsRefused(t *testing.T) {
	p := withPeople(t)
	phone := identitytest.NewDevice(t)
	_, answer := greet(t, p.home, p.url, func(channel.Conn) *homev1.Hello {
		return &homev1.Hello{Protocol: 3, AccessToken: p.token("jordan", "owner"), Device: phone.Prove(phone.Start(), []byte("another"))}
	})
	if answer.GetRefused().GetReason() != homev1.Refused_REASON_UNKNOWN_DEVICE {
		t.Errorf("got %v", answer)
	}
}

func idOf(shown *identityv1.Identity) []byte {
	sum := sha256.Sum256(shown.GetStatements()[0].GetStatement())
	return sum[:]
}

func TestATokenIsOnlyForItsDeviceAndIdentity(t *testing.T) {
	p := withPeople(t)
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	both := phone.Add(phone.Start(), laptop)
	p.wantIn("jordan", "owner", laptop, both)
	for name, token := range map[string]struct {
		device     identitytest.Device
		identityID []byte
		want       homev1.Refused_Reason
	}{
		"the device's own":    {phone, idOf(both), 0},
		"another device's":    {laptop, idOf(both), homev1.Refused_REASON_UNKNOWN_DEVICE},
		"for a different one": {phone, idOf(laptop.Start()), homev1.Refused_REASON_UNKNOWN_DEVICE},
		"from an older cloud": {phone, nil, 0},
	} {
		conn, answer := greet(t, p.home, p.url, func(conn channel.Conn) *homev1.Hello {
			return &homev1.Hello{
				Protocol: 3, AccessToken: issueFor(t, p.key, token.device.Public(), token.identityID), Device: phone.Prove(both, conn.Binding()),
			}
		})
		if got := answer.GetRefused().GetReason(); got != token.want {
			t.Errorf("%s: got %v", name, answer)
		}
		if token.want != 0 {
			continue
		}
		renew := &homev1.ClientMessage{Message: &homev1.ClientMessage_RenewToken{RenewToken: &homev1.RenewToken{
			AccessToken: issueFor(t, p.key, phone.Public(), idOf(laptop.Start())),
		}}}
		if answer := ask(t, conn, renew); answer.GetError().GetCode() != homev1.Error_CODE_NOT_ALLOWED {
			t.Errorf("%s, then a new token for another identity: got %v", name, answer)
		}
	}
}

func TestARemovedDeviceIsDisconnected(t *testing.T) {
	p := withPeople(t)
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	both := phone.Add(phone.Start(), laptop)
	onPhone := p.wantIn("jordan", "owner", phone, both)
	ask(t, onPhone, load())
	p.wantIn("jordan", "owner", laptop, laptop.Remove(both, phone))
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	if data, err := onPhone.Read(ctx); err == nil || ctx.Err() != nil {
		t.Errorf("not disconnected right away: got %q, %v", data, err)
	}
	p.wantRefused("jordan", "owner", phone, both)
}

func TestAnOwnerLetsSomeoneIn(t *testing.T) {
	p := withPeople(t)
	phone, laptop, tablet := identitytest.NewDevice(t), identitytest.NewDevice(t), identitytest.NewDevice(t)
	owner := p.wantIn("jordan", "owner", phone, phone.Start())
	p.wantRefused("sam", "editor", laptop, laptop.Start())

	link := identitytest.NewInvite([]byte("the link's secret"))
	if answer := ask(t, owner, invite([]byte("short"))); answer.GetError().GetCode() != homev1.Error_CODE_INVALID {
		t.Errorf("got %v for a bad key", answer)
	}
	if answer := ask(t, owner, admit("sam", laptop.Start(), link)); answer.GetError() == nil {
		t.Errorf("got %v before the invite", answer)
	}
	for _, message := range []*homev1.ClientMessage{invite(link.Public()), admit("sam", laptop.Start(), link)} {
		if answer := ask(t, owner, message); answer.GetDone() == nil {
			t.Fatalf("got %v", answer)
		}
	}
	for _, askedAt := range []*timestamppb.Timestamp{nil, timestamppb.New(time.Now().Add(24 * time.Hour))} {
		message := admit("sam", tablet.Start(), link)
		message.GetAdmitPerson().AskedAt = askedAt
		if answer := ask(t, owner, message); answer.GetError().GetCode() != homev1.Error_CODE_INVALID {
			t.Errorf("got %v for someone who asked at %v", answer, askedAt)
		}
	}
	onLaptop := p.wantIn("sam", "editor", laptop, laptop.Start())
	for _, message := range []*homev1.ClientMessage{invite(link.Public()), admit("sam", tablet.Start(), link)} {
		if answer := ask(t, onLaptop, message); answer.GetError().GetCode() != homev1.Error_CODE_NOT_ALLOWED {
			t.Errorf("got %v for someone who isn't an owner", answer)
		}
	}

	again := identitytest.NewInvite([]byte("a new link"))
	ask(t, owner, invite(again.Public()))
	if answer := ask(t, owner, admit("sam", tablet.Start(), again)); answer.GetDone() == nil {
		t.Fatalf("got %v", answer)
	}
	p.wantGone(onLaptop)
	p.wantRefused("sam", "editor", laptop, laptop.Start())
	p.wantIn("sam", "editor", tablet, tablet.Start())
}

func TestSomeoneTheCloudRemovedIsForgotten(t *testing.T) {
	p := withPeople(t)
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	owner := p.wantIn("jordan", "owner", phone, phone.Start())
	link := identitytest.NewInvite([]byte("the link's secret"))
	ask(t, owner, invite(link.Public()))
	ask(t, owner, admit("sam", laptop.Start(), link))
	p.wantIn("sam", "editor", laptop, laptop.Start())

	tell := func(isRemoved bool) {
		changed := assignment(p.public, oneHousehold)
		changed.MemberChanges = []*cloudv1.MemberChange{
			{UserId: "sam", ChangedAt: timestamppb.New(time.Now().Add(-time.Second)), Removed: isRemoved},
		}
		assign(t, p.home, changed)
	}
	tell(false)
	p.wantIn("sam", "editor", laptop, laptop.Start()) // Only the role changed.
	tell(true)
	p.wantRefused("sam", "editor", laptop, laptop.Start())
	p.wantIn("jordan", "owner", phone, phone.Start())
}

func confirm(key []byte, who string) []byte {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(who))
	return mac.Sum(nil)
}

func (p *people) recover(role, code string, device identitytest.Device) *homev1.ServerMessage {
	p.t.Helper()
	return p.recoverWith(p.token("jordan", role), code, device, func() {})
}

func (p *people) recoverWith(token, code string, device identitytest.Device, beforeFinishing func()) (answer *homev1.ServerMessage) {
	p.t.Helper()
	conn := dialHome(p.t, p.home, p.url)
	message, state, err := cpace.Start(code, cpace.NewContextInfo("app", "server", append([]byte("moneymap-recover\n"), conn.Binding()...)))
	if err != nil {
		p.t.Fatal(err)
	}
	answer = ask(p.t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_Recover{Recover: &homev1.RecoverRequest{
		AccessToken: token, Device: device.Prove(device.Start(), conn.Binding()), Cpace: message, PersonName: "Jordan Lee",
	}}})
	if answer.GetRecover() == nil {
		return answer
	}
	key, err := state.Finish(answer.GetRecover().GetCpace())
	if err != nil {
		p.t.Fatal(err)
	}
	if isRight := hmac.Equal(answer.GetRecover().GetConfirmation(), confirm(key, "server")); isRight != (code == p.code()) {
		p.t.Errorf("the app would think that the code is right: %v", isRight)
	}
	beforeFinishing()
	return ask(p.t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_FinishRecovery{FinishRecovery: &homev1.FinishRecoveryRequest{
		Confirmation: confirm(key, "app"),
	}}})
}

func (p *people) code() string {
	code, _ := p.home.options.Recovery.Status()
	return code
}

func TestAnOwnerWhoLostTheirDevicesUsesTheHomeComputer(t *testing.T) {
	p := withPeople(t)
	lost, found := identitytest.NewDevice(t), identitytest.NewDevice(t)
	onLost := p.wantIn("jordan", "owner", lost, lost.Start())
	p.wantRefused("jordan", "owner", found, found.Start())

	if answer := p.recover("owner", "ABC234", found); answer.GetError().GetCode() != homev1.Error_CODE_NOT_FOUND {
		t.Errorf("got %v without a code on the computer", answer)
	}
	code := p.home.options.Recovery.Start()
	if answer := p.recover("editor", code, found); answer.GetRefused().GetReason() != homev1.Refused_REASON_NO_ACCESS {
		t.Errorf("got %v for someone who isn't an owner", answer)
	}
	if answer := p.recover("owner", "ABC234", found); answer.GetError().GetCode() != homev1.Error_CODE_NOT_FOUND {
		t.Errorf("got %v with a wrong code", answer)
	}
	p.wantRefused("jordan", "owner", found, found.Start())
	if !p.home.IsInUse() {
		t.Error("an update could stop the server while its code is on the screen")
	}

	if answer := p.recover("owner", code, found); answer.GetDone() == nil {
		t.Fatalf("got %v", answer)
	}
	p.wantGone(onLost)
	onFound := p.wantIn("jordan", "owner", found, found.Start())
	p.wantRefused("jordan", "owner", lost, lost.Start())
	if now, person := p.home.options.Recovery.Status(); now != code || person != "Jordan Lee" {
		t.Errorf("the computer shows code %q and person %q", now, person)
	}
	removed := assignment(p.public, oneHousehold)
	removed.MemberChanges = []*cloudv1.MemberChange{{UserId: "jordan", ChangedAt: timestamppb.Now(), Removed: true}}
	assign(t, p.home, removed)
	p.wantGone(onFound)
	for deadline := time.Now().Add(10 * time.Second); p.home.IsInUse(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the server can't update itself after a code was used")
		}
	}
}

func TestAnAccessThatEndsWhileRecoveringLetsNobodyIn(t *testing.T) {
	t.Parallel()
	p := withPeople(t)
	lost, found := identitytest.NewDevice(t), identitytest.NewDevice(t)
	p.wantIn("jordan", "owner", lost, lost.Start())
	almostOver := issueTo(t, p.key, "jordan", "owner", oneHousehold, time.Now().Add(-2*time.Minute+2*time.Second))
	access, err := signIn{p.home, oneHousehold}.Check(almostOver)
	if err != nil {
		t.Fatal(err)
	}
	answer := p.recoverWith(almostOver, p.home.options.Recovery.Start(), found, func() { time.Sleep(time.Until(access.Ends)) })
	if answer.GetError().GetCode() != homev1.Error_CODE_NOT_FOUND {
		t.Errorf("got %v", answer)
	}
	p.wantIn("jordan", "owner", lost, lost.Start())
}

func TestPeopleMoveAlongWithTheHousehold(t *testing.T) {
	t.Parallel()
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	m := prepareMove(t, t.TempDir())
	from := &people{t, m.from, m.fromURL, m.public, m.key}
	from.wantIn("jordan", "owner", phone, phone.Start())
	m.start(t)
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	if answer := from.recover("owner", m.from.options.Recovery.Start(), laptop); answer.GetRefused().GetReason() != homev1.Refused_REASON_BUSY {
		t.Errorf("got %v for a change that the new computer wouldn't hear of", answer)
	}
	assign(t, m.to, m.movedIn(oneMove))
	to := &people{t, m.to, m.toURL, m.public, m.key}
	to.wantRefused("jordan", "owner", laptop, laptop.Start())
	to.wantIn("jordan", "owner", phone, phone.Start())
}

func TestALockedOutOwnerCanGetBackInToCancelAMove(t *testing.T) {
	t.Parallel()
	phone, found := identitytest.NewDevice(t), identitytest.NewDevice(t)
	m := prepareMove(t, t.TempDir())
	from := &people{t, m.from, m.fromURL, m.public, m.key}
	from.wantIn("jordan", "owner", phone, phone.Start())
	m.start(t)
	if answer := from.recover("owner", m.from.options.Recovery.Start(), found); answer.GetDone() == nil {
		t.Fatalf("got %v", answer)
	}
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	assign(t, m.to, m.movedIn(oneMove))
	to := &people{t, m.to, m.toURL, m.public, m.key}
	to.wantRefused("jordan", "owner", phone, phone.Start())
	to.wantIn("jordan", "owner", found, found.Start())
}

func TestAnOwnerWithoutADeviceCantLetPeopleIn(t *testing.T) {
	p := withPeople(t)
	phone := identitytest.NewDevice(t)
	conn, _ := signInTo(t, p.home, p.url, p.key, oneHousehold)
	link := identitytest.NewInvite([]byte("the link's secret"))
	for _, message := range []*homev1.ClientMessage{invite(link.Public()), admit("sam", phone.Start(), link)} {
		if answer := ask(t, conn, message); answer.GetError().GetCode() != homev1.Error_CODE_NOT_ALLOWED {
			t.Errorf("got %v", answer)
		}
	}
	if _, answer := signInTo(t, p.home, p.url, p.key, oneHousehold); answer.GetWelcome() == nil {
		t.Errorf("locked out: %v", answer)
	}
}

func TestADeviceStaysKnownWithANewToken(t *testing.T) {
	p := withPeople(t)
	phone := identitytest.NewDevice(t)
	conn := p.wantIn("jordan", "owner", phone, phone.Start())
	renew := &homev1.ClientMessage{Message: &homev1.ClientMessage_RenewToken{RenewToken: &homev1.RenewToken{AccessToken: p.token("jordan", "owner")}}}
	if answer := ask(t, conn, renew); answer.GetWelcome() == nil {
		t.Errorf("got %v", answer)
	}
	if answer := ask(t, conn, load()); answer.GetLoadPage() == nil {
		t.Errorf("got %v", answer)
	}
}

func TestTheLongestIdentityFits(t *testing.T) {
	p := withPeople(t)
	phone, laptop := identitytest.NewDevice(t), identitytest.NewDevice(t)
	longest := phone.Start()
	for len(longest.GetStatements()) < identity.MaxStatements {
		tablet := identitytest.NewDevice(t)
		longest = phone.Add(longest, tablet)
		if len(longest.GetStatements()) < identity.MaxStatements {
			longest = phone.Remove(longest, tablet)
		}
	}
	p.wantIn("jordan", "owner", phone, longest)
	p.wantRefused("jordan", "owner", laptop, phone.Add(longest, laptop))
}

func TestTheCloudHearsWhoIsKnown(t *testing.T) {
	p := withPeople(t)
	reports := make(chan *cloudv1.PeopleReport, 10)
	ctx, stop := context.WithTimeout(t.Context(), 10*time.Second)
	defer stop()
	go func() { _ = p.home.WatchPeople(ctx, func(report *cloudv1.PeopleReport) { reports <- report }) }()
	phone := identitytest.NewDevice(t)
	p.wantIn("jordan", "owner", phone, phone.Start())
	select {
	case report := <-reports:
		if known := report.GetPeople(); report.GetHouseholdId() != oneHousehold || len(known) != 1 ||
			known[0].GetUserId() != "jordan" || !bytes.Equal(known[0].GetIdentityId(), idOf(phone.Start())) ||
			time.Since(known[0].GetKnownSince().AsTime()) > time.Minute {
			t.Errorf("got %v", report)
		}
	case <-ctx.Done():
		t.Error("it wasn't told")
	}
}
