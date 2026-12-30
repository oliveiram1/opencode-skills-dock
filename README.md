# OpenCode Skills Dock

[![npm version](https://img.shields.io/npm/v/opencode-skills-dock)](https://www.npmjs.com/package/opencode-skills-dock)

An [OpenCode](https://opencode.ai/) TUI plugin that puts your skills in the session sidebar. Browse available skills, see which ones are loaded, and use them without leaving your session.

![Example checkout review in OpenCode with code-review, security-review, and test-coverage in bold above the inactive skills in the sidebar](assets/skills-dock.png)

- Search skills by name, ID, description, or source, even with the sidebar hidden.
- Preview instructions, copy a mention or file path, or send a skill request.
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

Open a session and choose **Browse skills** from the command palette. Search by name, ID, description, or source. Select a result to open its actions. Search includes skills in collapsed groups.

The **Skills** sidebar shows how many available skills you have used. If the list fails to load, select **Retry**. An empty list hides the section.

- **Group** by **Scope** or **Source**, or choose **None**. Source uses the author, then the repository, then **Unknown source**.
- **Sort** by **Recent** for loading skills first, followed by most recently used skills. **Name** sorts alphabetically. **Size** puts the largest estimated instructions first and unknown sizes last. In the ungrouped view, **Inactive** keeps unused skills in a separate collapsible list with a count.
- Select **[···]** in the header to turn on **Compact mode**. This hides the Group and Sort rows. Use the same menu to change either setting or restore the rows.
- **Loading** and a spinner indicate a pending request. They disappear when the request finishes.
- **Used** skills appear in bold after a successful load. Failed requests leave this status unchanged. Successful session compaction clears it.

### Skill actions

Select a skill in the sidebar or search results. **Send now** immediately sends a request to the session. To add a skill to an existing draft, type `@` in the prompt and select the skill there. **Copy @mention** copies the reference as plain text. **Copy file path** copies the full path when available.

Choose **Preview instructions** to read the skill without invoking it. Use the arrow keys to scroll, **Back** to return to the actions, or Escape to close.

**View details** shows the source, scope, last successful use when known, and estimated sizes for this skill and all used skills. Earlier use is marked **before compaction** and excluded from the total. Estimates use instruction length, count each used skill once, and show **unknown** when content is missing. The percentage compares the estimate with the model's context limit when available. Actual context usage may differ.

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
