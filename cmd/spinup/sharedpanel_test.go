package main

import (
	"errors"
	"testing"

	"github.com/darkyeg/spinup/internal/api"
	"github.com/darkyeg/spinup/internal/webui"
)

func TestTheMachineThatIsTakingItsAccountsBackIsNeverCalledElsewhere(t *testing.T) {
	for name, rep := range map[string]api.Report{
		"after a stop":                    {Name: "desk", Leader: "desk", Recovering: true},
		"while the proxy starts":          {Name: "desk", Leader: "desk", Starting: true},
		"before Tailscale answers":        {Leader: "desk", Recovering: true},
		"from a service without the flag": {Name: "desk", Leader: "desk"},
	} {
		var back *webui.PanelReturning
		if err := sharedPanelAway(rep); !errors.As(err, &back) {
			t.Errorf("%s: %v, want it on its way back", name, err)
		}
	}
	var elsewhere *webui.PanelElsewhere
	if err := sharedPanelAway(api.Report{Name: "laptop", Leader: "desk"}); !errors.As(err, &elsewhere) || elsewhere.Machine != "desk" {
		t.Errorf("another leader: %v", err)
	}
}
