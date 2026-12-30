import type { Plugin } from "@opencode/plugin/tui";
import type { Catalogue } from "./catalogue";
import {
  estimateSkillPercent,
  estimateTokens,
  formatTokenSummary,
} from "./estimate";
import type { SkillRow } from "./skills";

function describe(row: SkillRow) {
  const description =
    row.skill.description?.replace(/\s+/g, " ").trim() ||
    "No description available.";
  return description.length > 84
    ? `${description.slice(0, 81)}...`
    : description;
}

function details(
  ctx: Plugin.Context,
  catalogue: Catalogue,
  row: SkillRow,
  source: string,
) {
  const { skill } = row;
  const totals = catalogue.groups();
  const status = row.active
    ? row.loaded
      ? "Loading, Used"
      : "Loading"
    : row.loaded
      ? "Used"
      : "Available";
  const path =
    skill.location && (ctx.ui.format?.path(skill.location) ?? skill.location);
  const lines = [
    skill.description || "No description available.",
    "",
    `Status: ${status}`,
    `Scope: ${row.scope}`,
    `Source: ${source}`,
  ];
  if (
    row.lastUsed !== undefined &&
    Number.isFinite(new Date(row.lastUsed).getTime())
  ) {
    const previous = row.loaded ? "" : " (before compaction)";
    lines.push(
      `Last used: ${new Date(row.lastUsed).toLocaleString()}${previous}`,
    );
  }
  const size = skill.content
    ? formatTokenSummary(
        estimateTokens(skill.content),
        estimateSkillPercent(skill.content, catalogue.limit()),
      )
    : "unknown";
  lines.push("", `Estimated size: ${size}`);
  if (totals.loaded)
    lines.push(
      `Estimated size of all used skills: ${totals.loadedTokens === undefined ? "unknown" : formatTokenSummary(totals.loadedTokens, totals.loadedPercent)}`,
    );
  if (path) lines.push("", `Path: ${path}`);
  return lines.join("\n");
}

function preview(ctx: Plugin.Context, row: SkillRow) {
  const dialog = ctx.ui.dialog;
  return new Promise<boolean>((resolve) => {
    let back = false;
    dialog.show(
      () => (
        <box gap={1} padding={1}>
          <text fg={ctx.theme.text.base}>
            <b>{row.label}</b>
          </text>
          <scrollbox
            focused
            maxHeight={Math.max(3, Math.floor(ctx.renderer.height * 0.65))}
          >
            <text fg={ctx.theme.text.base} wrapMode="word">
              {row.skill.content}
            </text>
          </scrollbox>
          <box flexDirection="row" gap={2}>
            <text
              fg={ctx.theme.text.base}
              onMouseUp={() => {
                back = true;
                dialog.clear();
              }}
            >
              [Back]
            </text>
            <text fg={ctx.theme.text.muted}>↑↓ Scroll Esc Close</text>
          </box>
        </box>
      ),
      () => resolve(back),
    );
    dialog.set({ size: "large" });
  });
}

function copy(ctx: Plugin.Context, text: string, label: string) {
  try {
    if (ctx.renderer.copyToClipboardOSC52(text)) {
      ctx.ui.toast.show({
        message: `${label} sent to terminal clipboard`,
        variant: "success",
      });
      return;
    }
  } catch {
    /* Terminals may reject clipboard writes. */
  }
  ctx.ui.toast.show({
    message: "Could not copy. Your terminal may not support clipboard access.",
    variant: "error",
  });
}

export async function openActions(
  ctx: Plugin.Context,
  catalogue: Catalogue,
  selected: SkillRow,
) {
  const sessionID = catalogue.sessionID();
  const key = catalogue.key();
  const id = selected.skill.id ?? selected.name;
  const invocation = `@${id}`;
  function current() {
    if (
      !catalogue.current() ||
      sessionID !== catalogue.sessionID() ||
      key !== catalogue.key()
    )
      return;
    const route = ctx.ui.router?.current();
    if (route && (route.type !== "session" || route.sessionID !== sessionID))
      return;
    return catalogue.rows().find((row) => (row.skill.id ?? row.name) === id);
  }
  while (true) {
    const row = current();
    if (!row) return;
    const action = await ctx.ui.dialog.select({
      title: row.label,
      options: [
        { title: "View details", value: "details", description: describe(row) },
        {
          title: "Preview instructions",
          value: "preview",
          disabled: !row.skill.content,
          description: row.skill.content
            ? undefined
            : "Instructions unavailable",
        },
        { title: "Copy @mention", value: "copy", description: invocation },
        {
          title: "Copy file path",
          value: "path",
          disabled: !row.skill.location,
          description: row.skill.location ? undefined : "Path unavailable",
        },
        {
          title: "Send now",
          value: "use",
          description: "Sends immediately to this session",
        },
      ],
    });
    const latest = current();
    if (!latest || !action) return;
    if (action === "details") {
      const source = await catalogue.sources().resolve(latest.skill);
      const fresh = current();
      if (!fresh) return;
      const closed = await ctx.ui.dialog.confirm({
        title: fresh.label,
        message: details(
          ctx,
          catalogue,
          fresh,
          source.author ?? source.repository ?? "Unknown source",
        ),
        label: { confirm: "Close", cancel: "Back" },
      });
      if (closed === false) continue;
    } else if (action === "preview" && latest.skill.content) {
      if (await preview(ctx, latest)) continue;
    } else if (action === "copy") copy(ctx, invocation, "Mention");
    else if (action === "path" && latest.skill.location)
      copy(ctx, latest.skill.location, "Path");
    else if (action === "use") {
      try {
        await ctx.client.session.prompt({
          sessionID,
          text: invocation,
          skills: [
            {
              id,
              mention: { start: 0, end: invocation.length, text: invocation },
            },
          ],
        });
      } catch {
        ctx.ui.toast.show({
          message: `Could not send request to use ${latest.name}.`,
          variant: "error",
        });
      }
    }
    return;
  }
}

export async function browse(ctx: Plugin.Context, catalogue: Catalogue) {
  const sessionID = catalogue.sessionID();
  const key = catalogue.key();
  const valid = () => {
    const route = ctx.ui.router.current();
    return (
      catalogue.current() &&
      route.type === "session" &&
      route.sessionID === sessionID &&
      catalogue.key() === key
    );
  };
  if (!catalogue.rows().length) await catalogue.refresh();
  if (!valid()) return;
  if (!catalogue.rows().length) {
    ctx.ui.toast.show(
      catalogue.failed()
        ? {
            message: "Could not load skills. Try Browse skills again.",
            variant: "error",
          }
        : { message: "No skills available.", variant: "info" },
    );
    return;
  }
  await catalogue.sources().all();
  if (!valid()) return;
  const options = catalogue.rows().map((row) => ({
    title: row.label,
    description: describe(row),
    footer: row.scope,
    value: row,
  }));
  const selected = await ctx.ui.dialog.select({
    title: "Browse skills",
    placeholder: "Search name, description or source",
    options,
    search: (query, choices) => {
      const terms = query.toLowerCase().trim().split(/\s+/);
      return choices.filter(({ value: row }) => {
        const s = row.skill;
        const text = [s.name, s.id, s.description, s.author, s.repository]
          .join(" ")
          .toLowerCase();
        return terms.every((term) => text.includes(term));
      });
    },
  });
  if (selected && valid()) await openActions(ctx, catalogue, selected);
}
