package live

import (
	"context"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	mostSecurities = 20
	longestQuery   = 100 // characters
	// Apps give up on the whole connection when an answer takes 15 seconds.
	searchTimeout = 8 * time.Second
)

// searchSecurities answers later when it has to ask the market, so that saving doesn't wait for it.
func (s *session) searchSecurities(ctx context.Context, m member.Member, requestID uint32, request *homev1.SearchSecuritiesRequest) error {
	query := strings.TrimSpace(request.GetQuery())
	if query == "" {
		own, err := s.hub.store.Securities(ctx, m)
		if err == nil {
			s.sendSecurities(requestID, own)
		}
		return err
	}
	if m.Role == homev1.Role_ROLE_VIEWER {
		return store.ErrReadOnly
	}
	if utf8.RuneCountInString(query) > longestQuery {
		s.sendError(requestID, homev1.Error_CODE_INVALID, "query")
		return nil
	}
	limit := mostSecurities
	if asked := int(request.GetLimit()); asked > 0 {
		limit = min(limit, asked)
	}
	s.stopSearch()
	ctx, s.stopSearch = context.WithTimeout(ctx, searchTimeout)
	stop := s.stopSearch
	s.searches.Go(func() {
		defer stop()
		found, err := s.hub.market.Search(ctx, query)
		if err != nil {
			if ctx.Err() == nil {
				slog.Warn("couldn't search for shares", "error", err)
			}
			s.sendError(requestID, homev1.Error_CODE_UNAVAILABLE, "")
			return
		}
		list := make([]*homev1.Security, 0, len(found))
		for _, security := range found[:min(limit, len(found))] {
			list = append(list, &homev1.Security{Symbol: security.Symbol, Exchange: security.Exchange, Name: security.Name})
		}
		s.sendSecurities(requestID, list)
	})
	return nil
}

func (s *session) sendSecurities(requestID uint32, list []*homev1.Security) {
	s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Securities{
		Securities: &homev1.SearchSecuritiesResponse{Securities: list},
	}})
}
