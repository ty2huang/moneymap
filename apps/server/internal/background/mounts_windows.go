package background

// checkNoMounts has nothing to refuse: a drive in a folder is a kind of link on Windows, which isn't followed.
func checkNoMounts(string) error { return nil }
