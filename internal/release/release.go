// Package release downloads files from a GitHub project's latest release, checked against its checksums.txt.
package release

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

type Release struct {
	Version string
	assets  map[string]string
	// digests are GitHub's own SHA-256 of each asset, for projects that publish no checksums.txt.
	digests map[string]string
}

// checksums is the file a project lists its release's SHA-256 sums in.
const checksums = "checksums.txt"

// Latest is the newest release of repo ("owner/name").
func Latest(ctx context.Context, repo string) (Release, error) {
	rel, err := fromAPI(ctx, repo)
	if err == nil {
		return rel, nil
	}
	if found, pageErr := fromPage(ctx, repo); pageErr == nil {
		return found, nil
	}
	return Release{}, err
}

func fromAPI(ctx context.Context, repo string) (Release, error) {
	var raw struct {
		TagName string `json:"tag_name"`
		Assets  []struct {
			Name   string `json:"name"`
			URL    string `json:"browser_download_url"`
			Digest string `json:"digest"`
		} `json:"assets"`
	}
	data, err := get(ctx, apiHost+"/repos/"+repo+"/releases/latest", 4<<20)
	if err != nil {
		return Release{}, err
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return Release{}, fmt.Errorf("%s releases: %w", repo, err)
	}
	rel := Release{Version: strings.TrimPrefix(raw.TagName, "v"), assets: map[string]string{}, digests: map[string]string{}}
	for _, a := range raw.Assets {
		rel.assets[a.Name] = a.URL
		if d, ok := strings.CutPrefix(a.Digest, "sha256:"); ok {
			rel.digests[a.Name] = d
		}
	}
	return rel, nil
}

// Has reports whether the release has a file called name.
func (r Release) Has(name string) bool {
	_, ok := r.assets[name]
	return ok
}

// Fetch downloads one file of the release and refuses it unless it matches checksums.txt, or, for a
// project that publishes none, the SHA-256 GitHub records for it.
func (r Release) Fetch(ctx context.Context, name string) ([]byte, error) {
	url, ok := r.assets[name]
	if !ok {
		return nil, fmt.Errorf("release %s has no %s", r.Version, name)
	}
	sumsURL, ok := r.assets[checksums]
	if !ok {
		return r.fetchByDigest(ctx, name, url)
	}
	data, err := get(ctx, url, 256<<20)
	if err != nil {
		return nil, err
	}
	sums, err := get(ctx, sumsURL, 1<<20)
	if err != nil {
		return nil, fmt.Errorf("checksums.txt: %w", err)
	}
	sum := sha256.Sum256(data)
	hexSum := hex.EncodeToString(sum[:])
	if want := checksumFor(string(sums), name); want == "" || want != hexSum {
		return nil, fmt.Errorf("checksum mismatch for %s: refusing it", name)
	}
	if github := r.digests[name]; github != "" && github != hexSum {
		return nil, fmt.Errorf("GitHub digest mismatch for %s: refusing it", name)
	}
	return data, nil
}

func (r Release) fetchByDigest(ctx context.Context, name, url string) ([]byte, error) {
	want, ok := r.digests[name]
	if !ok {
		return nil, fmt.Errorf("release %s has no checksums.txt and GitHub records no digest for %s", r.Version, name)
	}
	data, err := get(ctx, url, 256<<20)
	if err != nil {
		return nil, err
	}
	if sum := sha256.Sum256(data); hex.EncodeToString(sum[:]) != want {
		return nil, fmt.Errorf("checksum mismatch for %s: refusing it", name)
	}
	return data, nil
}

func checksumFor(sums, name string) string {
	for _, line := range strings.Split(sums, "\n") {
		fields := strings.Fields(line)
		if len(fields) == 2 && strings.TrimPrefix(fields[1], "*") == name {
			return fields[0]
		}
	}
	return ""
}

// usedUp is when GitHub answers again, where it refused because the hour's share of questions is spent.
func usedUp(resp *http.Response) (time.Time, bool) {
	if resp.Header.Get("X-RateLimit-Remaining") != "0" {
		return time.Time{}, false
	}
	at, err := strconv.ParseInt(resp.Header.Get("X-RateLimit-Reset"), 10, 64)
	return time.Unix(at, 0), err == nil
}

func get(ctx context.Context, url string, limit int64) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "spinup")
	if token := os.Getenv("GITHUB_TOKEN"); token != "" && strings.HasPrefix(url, "https://api.github.com/") {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		if again, ok := usedUp(resp); ok {
			return nil, fmt.Errorf("GitHub answers no more questions from this network until %s", again.Format("15:04"))
		}
		return nil, fmt.Errorf("GET %s: %s", url, resp.Status)
	}
	if resp.ContentLength > limit {
		return nil, fmt.Errorf("download exceeds %d bytes", limit)
	}
	data, err := io.ReadAll(io.LimitReader(told(ctx, resp), limit+1))
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("download exceeds %d bytes", limit)
	}
	return data, err
}
