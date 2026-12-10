# Contributing

## Build and verify

Install [Bun](https://bun.sh/) and the locked dependencies, then run the checks:

```sh
bun install --frozen-lockfile
bun run test
bun run typecheck
bun run test:package
bun run test:host
```

`npm pack` runs `bun run build` to compile Solid JSX and bundle the local helpers into `dist/tui.js`. OpenTUI and Solid remain external so OpenCode can use its own runtime copies. Published packages do not rely on a TSX transform inside `node_modules`.

`bun run test:package` installs the tarball in a temporary directory outside the checkout. It imports the TUI entry point without a JSX preload, then runs the sidebar render-and-click tests against the installed package. This check requires npm registry access to install peer dependencies.

`bun run test:host` requires Python 3, `tar`, and an installed OpenCode CLI. It packs the plugin, starts OpenCode in a private server and pseudo-terminal with isolated configuration and data, then checks the skill list, grouping, visibility, and details dialog. It sends no model prompt and removes its temporary project and state. OpenCode startup may still access the network. The check does not change your OpenCode configuration or sessions.

The unit and package tests enable Solid's client runtime with `--conditions=browser`. They use a test renderer rather than a running OpenCode host.
