# View skill details

Selecting a skill opens its action menu. View details shows its description and path without sending a prompt.

## Sub-features

- `details`: open a skill's details dialog.

## How to get to it

Open a session sidebar, select a skill, and choose View details.

## Driving it with the host check

Run `bun run test:host`. The helper selects `dock-fixture` and View details. Look for `PASS: fixture details dialog shows its description`.

## Gotchas

The check does not choose Use now, copy to the clipboard, or make a model request.
