package main

import (
	"context"
	"time"
)

// desktopJob is something only a program in the signed-in desktop can do; the service often runs outside it.
type desktopJob struct {
	// Question asks the user yes or no, and Lock locks the screen; otherwise the job is about the clipboard:
	// Write puts Text there.
	Question string `json:"question,omitempty"`
	Lock     bool   `json:"lock,omitempty"`
	Write    bool   `json:"write,omitempty"`
	Text     string `json:"text,omitempty"`
}

type desktopReply struct {
	Text   string `json:"text,omitempty"`
	Yes    bool   `json:"yes,omitempty"`
	Failed bool   `json:"failed,omitempty"`
}

const (
	clipboardJobWithin = 6 * time.Second
	questionWithin     = 2 * time.Minute
)

func (j desktopJob) within() time.Duration {
	if j.Question != "" {
		return questionWithin
	}
	return clipboardJobWithin
}

// run does the job in this process's own desktop.
func (j desktopJob) run(ctx context.Context) (desktopReply, error) {
	switch {
	case j.Question != "":
		yes, err := askYesNo(ctx, j.Question)
		return desktopReply{Yes: yes}, err
	case j.Lock:
		return desktopReply{}, lockDesktop(ctx)
	case j.Write:
		return desktopReply{}, writeClipboard(ctx, j.Text)
	}
	text, err := readClipboard(ctx)
	return desktopReply{Text: text}, err
}

func desktopClipboard(ctx context.Context) (string, error) {
	reply, err := inDesktop(ctx, desktopJob{})
	return reply.Text, err
}

func setDesktopClipboard(ctx context.Context, text string) error {
	_, err := inDesktop(ctx, desktopJob{Write: true, Text: text})
	return err
}
