package background

func Run(run Runner) error { return runInTerminal(run) }

func Install(string) error { return errUnsupported }

func Uninstall() error { return errUnsupported }
