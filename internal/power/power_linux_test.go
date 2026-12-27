package power

import "testing"

func TestVerdictReadsLogind(t *testing.T) {
	for answer, ok := range map[string]bool{`s "yes"`: true, `s "challenge"`: false, `s "na"`: false, `s "no"`: false} {
		if (verdict(answer) == nil) != ok {
			t.Errorf("verdict(%s)", answer)
		}
	}
}

func TestOnlyKnownActions(t *testing.T) {
	if Check("explode") == nil || Check(Sleep) != nil {
		t.Error("Check")
	}
	if Do(t.Context(), Lock) == nil {
		t.Error("Do must leave locking to the desktop")
	}
}
