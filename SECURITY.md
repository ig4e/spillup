# Security

spinup holds keys that unlock your AI accounts, so please report problems privately: use GitHub's **Report a vulnerability** button on this repo (Security tab). Don't open a public issue.

Include what you found, how to reproduce it, and what an attacker could do with it. You'll get an answer within a week.

How spinup protects the accounts and keys: [docs/DESIGN.md](docs/DESIGN.md) and the Security section of the [README](README.md).

## What your other devices may do

Only devices signed in to your own Tailscale account reach a machine's dashboard. Its **Security** page then sets, for
the dashboard, changes, terminals, files, the screen and the clipboard, whether they are always allowed, allowed on the
same network, asked about once, asked about every time, or off.

- The machine being asked decides: a call that passes through another machine names the device it came from, and one
  that leaves the name out is judged as the machine that made it. Only the few calls machines make to link themselves
  (T3 Code pairing, Sunshine PINs, updates) and reading each other's status go without a question.
- Questions are answered at that machine, on its screen or in its own dashboard, or on the waiting device with the
  dashboard password. A device never answers for itself, and what is off stays off.
- Files are limited to the home folder, resolved by the operating system so no link or `..` leads out of it. Hidden
  files and app data are never listed, read or written, and nothing is ever replaced.
- A program's command line, which can carry keys, and locking, sleep, restart and shut down need the same permission as
  changes.
- HTTPS for your devices is off until you turn it on in Settings: Tailscale's certificate puts the machine's name in
  public certificate logs. It only adds a browser's lock; Tailscale encrypts the connection either way.
- The browser keeps the last answers of a few pages to show them at once: names (of machines, and of files in Downloads), states
  and counts, never a key.
- Any machine that holds the fleet's key is trusted to say which of your devices it is calling for. Keep the key as you
  would a password.
