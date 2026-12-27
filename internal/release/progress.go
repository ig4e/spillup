package release

import (
	"context"
	"io"
	"net/http"
)

type progressKey struct{}

// WithProgress has downloads under ctx tell how many of their bytes are here.
func WithProgress(ctx context.Context, tell func(done, of int64)) context.Context {
	return context.WithValue(ctx, progressKey{}, tell)
}

func told(ctx context.Context, resp *http.Response) io.Reader {
	tell, ok := ctx.Value(progressKey{}).(func(done, of int64))
	if !ok {
		return resp.Body
	}
	return &counted{r: resp.Body, of: resp.ContentLength, tell: tell}
}

type counted struct {
	r        io.Reader
	done, of int64
	tell     func(done, of int64)
}

func (c *counted) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.done += int64(n)
	c.tell(c.done, c.of)
	return n, err
}
