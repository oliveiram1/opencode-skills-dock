# Filter and group skills

The sidebar can hide inactive skills and group the list by scope.

## Sub-features

- `inactive`: hide and show inactive skills.
- `scope`: show the Local group.

## How to get to it

Open the Skills section in a session sidebar.

## Driving it with the host check

Run `bun run test:host`. The helper toggles Inactive, then selects Scope. Look for the two `PASS` lines for visibility and scope grouping.

## Gotchas

This checks the current TUI's rendering and controls, not persistence across restarts.
