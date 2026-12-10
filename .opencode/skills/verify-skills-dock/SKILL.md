---

name: verify-skills-dock
description: Verify Skills Dock against an isolated OpenCode TUI.
---

# Verify Skills Dock

## Doctor

From the repository root, run `opencode --version` and `command -v bun npm python3 tar`. The host check uses that `opencode` executable, not the user's running service. Install the locked dependencies with `bun install --frozen-lockfile` if needed.

## Launch and drive

Run the check and retain its output outside the checkout:

```bash
set -eu
set -o pipefail
evidence="$(mktemp -d "${TMPDIR:-/tmp}/skills-dock-evidence.XXXXXX")"
printf 'Evidence: %s\n' "$evidence/host.log"
bun run test:host 2>&1 | tee "$evidence/host.log"
```

The helper packs the current checkout, creates a fixture project and isolated home, configuration, cache and data directories, creates a session, and starts a private OpenCode TUI in a pseudo-terminal. It does not submit a model prompt. Startup may still access the network.

## Evidence

The log must show the OpenCode version and four `PASS` lines. They cover the fixture in the sidebar, hiding and showing inactive skills, grouping by scope, and opening the fixture's details. On failure, the helper prints the final terminal screen. See [the feature map](features/README.md).

## Cleanup

The helper terminates the process group it started and removes its temporary project and OpenCode state on success or failure. It does not touch the user's configuration or sessions. The separately created evidence directory remains until you remove it.

## Helpers

`bun run test:host` invokes `python3 scripts/check-host.py`. It requires `opencode`, Bun, npm, Python 3, and `tar` on `PATH`.
