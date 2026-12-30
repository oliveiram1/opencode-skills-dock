/**
 * skills-sidebar — OpenCode 2.x TUI plugin.
 *
 * Adds a "Skills" section to the session sidebar (`sidebar.content` slot), modelled on the built-in MCP section:
 * switchable skill groups, per-session usage, and an estimated context-window share.
 *
 * Compiled before publishing so installed packages do not rely on a TSX transform in node_modules.
 * OpenCode maps `@opentui/solid` / `solid-js` imports to the host's own copies.
 */
import type { Plugin } from "@opencode/plugin/tui";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";
import { createCatalogue } from "./src/catalogue";
import {
  estimateSkillPercent,
  estimateTokens,
  formatTokenSummary,
} from "./src/estimate";
import {
  displayGroups,
  GROUPING_MODES,
  isInactive,
  parseGroupingMode,
  type SkillRow,
} from "./src/skills";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function LoadingSpinner() {
  const [frame, setFrame] = createSignal(0);
  const timer = setInterval(
    () => setFrame((i) => (i + 1) % SPINNER_FRAMES.length),
    80,
  );
  onCleanup(() => clearInterval(timer));
  return <>{SPINNER_FRAMES[frame()]}</>;
}

function settings<T extends object>(
  ctx: Plugin.Context,
  key: string,
  initial: T,
) {
  function connect() {
    try {
      return ctx.storage?.store(key, { initial });
    } catch {
      return undefined;
    }
  }
  const store = connect();
  let writes = Promise.resolve();
  // Serialize writes to the same store. Only the latest save for each field
  // can clear its local value; a failed save leaves that choice in effect.
  return function field<K extends keyof T>(name: K, label: string) {
    const [local, setLocal] = createSignal<T[K]>();
    const read = () => local() ?? store?.[0][name] ?? initial[name];
    let latest: Promise<void>;
    function set(value: T[K]) {
      setLocal(() => value);
      if (!store) return;
      const save = writes.then(() =>
        store[1]((draft) => {
          draft[name] = value;
        }),
      );
      latest = save;
      writes = save.then(
        () => {
          if (latest === save) setLocal(undefined);
        },
        () => {
          if (latest === save)
            ctx.ui.toast.show({
              message: `${label} changed, but could not be saved.`,
              variant: "error",
            });
        },
      );
    }
    return [read, set] as const;
  };
}

