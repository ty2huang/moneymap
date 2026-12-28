package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	MaxChanges = 20_000
	// Limits what an edit sends to every app, because a small request can change many large records.
	MaxChangeSetBytes = 16 << 20
)

var ErrBadCommit = errors.New("bad commit")

const activityWindow = time.Hour

const timeLayout = "2006-01-02T15:04:05.000Z"

func (s *Store) Commit(ctx context.Context, m member.Member, req *homev1.CommitRequest) (*homev1.CommitResponse, error) {
	return s.checkAndCommit(ctx, m, req, false)
}

// CommitWithJointPlans is for apps that don't ask who owns a new TFSA, RRSP or FHSA, which is all before protocol 4.
func (s *Store) CommitWithJointPlans(ctx context.Context, m member.Member, req *homev1.CommitRequest) (*homev1.CommitResponse, error) {
	return s.checkAndCommit(ctx, m, req, true)
}

func (s *Store) checkAndCommit(ctx context.Context, m member.Member, req *homev1.CommitRequest, allowsJointPlans bool) (*homev1.CommitResponse, error) {
	if err := s.check(m); err != nil {
		return nil, err
	}
	if !m.CanEdit() && !changesOnlySettingsOfMembers(req) {
		return nil, ErrReadOnly
	}
	if !isID(req.GetCommitId()) {
		return nil, fmt.Errorf("%w: commit_id isn't a UUID", ErrBadCommit)
	}
	if len(req.GetChanges()) > MaxChanges {
		return nil, fmt.Errorf("%w: more than %d changes", ErrBadCommit, MaxChanges)
	}

	var response *homev1.CommitResponse
	err := s.inTx(ctx, func(tx *sql.Tx) (err error) {
		response, err = s.commit(ctx, tx, m, req, allowsJointPlans)
		return err
	})
	if err != nil {
		return nil, err
	}
	return response, nil
}

func changesOnlySettingsOfMembers(req *homev1.CommitRequest) bool {
	for _, change := range req.GetChanges() {
		if change.GetRecord().GetMemberSettings() == nil {
			return false
		}
	}
	return len(req.GetChanges()) > 0
}

func (s *Store) commit(ctx context.Context, tx *sql.Tx, m member.Member, req *homev1.CommitRequest, allowsJointPlans bool) (*homev1.CommitResponse, error) {
	q := db.New(tx)
	if answered, err := earlierAnswer(ctx, q, m, req.GetCommitId()); answered != nil || err != nil {
		return answered, err
	}
	household, err := q.GetHousehold(ctx)
	if err != nil {
		return nil, err
	}
	today, err := s.today(household)
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "SAVEPOINT changes"); err != nil {
		return nil, err
	}
	now := s.now().UTC().Truncate(time.Millisecond)
	e := &edit{q: q, seq: household.LastSeq + 1, userID: m.UserID, now: now, today: today, allowsJointPlans: allowsJointPlans}
	response := &homev1.CommitResponse{}
	failed := false
	for _, change := range req.GetChanges() {
		problems, err := e.apply(ctx, change)
		if err != nil {
			return nil, err
		}
		if e.size > MaxChangeSetBytes {
			return nil, fmt.Errorf("%w: more than %d bytes of changed records", ErrBadCommit, MaxChangeSetBytes)
		}
		failed = failed || len(problems) > 0
		response.Results = append(response.Results, &homev1.ChangeResult{Saved: len(problems) == 0, Errors: problems})
	}
	if failed && req.GetAllOrNothing() {
		if _, err := tx.ExecContext(ctx, "ROLLBACK TO changes"); err != nil {
			return nil, err
		}
		e = &edit{q: q, now: now}
		for _, result := range response.Results {
			result.Saved = false
		}
	}

	// The change set is left out because the history can rebuild it.
	answer, err := proto.Marshal(response)
	if err != nil {
		return nil, err
	}
	if err := q.InsertCommit(ctx, db.InsertCommitParams{CommitID: req.GetCommitId(), UserID: m.UserID, Results: answer}); err != nil {
		return nil, err
	}
	if len(e.changes) > 0 {
		if response.ChangeSet, err = s.recordHistory(ctx, e, m, req.GetCommitId()); err != nil {
			return nil, err
		}
	}
	return response, nil
}

