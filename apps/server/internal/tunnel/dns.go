package tunnel

import (
	"context"
	"errors"
	"net"
	"strings"
	"time"
)

const nameServerPatience = 2 * time.Second

// inDNS reports whether the name servers responsible for hostname all know it. It never asks for the name anywhere else:
// other DNS servers, such as a phone's or this computer's, can remember for a minute that a name doesn't exist.
func inDNS(ctx context.Context, hostname string) bool {
	servers, err := nameServers(ctx, hostname)
	if err != nil {
		return false
	}
	known := make(chan bool, len(servers))
	for _, server := range servers {
		go func() { known <- knows(ctx, server.Host, hostname) }()
	}
	for range servers {
		if !<-known {
			return false
		}
	}
	return true
}

func nameServers(ctx context.Context, hostname string) ([]*net.NS, error) {
	ctx, cancel := context.WithTimeout(ctx, nameServerPatience)
	defer cancel()
	_, zone, _ := strings.Cut(hostname, ".")
	for strings.Contains(zone, ".") {
		if servers, err := net.DefaultResolver.LookupNS(ctx, zone+"."); err == nil && len(servers) > 0 {
			return servers, nil
		}
		_, zone, _ = strings.Cut(zone, ".")
	}
	return nil, errors.New("found no name servers for " + hostname)
}

func knows(ctx context.Context, server, hostname string) bool {
	ctx, cancel := context.WithTimeout(ctx, nameServerPatience)
	defer cancel()
	resolver := net.Resolver{
		PreferGo: true,
		Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			var dialer net.Dialer
			return dialer.DialContext(ctx, network, net.JoinHostPort(server, "53"))
		},
	}
	// The dot at the end stops it from also trying the name inside this network's own domain.
	addresses, err := resolver.LookupHost(ctx, hostname+".")
	return err == nil && len(addresses) > 0
}
