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
