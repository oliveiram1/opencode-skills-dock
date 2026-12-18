# Security Policy

## Supported versions

Only the latest published release of `opencode-skills-dock` receives security fixes.

## Reporting a vulnerability

Please report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/oliveiram1/opencode-skills-dock/security/advisories/new). Do not open a public issue for security problems.

Include the plugin version, your OpenCode version, and steps to reproduce. I aim to acknowledge reports within 2 days. If the report is accepted, I will work on a fix and credit you in the advisory unless you prefer otherwise. If it is declined, I will explain why.

## Scope

Skills Dock runs inside your OpenCode TUI. It reads skill files from your skill directories and runs `git config --get remote.origin.url` in a skill's repository to label its source. It makes no network requests and has no runtime dependencies.
