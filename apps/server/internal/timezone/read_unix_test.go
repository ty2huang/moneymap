//go:build unix

package timezone

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWhereTheTimeZoneIsRead(t *testing.T) {
	for _, test := range []struct {
		name, env, link, file, want string
		isUTC                       bool
	}{
		{name: "Linux", link: "../usr/share/zoneinfo/America/Toronto", want: "America/Toronto"},
		{name: "a Mac", link: "/var/db/timezone/zoneinfo/America/Argentina/Salta", want: "America/Argentina/Salta"},
		{name: "a copy with another name", link: "/usr/share/zoneinfo/posix/Europe/London", want: "Europe/London"},
		{name: "no link", file: "Asia/Tokyo\n", want: "Asia/Tokyo"},
		{name: "a link that says nothing", link: "/etc/my-zone", file: "Asia/Tokyo", want: "Asia/Tokyo"},
		{name: "TZ", env: ":Europe/Paris", link: "/usr/share/zoneinfo/America/Toronto", want: "Europe/Paris"},
		{name: "a path in TZ", env: "/usr/share/zoneinfo/Europe/Paris", want: "Europe/Paris"},
		{name: "a copy in TZ", env: "posix/Europe/Paris", want: "Europe/Paris"},
		{name: "a path in TZ that says nothing", env: "/my-zone", link: "/usr/share/zoneinfo/Asia/Tokyo"},
		{name: "links in TZ", env: "ETC/link", link: "/usr/share/zoneinfo/Asia/Tokyo", want: "Asia/Tokyo"},
		{name: "the usual file in TZ", env: ":ETC/localtime", link: "/usr/share/zoneinfo/Asia/Tokyo", want: "Asia/Tokyo"},
		{name: "a copied file in TZ", env: "ETC/localtime", file: "Asia/Tokyo", want: "Asia/Tokyo"},
		{name: "links in a circle", link: "localtime", file: "Asia/Tokyo", want: "Asia/Tokyo"},
		{name: "an empty TZ", isUTC: true, link: "/usr/share/zoneinfo/America/Toronto", want: "UTC"},
		{name: "nothing"},
	} {
		t.Run(test.name, func(t *testing.T) {
			etc := t.TempDir()
			t.Setenv("TZ", strings.ReplaceAll(test.env, "ETC", etc))
			if test.env == "" && !test.isUTC {
				_ = os.Unsetenv("TZ")
			}
			if err := os.Symlink("localtime", filepath.Join(etc, "link")); err != nil {
				t.Fatal(err)
			}
			if test.link != "" {
				if err := os.Symlink(test.link, filepath.Join(etc, "localtime")); err != nil {
					t.Fatal(err)
				}
			}
			if test.file != "" {
				if err := os.WriteFile(filepath.Join(etc, "timezone"), []byte(test.file), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			if got := readFrom(etc); got != test.want {
				t.Errorf("got %q, want %q", got, test.want)
			}
		})
	}
}
