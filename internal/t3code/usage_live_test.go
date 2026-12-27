package t3code

import (
	"os"
	"testing"
	"time"
)

// TestTheRunningT3ReportsUsage asks the T3 Code running here, where SPINUP_LIVE_T3 is set.
func TestTheRunningT3ReportsUsage(t *testing.T) {
	if os.Getenv("SPINUP_LIVE_T3") == "" {
		t.Skip("needs T3 Code running; set SPINUP_LIVE_T3=1")
	}
	t3, err := Find()
	if err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	got, err := t3.Usage(t.Context(), start.AddDate(0, 0, -6), start, "UTC")
	if err != nil {
		t.Fatal(err)
	}
	models := map[string]int64{}
	for _, b := range got.Buckets {
		models[b.Provider+"/"+b.Model] += b.Output
	}
	t.Logf("%d buckets, %d sources, refreshing %v in %s: output %v", len(got.Buckets), len(got.Sources), got.Refreshing, time.Since(start).Round(time.Millisecond), models)
}