function SkillsSection(props: { ctx: Plugin.Context; sessionID: string }) {
  const ctx = props.ctx;
  const theme = () => ctx.theme;

  const view = settings(ctx, "view", { open: true });
  const filters = settings(ctx, "grouping", {
    mode: "none",
    hideInactive: false,
  });
  const [isOpen, setOpen] = view("open", "Visibility");
  const [mode, selectGrouping] = filters("mode", "Grouping");
  const [hidden, selectHideInactive] = filters("hideInactive", "Filter");
  const open = () => isOpen() !== false;
  const hideInactive = () => hidden() === true;
  const grouping = () => parseGroupingMode(mode());
  const toggle = () => setOpen(!open());
  const [closedGroups, setClosedGroups] = createSignal<ReadonlySet<string>>(
    new Set(),
  );
  const toggleGroup = (key: string) =>
    setClosedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const catalogue = createCatalogue(ctx, () => props.sessionID);
  const { groups, limit: contextLimit } = catalogue;
  createEffect(() => {
    if (grouping() === "author") void catalogue.sources().all();
  });

  const collapsible = () => groups().total > 2;
  const visibleGroups = createMemo(() =>
    displayGroups(groups(), grouping(), { hideInactive: hideInactive() }),
  );
  const expanded = () => !collapsible() || open();

  const summary = () => {
    const g = groups();
    const parts = [g.loaded > 0 ? `${g.loaded} used` : `${g.total} available`];
    if (g.active > 0) parts.push(`${g.active} loading`);
    return ` (${parts.join(", ")})`;
  };

  const openSkillActions = async (selected: SkillRow) => {
    const sessionID = props.sessionID;
    const location = catalogue.key();
    const id = selected.skill.id ?? selected.name;
    const invocation = `@${id}`;
    const details = (row: SkillRow) => {
      const skill = row.skill;
      const g = groups();
      const status = row.active
        ? row.loaded
          ? "Loading, Used"
          : "Loading"
        : row.loaded
          ? "Used"
          : "Available";
      return [
        skill.description || "No description available.",
        `Scope: ${row.scope}`,
        `Status: ${status}`,
        skill.content
          ? `Estimated size: ${formatTokenSummary(estimateTokens(skill.content), estimateSkillPercent(skill.content, contextLimit()))}`
          : "Estimated size: unknown",
        ...(g.loaded > 0
          ? [
              `Estimated size of all used skills: ${g.loadedTokens === undefined ? "unknown" : formatTokenSummary(g.loadedTokens, g.loadedPercent)}`,
            ]
          : []),
        ...(skill.location ? [`Path: ${skill.location}`] : []),
      ].join("\n\n");
    };
    let row: SkillRow | undefined = selected;
    let action: string | undefined;
    let back: boolean;
    do {
      action = await ctx.ui.dialog.select({
        title: row.label,
        options: [
          {
            title: "Use now",
            value: "use",
            description: "Send a request to this session",
          },
          {
            title: "Copy to clipboard",
            value: "copy",
            description: invocation,
          },
          { title: "View details", value: "details" },
        ],
      });
      const route = ctx.ui.router?.current();
      if (
        !action ||
        !catalogue.current() ||
        sessionID !== props.sessionID ||
        location !== catalogue.key()
      )
        return;
      if (route && (route.type !== "session" || route.sessionID !== sessionID))
        return;
      row = catalogue
        .rows()
        .find((item) => (item.skill.id ?? item.name) === id);
      if (!row) return;
      back = false;
      if (action === "details") {
        back =
          (await ctx.ui.dialog.confirm({
            title: row.label,
            message: details(row),
            label: { confirm: "Close", cancel: "Back" },
          })) === false;
      }
    } while (back);
    if (action === "copy") {
      try {
        if (!ctx.renderer.copyToClipboardOSC52(invocation))
          throw new Error("Clipboard unavailable");
        ctx.ui.toast.show({
          message: "Invocation sent to terminal clipboard",
          variant: "success",
        });
      } catch {
        ctx.ui.toast.show({
          message:
            "Could not copy. Your terminal may not support clipboard access.",
          variant: "error",
        });
      }
    } else if (action === "use") {
      try {
        if (!ctx.client?.session?.prompt)
          throw new Error("Session prompt unavailable");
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
          message: `Could not send request to use ${row.name}.`,
          variant: "error",
        });
      }
    }
  };

  const Row = (rowProps: { row: SkillRow }) => {
    const row = () => rowProps.row;
    return (
      <box
        flexDirection="row"
        gap={1}
        minWidth={0}
        onMouseUp={() => void openSkillActions(row())}
      >
        <Show
          when={row().active}
          fallback={
            <text
              flexShrink={0}
              style={{
                fg: row().loaded
                  ? theme().text.feedback.success.base
                  : theme().text.muted,
              }}
            >
              •
            </text>
          }
        >
          <text flexShrink={0} fg={theme().text.feedback.warning.base}>
            <LoadingSpinner />
          </text>
        </Show>
        <text
          fg={row().loaded ? theme().text.base : theme().text.muted}
          wrapMode="none"
          truncate
          flexGrow={1}
          flexShrink={1}
          minWidth={0}
        >
          {row().loaded ? <b>{row().label}</b> : row().label}
        </text>
        <Show when={row().active}>
          <text wrapMode="none" flexShrink={0} fg={theme().text.muted}>
            Loading
          </text>
        </Show>
      </box>
    );
  };

  const Group = (groupProps: {
    title: string;
    rows: SkillRow[];
    open: boolean;
    toggle: () => void;
  }) => (
    <Show when={groupProps.rows.length > 0}>
      <box>
        <Show when={groupProps.title}>
          <box
            flexDirection="row"
            gap={1}
            minWidth={0}
            onMouseDown={groupProps.toggle}
          >
            <text
              flexShrink={1}
              minWidth={0}
              wrapMode="none"
              truncate
              fg={theme().text.muted}
            >
              <i>{groupProps.title}</i>
            </text>
            <text flexShrink={0} fg={theme().text.muted}>
              ({groupProps.rows.length})
            </text>
            <text flexShrink={0} fg={theme().text.muted}>
              {groupProps.open ? "▾" : "▸"}
            </text>
          </box>
        </Show>
        <Show when={groupProps.open}>
          <box>
            <For each={groupProps.rows}>{(row) => <Row row={row} />}</For>
          </box>
        </Show>
      </box>
    </Show>
  );

  return (
    <Show when={groups().total > 0 || catalogue.failed()}>
      <box>
        <box
          flexDirection="row"
          gap={1}
          onMouseDown={() => collapsible() && toggle()}
        >
          <Show when={collapsible()}>
            <text fg={theme().text.base}>{open() ? "▼" : "▶"}</text>
          </Show>
          <text fg={theme().text.base}>
            <b>Skills</b>
            <Show when={!expanded()}>
              <span style={{ fg: theme().text.muted }}>{summary()}</span>
            </Show>
          </text>
        </box>
        <Show when={catalogue.failed()}>
          <text
            fg={theme().text.feedback.warning.base}
            onMouseUp={catalogue.retry}
          >
            Sync failed. [Retry]
          </text>
        </Show>
        <Show when={expanded() && groups().total > 0}>
          <box flexDirection="row" flexWrap="wrap" gap={1}>
            <text flexShrink={0} fg={theme().text.muted}>
              Group By:
            </text>
            <For each={GROUPING_MODES}>
              {(mode) => (
                <text
                  flexShrink={0}
                  fg={
                    grouping() === mode.value
                      ? theme().text.base
                      : theme().text.muted
                  }
                  onMouseUp={() => selectGrouping(mode.value)}
                >
                  {grouping() === mode.value ? (
                    <b>[{mode.title}]</b>
                  ) : (
                    mode.title
                  )}
                </text>
              )}
            </For>
          </box>
          <Show
            when={grouping() === "none"}
            fallback={
              <For each={visibleGroups()}>
                {(group) => (
                  <Group
                    title={group.title}
                    rows={group.rows}
                    open={!closedGroups().has(group.key)}
                    toggle={() => toggleGroup(group.key)}
                  />
                )}
              </For>
            }
          >
            <For
              each={visibleGroups()[0]?.rows.filter((row) => !isInactive(row))}
            >
              {(row) => <Row row={row} />}
            </For>
            <Show
              when={
                groups().local.some(isInactive) ||
                groups().global.some(isInactive)
              }
            >
              <box
                flexDirection="row"
                gap={1}
                onMouseDown={() => selectHideInactive(!hideInactive())}
              >
                <text fg={theme().text.muted}>
                  <i>Inactive</i>
                </text>
                <text fg={theme().text.muted}>
                  {hideInactive() ? "▸" : "▾"}
                </text>
              </box>
              <For each={visibleGroups()[0]?.rows.filter(isInactive)}>
                {(row) => <Row row={row} />}
              </For>
            </Show>
          </Show>
        </Show>
      </box>
    </Show>
  );
}

export default {
  id: "skills-sidebar",
  setup(ctx) {
    // Slot claims are appended in registration order (external plugins load after the built-ins),
    // so the section lands below MCP/Todo; OpenCode 2.x has no numeric `order` for claims.
    return ctx.ui.slot({
      append: "sidebar.content",
      render: (props: { sessionID: string }) => (
        <SkillsSection ctx={ctx} sessionID={props.sessionID} />
      ),
    });
  },
} satisfies Plugin.Definition;
