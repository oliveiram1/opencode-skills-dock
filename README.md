# OpenCode Skills Dock

[![npm version](https://img.shields.io/npm/v/opencode-skills-dock)](https://www.npmjs.com/package/opencode-skills-dock)

An [OpenCode](https://opencode.ai/) TUI plugin that puts your skills in the session sidebar. Browse available skills, see which ones are loaded, and use them without leaving your session.

![Example checkout review in OpenCode with code-review, security-review, and test-coverage in bold above the inactive skills in the sidebar](assets/skills-dock.png)

- Browse skills grouped by scope or source.
- Use a skill, copy a request, or view its details.
- See which skills are loading or used. Open skill details for token estimates.

## Install

Requires OpenCode 2.x. Tested with v2.6.1.

```sh
opencode plugin add opencode-skills-dock
```

Run `/reload` in OpenCode to load the plugin. The install command adds the
package to the `plugins` array in your OpenCode CLI configuration.

If OpenCode reports a Skills Dock load error after you switch from a local
checkout to npm, check the `plugins` array in `cli.json`. Remove the old
checkout path and keep a single `opencode-skills-dock` entry, then run `/reload`.
For local development, use the packaged install below.

## Use the skills sidebar

Open a session in OpenCode and find **Skills** in the sidebar. The section appears when skills are available. If the list fails to load, select **Retry**.

- Select **None**, **Scope**, or **Source** next to **Group By**. **Source** groups skills by author, then falls back to the repository or **Unknown source**.
- Select a skill to send a request immediately with **Use now**, copy its `@` mention, or view its details. To add a skill to a draft, type `@` in the prompt.
- Expand or collapse the skills section and its groups. In the ungrouped view, **Inactive** hides or shows skills that are neither used nor loading.
- **Loading** and a spinner indicate a pending request. They disappear when the request finishes.
- **Used** skills appear in bold after a successful load. Failed requests leave this status unchanged. Successful session compaction clears it.

**View details** shows the estimated size of the selected skill and the combined size of used skills, counting each once. Estimates use instruction length and show **unknown** when content is missing. The percentage compares the estimate with the model's context limit when available. Actual context usage may differ.

## Develop locally

From the repository directory, run:

```sh
bun run install:local
```

The script packs the built plugin, installs that tarball with its peer dependencies under `~/.cache/opencode-skills-dock/local` (or `$XDG_CACHE_HOME/opencode-skills-dock/local` when set), and adds the installed package path to the `plugins` array in `~/.config/opencode/cli.json` (or `$XDG_CONFIG_HOME/opencode/cli.json` when set). This exercises the same package contents and entry point as a published install. It preserves other settings and plugin entries. Run `/reload` in OpenCode to load the plugin. After editing the source, run `bun run install:local` again to rebuild and reinstall it.

Run the checks with:

```sh
bun run test
bun run typecheck
bun run test:package
```

## Publish a release

1. Bump `version` in `package.json`. Once CI passes, merge the change into `main`.
2. Publish a [GitHub release](https://github.com/oliveiram1/opencode-skills-dock/releases/new) from `main`. Use the exact version as the tag, without a `v` prefix.
3. Wait for [Stage npm release](https://github.com/oliveiram1/opencode-skills-dock/actions/workflows/publish.yml) to pass.
4. On npm, open **Staged Packages** and approve the new version with 2FA.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and contribution guidelines. This project is licensed under the [MIT license](LICENSE).
