import type { Plugin } from "@opencode/plugin/tui";
import type { Catalogue } from "./catalogue";
import {
  estimateSkillPercent,
  estimateTokens,
  formatTokenSummary,
} from "./estimate";
import type { SkillRow } from "./skills";

function details(catalogue: Catalogue, row: SkillRow) {
  const { skill } = row;
  const totals = catalogue.groups();
  const status = row.active
    ? row.loaded
      ? "Loading, Used"
      : "Loading"
    : row.loaded
      ? "Used"
      : "Available";
  const path = skill.location;
  const lines = [
    skill.description || "No description available.",
    "",
    `Status: ${status}`,
    `Scope: ${row.scope}`,
  ];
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
        {
          title: "Use now",
          value: "use",
          description: "Send a request to this session",
        },
        { title: "Copy to clipboard", value: "copy", description: invocation },
        { title: "View details", value: "details" },
      ],
    });
    const latest = current();
    if (!latest || !action) return;
    if (action === "details") {
      const closed = await ctx.ui.dialog.confirm({
        title: latest.label,
        message: details(catalogue, latest),
        label: { confirm: "Close", cancel: "Back" },
      });
      if (closed === false) continue;
    } else if (action === "copy") copy(ctx, invocation, "Mention");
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
