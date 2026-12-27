package sysinfo

import (
	"os"
	"testing"
	"time"
)

func TestTheSamplerReadsThisMachine(t *testing.T) {
	s := NewSampler()
	first := s.Stats(false)
	if first.History == nil || first.Processes == nil {
		t.Error("the first answer has null for a list, which the dashboard can't read")
	}
	if first.Specs.Cores == 0 || first.Specs.OS == "" {
		t.Fatalf("specs: %+v", first.Specs)
	}
	time.Sleep(every + 300*time.Millisecond)
	st := s.Stats(false)
	if len(st.History) == 0 {
		t.Fatal("no samples after one interval")
	}
	if st.Now.CPU < 0 || st.Now.CPU > 100 {
		t.Errorf("cpu %v outside 0..100", st.Now.CPU)
	}
	if st.Specs.MemTotal != 0 && st.Now.MemUsed > st.Specs.MemTotal {
		t.Errorf("memory used %d over total %d", st.Now.MemUsed, st.Specs.MemTotal)
	}
}

func TestPercentHandlesNoTimeAndWraparound(t *testing.T) {
	if percent(5, 0) != 0 || percent(10, 5) != 0 || percent(1, 4) != 25 {
		t.Error("percent")
	}
}

func TestBusiestRanksByCPUThenMemory(t *testing.T) {
	before := map[int]procTimes{1: {name: "a", cpu: 100}, 2: {name: "b", cpu: 100}, 3: {name: "c", cpu: 0}}
	now := map[int]procTimes{1: {name: "a", cpu: 150, mem: 10}, 2: {name: "b", cpu: 300, mem: 5}, 3: {name: "c", cpu: 0, mem: 99}, 4: {name: "new", mem: 1}}
	got := busiest(now, before, 400, 2)
	if got[0].Name != "b" || got[0].CPU != 100 || got[1].Name != "a" || got[1].CPU != 25 || got[2].Name != "c" {
		t.Errorf("ranking: %+v", got)
	}
}

func TestPerCoreNeedsTheSameCoresTwice(t *testing.T) {
	now := []coreTimes{{busy: 30, total: 100}, {busy: 100, total: 100}}
	if got := perCore(now, []coreTimes{{busy: 10, total: 60}, {}}); len(got) != 2 || got[0] != 50 || got[1] != 100 {
		t.Errorf("perCore = %v", got)
	}
	if perCore(now, nil) != nil {
		t.Error("cores that appeared have no load yet")
	}
}

func TestDescribeKnowsThisProgram(t *testing.T) {
	d, err := Describe(os.Getpid())
	if err != nil {
		t.Fatal(err)
	}
	if d.Name == "" || d.Parent != os.Getppid() || d.User == "" {
		t.Errorf("detail: %+v", d)
	}
}

func TestLinkRatesFollowTheName(t *testing.T) {
	got := linkRates([]Link{{Name: "wifi", Rx: 300, Tx: 40}, {Name: "new", Rx: 9}}, []Link{{Name: "wifi", Rx: 100, Tx: 20}}, 2)
	if got[0].RxRate != 100 || got[0].TxRate != 10 || got[1].RxRate != 0 {
		t.Errorf("rates %+v", got)
	}
}
