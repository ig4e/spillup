package release

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"path"
	"strings"
	"time"
)

// GitHub's API answers sixty anonymous questions an hour for everyone behind one connection. Its pages have no such
// limit, and say the newest version by where "latest" leads. Tests replace both.
var (
	apiHost  = "https://api.github.com"
	pageHost = "https://github.com"
)

const versionWithin = 10 * time.Second

// LatestVersion is the newest release's version, without its files.
func LatestVersion(ctx context.Context, repo string) (string, error) {
	tag, err := latestTag(ctx, repo)
	return strings.TrimPrefix(tag, "v"), err
}

func latestTag(ctx context.Context, repo string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, versionWithin)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, pageHost+"/"+repo+"/releases/latest", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "spinup")
	client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	_, tag, found := strings.Cut(resp.Header.Get("Location"), "/"+repo+"/releases/tag/")
	if !found || tag == "" || tag != path.Base(tag) {
		return "", fmt.Errorf("GitHub didn't say what the newest %s is (%s)", repo, resp.Status)
	}
	return tag, nil
}

// fromPage finds the newest release without the API: its checksums.txt names every file, and is what they're checked by.
func fromPage(ctx context.Context, repo string) (Release, error) {
	tag, err := latestTag(ctx, repo)
	if err != nil {
		return Release{}, err
	}
	base := pageHost + "/" + repo + "/releases/download/" + tag + "/"
	sums, err := get(ctx, base+checksums, 1<<20)
	if err != nil {
		return Release{}, err
	}
	rel := Release{Version: strings.TrimPrefix(tag, "v"), assets: map[string]string{checksums: base + checksums}, digests: map[string]string{}}
	for _, line := range strings.Split(string(sums), "\n") {
		if f := strings.Fields(line); len(f) == 2 {
			name := strings.TrimPrefix(f[1], "*")
			rel.assets[name] = base + name
		}
	}
	if len(rel.assets) == 1 {
		return Release{}, errors.New(checksums + " names no files")
	}
	return rel, nil
}
