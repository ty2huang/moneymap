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

// MaxChanges is the most one commit can hold.
const MaxChanges = 20_000

// ErrBadCommit means the request couldn't be read as a commit at all.
var ErrBadCommit = errors.New("bad commit")

// Rows added or deleted within this long of each other count as one entry in the household's activity.
const activityWindow = time.Hour

const timeLayout = "2006-01-02T15:04:05.000Z"

// errKeepNothing undoes a commit that saved nothing, or that was all or nothing and had a problem.
var errKeepNothing = errors.New("keep nothing")

// Commit saves an edit. Changes that break a rule are left out and their reasons returned, and the rest are saved
// together. Changes are applied in order, so later ones see what earlier ones did. If the commit was already saved, its
// first answer is returned again.
func (s *Store) Commit(ctx context.Context, m member.Member, req *homev1.CommitRequest) (*homev1.CommitResponse, error) {
	if err := s.check(m); err != nil {
		return nil, err
	}
	if !m.CanEdit() {
		return nil, ErrReadOnly
	}
	if !isID(req.GetCommitId()) {
		return nil, fmt.Errorf("%w: commit_id isn't a UUID", ErrBadCommit)
	}
	if len(req.GetChanges()) > MaxChanges {
		return nil, fmt.Errorf("%w: more than %d changes", ErrBadCommit, MaxChanges)
	}

	var response *homev1.CommitResponse
	err := s.inTx(ctx, func(q *db.Queries) error {
		var err error
		if response, err = savedBefore(ctx, q, m, req.GetCommitId()); response != nil || err != nil {
			return err
		}
		household, err := q.GetHousehold(ctx)
		if err != nil {
			return err
		}
		e := &edit{q: q, seq: household.LastSeq + 1}
		response = &homev1.CommitResponse{}
		failed := false
		for _, change := range req.GetChanges() {
			problems, err := e.apply(ctx, change)
			if err != nil {
				return err
			}
			failed = failed || len(problems) > 0
			response.Results = append(response.Results, &homev1.ChangeResult{Saved: len(problems) == 0, Errors: problems})
		}
		if failed && req.GetAllOrNothing() {
			for _, result := range response.Results {
				result.Saved = false
			}
			return errKeepNothing
		}
		if len(e.changes) == 0 {
			return errKeepNothing
		}
		response.ChangeSet, err = s.finish(ctx, e, m, req.GetCommitId(), response.Results)
		return err
	})
	if err != nil && !errors.Is(err, errKeepNothing) {
		return nil, err
	}
	return response, nil
}

// savedBefore returns the answer to a commit that was already saved, or nil.
func savedBefore(ctx context.Context, q *db.Queries, m member.Member, commitID string) (*homev1.CommitResponse, error) {
	saved, err := q.GetChangeSetByCommit(ctx, commitID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if saved.UserID != m.UserID {
		return nil, fmt.Errorf("%w: commit_id was used by someone else", ErrBadCommit)
	}
	response := &homev1.CommitResponse{}
	if err := proto.Unmarshal(saved.Results, response); err != nil {
		return nil, err
	}
	sets, err := changeSetsSince(ctx, q, saved.Seq-1)
	if err != nil {
		return nil, err
	}
	response.ChangeSet = sets[0]
	return response, nil
}

// finish writes the history of what the edit changed.
func (s *Store) finish(ctx context.Context, e *edit, m member.Member, commitID string, results []*homev1.ChangeResult) (*homev1.ChangeSet, error) {
	now := s.now().UTC().Truncate(time.Millisecond)
	// Without the change set, which can be rebuilt from the history.
	answer, err := proto.Marshal(&homev1.CommitResponse{Results: results})
	if err != nil {
		return nil, err
	}
	if err := e.q.InsertChangeSet(ctx, db.InsertChangeSetParams{
		Seq: e.seq, CommitID: commitID, UserID: m.UserID, SavedAt: now.Format(timeLayout), Results: answer,
	}); err != nil {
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
	for _, did := range []struct {
		action string
		count  int64
	}{{"added", e.added}, {"deleted", e.deleted}} {
		if err := logActivity(ctx, e.q, now, m.UserID, did.action, did.count); err != nil {
			return nil, err
		}
	}
	return &homev1.ChangeSet{
		Seq: uint64(e.seq), CommitId: commitID, UserId: m.UserID, SavedAt: timestamppb.New(now), Changes: e.changes,
	}, nil
}

func logActivity(ctx context.Context, q *db.Queries, now time.Time, userID, action string, count int64) error {
	if count == 0 {
		return nil
	}
	last, err := q.GetLatestActivity(ctx)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil && last.UserID == userID && last.Action == action && last.RecordType == typeTransaction {
		if at, err := time.Parse(time.RFC3339Nano, last.LastAt); err == nil && now.Sub(at) < activityWindow {
			return q.AddToActivity(ctx, db.AddToActivityParams{More: count, LastAt: now.Format(timeLayout), ID: last.ID})
		}
	}
	return q.InsertActivity(ctx, db.InsertActivityParams{
		UserID: userID, LastAt: now.Format(timeLayout), Action: action, RecordType: typeTransaction, RecordCount: count,
	})
}

// edit is a commit being applied.
type edit struct {
	q       *db.Queries
	seq     int64
	changes []*homev1.RecordChange
	history []db.InsertChangeParams

	added, deleted int64 // transactions
}

// apply makes one change, or returns the rules it breaks. An error means the whole commit failed.
func (e *edit) apply(ctx context.Context, change *homev1.Change) ([]*homev1.Error, error) {
	if !isID(change.GetRecord().GetId()) {
		return problem(homev1.Error_CODE_INVALID, "id"), nil
	}
	switch change.GetRecord().GetKind().(type) {
	case *homev1.Record_Transaction:
		return e.applyTransaction(ctx, change)
	case *homev1.Record_Reimbursement:
		return e.applyReimbursement(ctx, change)
	}
	// Other kinds of record can be loaded but not changed yet.
	return problem(homev1.Error_CODE_INVALID, "record"), nil
}

// remember adds a change to the history and to what apps are sent. before and after are database rows, or nil.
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
	e.changes = append(e.changes, &homev1.RecordChange{Operation: operations[operation], Record: record})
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

// ---------- What every kind of record shares ----------

func problem(code homev1.Error_Code, field string) []*homev1.Error {
	return []*homev1.Error{{Code: code, Field: field}}
}

func limited(code homev1.Error_Code, field string, limit int64, relatedID string) []*homev1.Error {
	return []*homev1.Error{{Code: code, Field: field, LimitCents: &limit, RelatedId: relatedID}}
}

// isID is true for a UUID written the usual way, so one record can't have two spellings of its id.
func isID(id string) bool {
	parsed, err := uuid.Parse(id)
	return err == nil && parsed.String() == id
}

// merge copies the named fields from one message to another of the same kind. A field that's missing becomes blank.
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

// changedSince lists the named fields that aren't what the app expected, or any that aren't when no names are given.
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
		if current.Has(field) != wanted.Has(field) || !current.Get(field).Equal(wanted.Get(field)) {
			problems = append(problems, problem(homev1.Error_CODE_CHANGED_SINCE, name)...)
		}
	}
	return problems
}
