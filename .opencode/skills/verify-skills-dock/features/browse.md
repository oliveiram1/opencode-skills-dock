# Browse skills

The session sidebar lists skills available at the session's location.

## Sub-features

- `sidebar-list`: show a project skill in the Skills section.

## How to get to it

Open a session with an available skill and show its sidebar.

## Driving it with the host check

Run `bun run test:host`. The helper creates `dock-fixture` and opens an isolated session. Look for `PASS: fixture skill appears in the sidebar`.

## Gotchas

The check uses a private fixture, not the user's configured skills.
