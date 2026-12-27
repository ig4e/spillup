# spinup

This repo is the single source of truth for the user's machines: how each is set up, the shared Claude Code / Codex config, the skills every agent gets, and the accounts service that shares AI accounts between machines. The Go command `spinup` applies it; `spinup --help` lists the commands. Terms: [GLOSSARY.md](GLOSSARY.md).

## Tasks

- **Check a machine** ("is everything OK?"): `spinup doctor`; each problem prints its fix.
- **Set up, add or repair a machine**: `spinup setup <name>` on it, with a name the user chose (never an example name like `pc`). Add `--hub` for the machine that normally holds the accounts, `--standby` for one that takes over while the hub is off. Then follow [docs/SETUP.md](docs/SETUP.md) end to end. There is no machine list in the repo: Tailscale is the list, `spinup machines` prints it.
- **Change skills**: `spinup skills list | add <owner/repo> <skill> | remove <skill> | manual <skill> | auto <skill>`; they edit the user's library (`~/.spinup`, [docs/LIBRARY.md](docs/LIBRARY.md)). spinup's suggested list is `skills/skills.json`; stack rules: `skills/per-repo.json`, applied by `spinup repo <path> --apply`. See [skills/README.md](skills/README.md).
- **Prepare a project repo for agents**: `spinup repo <path>` reports, `--apply` changes; commit the result in that repo.
- **Add a dev tool to every machine**: add it to `tools.json`, then `spinup tools`.
- **Change personal agent behaviour**: edit the library's `AGENTS.md`, then `spinup agents`. Models, effort and limits stay in each tool's local settings. `agents/` contains shared guidelines and optional templates for forks, not a contributor's personal preferences. See [docs/AGENT-CONFIG.md](docs/AGENT-CONFIG.md).
- **The accounts** (hub/standby failover without logging accounts out): [docs/SERVICE.md](docs/SERVICE.md); design and safety rules: [docs/DESIGN.md](docs/DESIGN.md).
- **Proxy or T3 Code wiring**: [docs/T3-PROXY.md](docs/T3-PROXY.md).

## Code

- `cmd/spinup` is only the CLI (kong): one file per command, printing and prompts. Each capability is its own package in `internal/`: `tailnet`, `tools`, `skills`, `agentconfig`, `project`, `doctor`, the accounts (`service`, `leadership`, `logins`, `proxy`, `api`), and the shared `host` (where things live), `shell` (running programs), `source` (spinup's data: a checkout, or the copy built into the binary), `library` (the user's own: `~/.spinup`), `release`, `config`.
- What other devices may do is the pure `internal/access`; every dashboard route goes through `gated` in `internal/webui/access.go`, so a new one asks before it answers.
- A doctor finding that isn't OK carries the `Action` that settles it (`doctor_test.go` fails on one that doesn't).
- The AI tools an MCP server can be turned on in are listed in `internal/mcp/clients.go`; a tool with a JSON settings file needs only an entry there, and `internal/jsonedit` changes that file without touching the rest of it.
- Leadership policy is the pure `internal/leadership`; any change there needs a case in its table test, and `internal/service/machine_test.go` must keep "never two proxies at once". Wire shapes live only in `internal/api`.
- The dashboard (`spinup ui`) is `internal/webui` (localhost-only HTTP API + the embedded build) and its React source in `web/`; `cmd/spinup/uibackend.go` gives it the same units the commands use. Its JSON shapes live in `internal/webui/wire.go` and `web/src/lib/types.ts`; keep them in step. `web/src/components/liquid-glass/` is [Liquid Glass UI](https://liquidglass.onemorethink.dev/docs/ai) copied byte for byte (MIT): never edit it; use its props and classes, and prefer its components to new ones. The look follows iOS and macOS 27: glass only on what floats (a page's bar, menus, dialogs, the tab bar), flat controls in the page (`Button` and `Segmented` choose by where they stand), one line per row, and a widget or skeleton keeps its size whatever is in it. The bar belongs to the window (`PageBar` puts a page's title and controls into it), and sibling views only swap content under it (`Swap`). Glass shaders take some graphics drivers minutes, so `web/src/lib/glass-ready.ts` has a worker compile them before any glass is on the page; when a page starts using new kinds of glass, add their parts to `glass-programs.ts`. What `web/src/lib/saved.ts` keeps in the browser must never hold a key. Build the dashboard with `npm --prefix web ci && npm --prefix web run build` before `go build` (without it the binary serves a "not built" page).
- Check with `go vet ./... && go test ./...`; CI also cross-builds every release target.

## Rules

- Installed instructions combine shared guidelines with the user's library. Edit the appropriate source, then re-run the command. Keep personal settings local; shared templates only replace keys explicitly listed in them.
- Secrets stay on machines (`secrets.json` next to the proxy, printed by `spinup keys`). Commit only files without keys or tokens.
- This repo is public: nothing personal (names, IPs, paths, emails, project names). The user's own skills and instructions go in their library ([docs/LIBRARY.md](docs/LIBRARY.md)); personal notes about this repo's machines go in the git-ignored `local/` if it exists (update `local/MACHINES.md` after setting up or changing a machine).
- Go: standard library plus `golang.org/x/{sys,term}` and `kong`; no cgo (cross-built for every OS).
- Clean code: one unit, one job; pure rules with thin adapters; export only what callers use; typed outcomes instead of boolean bags; name things instead of inlining them. No comment unless the code can't say it, and no divider comments (`conventions_test.go` fails on them): a file that needs sections becomes several files.
- Commands are idempotent; re-running one is the way to repair.
