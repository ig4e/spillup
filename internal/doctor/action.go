package doctor

// ActionKind is how the dashboard carries out a fix, so nobody has to type one.
type ActionKind string

const (
	Run    ActionKind = "run"    // a spinup command that asks nothing
	Repair ActionKind = "repair" // setup again with this machine's own name and role; it may ask for your password
	Open   ActionKind = "open"   // a page on the web, where only you can sign in
	Page   ActionKind = "page"   // where in the dashboard to do it
)

type Action struct {
	Kind   ActionKind
	Label  string
	Target string
}

// do gives a check the button that settles it.
func (c Check) do(kind ActionKind, label, target string) Check {
	c.Action = &Action{kind, label, target}
	return c
}

func (c Check) run(label string) Check { return c.do(Run, label, c.Fix) }

func (c Check) repair() Check { return c.do(Repair, "Repair", "") }

// NotTailscaleOperator is a Linux machine whose Tailscale takes orders only from an administrator; setup changes that.
func NotTailscaleOperator() Check {
	return warn("network.operator", "Tailscale asks for an administrator here, so HTTPS for your devices can't be turned on", "spinup setup").repair()
}