func earlierAnswer(ctx context.Context, q *db.Queries, m member.Member, commitID string) (*homev1.CommitResponse, error) {
	earlier, err := q.GetCommit(ctx, commitID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if earlier.UserID != m.UserID {
		return nil, fmt.Errorf("%w: commit_id was used by someone else", ErrBadCommit)
	}
	response := &homev1.CommitResponse{}
	if err := proto.Unmarshal(earlier.Results, response); err != nil {
		return nil, err
	}
	if response.ChangeSet, err = changeSetOfCommit(ctx, q, commitID); err != nil {
		return nil, err
	}
	return response, nil
}

func (s *Store) recordHistory(ctx context.Context, e *edit, m member.Member, commitID string) (*homev1.ChangeSet, error) {
	now := e.now
	if err := e.q.InsertChangeSet(ctx, db.InsertChangeSetParams{Seq: e.seq, CommitID: commitID, SavedAt: now.Format(timeLayout)}); err != nil {
		return nil, err
	}
	for _, row := range e.history {
		if err := e.q.InsertChange(ctx, row); err != nil {
			return nil, err
		}
	}
	if err := e.q.SetLastSeq(ctx, e.seq); err != nil {
		return nil, err
	}
	for _, did := range e.counts {
		if err := logCount(ctx, e.q, now, m.UserID, did); err != nil {
			return nil, err
		}
	}
	for _, row := range e.activity {
		row.UserID, row.LastAt, row.RecordCount = m.UserID, now.Format(timeLayout), 1
		if err := e.q.InsertActivity(ctx, row); err != nil {
			return nil, err
		}
	}
	return &homev1.ChangeSet{
		Seq: uint64(e.seq), CommitId: commitID, UserId: m.UserID, SavedAt: timestamppb.New(now), Changes: e.changes,
	}, nil
}

// count is for records without a name. An hour's worth of the same is one line in the activity.
type count struct {
	action, recordType string
	records            int64
}

func logCount(ctx context.Context, q *db.Queries, now time.Time, userID string, did count) error {
	last, err := q.GetLatestActivity(ctx)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil && last.UserID == userID && last.Action == did.action && last.RecordType == did.recordType {
		if at, err := time.Parse(time.RFC3339Nano, last.LastAt); err == nil && now.Sub(at) < activityWindow {
			return q.AddToActivity(ctx, db.AddToActivityParams{More: did.records, LastAt: now.Format(timeLayout), ID: last.ID})
		}
	}
	return q.InsertActivity(ctx, db.InsertActivityParams{
		UserID: userID, LastAt: now.Format(timeLayout), Action: did.action, RecordType: did.recordType, RecordCount: did.records,
	})
}

type edit struct {
	q       *db.Queries
	seq     int64
	userID  string
	now     time.Time
	today   string
	changes []*homev1.RecordChange
	history []db.InsertChangeParams
	size    int // bytes of changes

	allowsJointPlans bool

	counts   []count
	activity []db.InsertActivityParams
}

// count leaves out edits, because there would be one for every cell.
func (e *edit) count(action, recordType string) {
	if action == "edited" {
		return
	}
	for i := range e.counts {
		if e.counts[i].action == action && e.counts[i].recordType == recordType {
			e.counts[i].records++
			return
		}
	}
	e.counts = append(e.counts, count{action, recordType, 1})
}

func (e *edit) log(action, recordType, name, detail string) {
	e.activity = append(e.activity, db.InsertActivityParams{Action: action, RecordType: recordType, Name: name, Detail: detail})
}

func (e *edit) apply(ctx context.Context, change *homev1.Change) ([]*homev1.Error, error) {
	if change.GetOperation() == homev1.Operation_OPERATION_CREATE && !isID(change.GetRecord().GetId()) {
		return problem(homev1.Error_CODE_INVALID, "id"), nil
	}
	switch change.GetRecord().GetKind().(type) {
	case *homev1.Record_Transaction:
		return e.applyTransaction(ctx, change)
	case *homev1.Record_Reimbursement:
		return e.applyReimbursement(ctx, change)
	case *homev1.Record_Account:
		return e.applyAccount(ctx, change)
	case *homev1.Record_Category:
		return e.applyCategory(ctx, change)
	case *homev1.Record_HouseholdSettings:
		return e.applyHouseholdSettings(ctx, change)
	case *homev1.Record_MemberSettings:
		return e.applyMemberSettings(ctx, change)
	case *homev1.Record_Transfer:
		return applyKind(ctx, e, change, e.transfers())
	case *homev1.Record_Trade:
		return applyKind(ctx, e, change, e.trades())
	case *homev1.Record_SharePrice:
		return applyKind(ctx, e, change, e.sharePrices())
	case *homev1.Record_Asset:
		return applyKind(ctx, e, change, e.assets())
	case *homev1.Record_AssetValue:
		return applyKind(ctx, e, change, e.assetValues())
	case *homev1.Record_RoomEntry:
		return applyKind(ctx, e, change, e.roomEntries())
	}
	return problem(homev1.Error_CODE_INVALID, "record"), nil
}

func (e *edit) remember(recordType, operation string, record *homev1.Record, before, after any) error {
	row := db.InsertChangeParams{
		Seq: e.seq, Position: int64(len(e.history)), RecordType: recordType, RecordID: record.GetId(), Operation: operation,
	}
	var was, is fields
	var err error
	if before != nil {
		if was, err = fieldsOf(before); err != nil {
			return err
		}
	}
	if after != nil {
		if is, err = fieldsOf(after); err != nil {
			return err
		}
	}
	if before != nil && after != nil {
		was, is = difference(was, is)
	}
	if row.Before, err = jsonText(was); err != nil {
		return err
	}
	if row.After, err = jsonText(is); err != nil {
		return err
	}
	e.history = append(e.history, row)
	change := &homev1.RecordChange{Operation: operations[operation], Record: record}
	e.changes = append(e.changes, change)
	e.size += proto.Size(change)
	return nil
}

func jsonText(f fields) (*string, error) {
	if f == nil {
		return nil, nil
	}
	data, err := json.Marshal(f)
	text := string(data)
	return &text, err
}

func problem(code homev1.Error_Code, field string) []*homev1.Error {
	return []*homev1.Error{{Code: code, Field: field}}
}

func limited(code homev1.Error_Code, field string, limit int64, relatedID string) []*homev1.Error {
	return []*homev1.Error{{Code: code, Field: field, LimitCents: &limit, RelatedId: relatedID}}
}

func isID(id string) bool {
	parsed, err := uuid.Parse(id)
	return err == nil && parsed.String() == id
}

func updated[M proto.Message](change *homev1.Change, current, wanted M) (M, []*homev1.Error) {
	names := change.GetFields().GetPaths()
	next := proto.Clone(current).(M)
	if problems := merge(next, wanted, names); len(problems) > 0 {
		return next, problems
	}
	return next, checkExpected(change, current, names)
}

func checkExpected(change *homev1.Change, current proto.Message, names []string) []*homev1.Error {
	if change.GetExpected() == nil {
		return nil
	}
	expected := change.GetExpected().ProtoReflect()
	kind := expected.WhichOneof(expected.Descriptor().Oneofs().ByName("kind"))
	if kind == nil || kind.Message() != current.ProtoReflect().Descriptor() {
		return problem(homev1.Error_CODE_INVALID, "expected")
	}
	return changedSince(current, expected.Get(kind).Message().Interface(), names)
}

func merge(into, from proto.Message, names []string) []*homev1.Error {
	if len(names) == 0 {
		return problem(homev1.Error_CODE_REQUIRED, "fields")
	}
	target, source := into.ProtoReflect(), from.ProtoReflect()
	for _, name := range names {
		field := target.Descriptor().Fields().ByName(protoreflect.Name(name))
		if field == nil {
			return problem(homev1.Error_CODE_INVALID, name)
		}
		if source.Has(field) {
			target.Set(field, source.Get(field))
		} else {
			target.Clear(field)
		}
	}
	return nil
}

func changedSince(now, expected proto.Message, names []string) []*homev1.Error {
	current, wanted := now.ProtoReflect(), expected.ProtoReflect()
	all := current.Descriptor().Fields()
	if len(names) == 0 {
		for i := range all.Len() {
			names = append(names, string(all.Get(i).Name()))
		}
	}
	var problems []*homev1.Error
	for _, name := range names {
		field := all.ByName(protoreflect.Name(name))
		if field == nil {
			return problem(homev1.Error_CODE_INVALID, name)
		}
		if !hasSame(field, current, wanted) {
			problems = append(problems, problem(homev1.Error_CODE_CHANGED_SINCE, name)...)
		}
	}
	return problems
}

func hasSame(field protoreflect.FieldDescriptor, a, b protoreflect.Message) bool {
	return a.Has(field) == b.Has(field) && a.Get(field).Equal(b.Get(field))
}
