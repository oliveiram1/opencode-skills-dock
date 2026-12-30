import type { Plugin } from "@opencode/plugin/tui";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Index,
  on,
  onCleanup,
  Show,
} from "solid-js";
import { openActions } from "./actions";
import type { Catalogue } from "./catalogue";
import { createPreferences } from "./preferences";
import {
  displayGroups,
  GROUPING_MODES,
  isInactive,
  type SkillRow,
  SORT_MODES,
} from "./skills";

function LoadingSpinner() {
  const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
  const [frame, setFrame] = createSignal(0);
  const timer = setInterval(() => setFrame((i) => (i + 1) % frames.length), 80);
  onCleanup(() => clearInterval(timer));
  return <>{frames[frame()]}</>;
}

type SidebarProps = { ctx: Plugin.Context; catalogue: Catalogue };

function Row(props: SidebarProps & { row: SkillRow }) {
  const text = () => props.ctx.theme.text;
  return (
    <box
      flexDirection="row"
      gap={1}
      minWidth={0}
      onMouseUp={() => void openActions(props.ctx, props.catalogue, props.row)}
    >
      <Show
        when={props.row.active}
        fallback={
          <text
            flexShrink={0}
            fg={props.row.loaded ? text().feedback.success.base : text().muted}
          >
            •
          </text>
        }
      >
        <text flexShrink={0} fg={text().feedback.warning.base}>
          <LoadingSpinner />
        </text>
      </Show>
      <text
        fg={props.row.loaded ? text().base : text().muted}
        wrapMode="none"
        truncate
        flexGrow={1}
        flexShrink={1}
        minWidth={0}
      >
        {props.row.loaded ? <b>{props.row.label}</b> : props.row.label}
      </text>
      <Show when={props.row.active}>
        <text wrapMode="none" flexShrink={0} fg={text().muted}>
          Loading
        </text>
      </Show>
    </box>
  );
}

function Modes<T extends string>(props: {
  ctx: Plugin.Context;
  title: string;
  options: readonly { value: T; title: string }[];
  value: T;
  select: (option: T) => void;
}) {
  return (
    <box flexDirection="row" flexWrap="wrap" gap={1}>
      <text flexShrink={0} fg={props.ctx.theme.text.muted}>
        {props.title}:
      </text>
      <For each={props.options}>
        {(option) => (
          <text
            flexShrink={0}
            fg={
              props.value === option.value
                ? props.ctx.theme.text.base
                : props.ctx.theme.text.muted
            }
            onMouseUp={() => props.select(option.value)}
          >
            {props.value === option.value ? (
              <b>[{option.title}]</b>
            ) : (
              option.title
            )}
          </text>
        )}
      </For>
    </box>
  );
}

function GroupHeading(props: {
  ctx: Plugin.Context;
  title: string;
  count: number;
  open: boolean;
  toggle: () => void;
}) {
  return (
    <box flexDirection="row" gap={1} minWidth={0} onMouseDown={props.toggle}>
      <text
        flexShrink={1}
        minWidth={0}
        wrapMode="none"
        truncate
        fg={props.ctx.theme.text.muted}
      >
        <i>{props.title}</i>
      </text>
      <text flexShrink={0} fg={props.ctx.theme.text.muted}>
        ({props.count}) {props.open ? "▾" : "▸"}
      </text>
    </box>
  );
}

export function SkillsSection(props: SidebarProps) {
  const { ctx, catalogue } = props;
  const prefs = createPreferences(ctx);
  const groups = catalogue.groups;
  const [closed, setClosed] = createSignal<ReadonlySet<string>>(new Set());
  function toggle(key: string) {
    const next = new Set(closed());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setClosed(next);
  }
  createEffect(
    on(catalogue.key, () => {
      void catalogue.refresh();
    }),
  );
  createEffect(() => {
    if (prefs.mode() === "author") void catalogue.sources().all();
  });
  const visible = createMemo(() =>
    displayGroups(groups(), prefs.mode(), { sort: prefs.sort() }),
  );
  const flat = createMemo(() => visible()[0]?.rows ?? []);
  const inactive = createMemo(() => flat().filter(isInactive));
  const collapsible = () => groups().total > 2;
  const expanded = () => !collapsible() || prefs.open();
  const summary = () => {
    const g = groups();
    if (expanded()) return `${g.loaded}/${g.total} used`;
    const count = g.loaded ? `${g.loaded} used` : `${g.total} available`;
    return g.active ? `${count}, ${g.active} loading` : count;
  };
  const renderRow = (row: () => SkillRow) => (
    <Row ctx={ctx} catalogue={catalogue} row={row()} />
  );
  async function settings() {
    const action = await ctx.ui.dialog.select({
      title: "Skills sidebar",
      options: [
        {
          title: prefs.compact() ? "Show grouping and sorting" : "Compact mode",
          value: "layout",
        },
        ...GROUPING_MODES.map((mode) => ({
          title: `Group: ${mode.title}`,
          value: mode.value,
        })),
        ...SORT_MODES.map((mode) => ({
          title: `Sort: ${mode.title}`,
          value: mode.value,
        })),
      ],
    });
    if (action === "layout") prefs.setCompact(!prefs.compact());
    const mode = GROUPING_MODES.find((m) => m.value === action);
    if (mode) prefs.setMode(mode.value);
    const sort = SORT_MODES.find((m) => m.value === action);
    if (sort) prefs.setSort(sort.value);
  }
  return (
    <Show when={groups().total || catalogue.failed()}>
      <box>
        <box flexDirection="row" gap={1}>
          <box
            flexDirection="row"
            gap={1}
            flexGrow={1}
            flexShrink={1}
            minWidth={0}
            onMouseDown={() => collapsible() && prefs.setOpen(!prefs.open())}
          >
            <Show when={collapsible()}>
              <text fg={ctx.theme.text.base}>{expanded() ? "▼" : "▶"}</text>
            </Show>
            <text flexShrink={0} fg={ctx.theme.text.base}>
              <b>Skills</b>
            </text>
            <Show when={groups().total > 0}>
              <text
                wrapMode="none"
                truncate
                flexShrink={1}
                minWidth={0}
                fg={ctx.theme.text.muted}
              >
                {summary()}
              </text>
            </Show>
          </box>
          <Show when={expanded() && groups().total > 0}>
            <text
              fg={ctx.theme.text.muted}
              flexShrink={0}
              onMouseUp={() => void settings()}
            >
              [···]
            </text>
          </Show>
        </box>
        <Show when={catalogue.failed()}>
          <text
            fg={ctx.theme.text.feedback.warning.base}
            onMouseUp={() => void catalogue.refresh()}
          >
            Sync failed. [Retry]
          </text>
        </Show>
        <Show when={expanded() && groups().total > 0}>
          <Show when={!prefs.compact()}>
            <Modes
              ctx={ctx}
              title="Group"
              options={GROUPING_MODES}
              value={prefs.mode()}
              select={prefs.setMode}
            />
            <Modes
              ctx={ctx}
              title="Sort"
              options={SORT_MODES}
              value={prefs.sort()}
              select={prefs.setSort}
            />
          </Show>
          <Show
            when={prefs.mode() === "none"}
            fallback={
              <For each={visible()}>
                {(group) => (
                  <box>
                    <GroupHeading
                      ctx={ctx}
                      title={group.title}
                      count={group.rows.length}
                      open={!closed().has(group.key)}
                      toggle={() => toggle(group.key)}
                    />
                    <Show when={!closed().has(group.key)}>
                      <Index each={group.rows}>{renderRow}</Index>
                    </Show>
                  </box>
                )}
              </For>
            }
          >
            <Index each={flat().filter((row) => !isInactive(row))}>
              {renderRow}
            </Index>
            <Show when={inactive().length > 0}>
              <GroupHeading
                ctx={ctx}
                title="Inactive"
                count={inactive().length}
                open={!prefs.hideInactive()}
                toggle={() => prefs.setHideInactive(!prefs.hideInactive())}
              />
              <Show when={!prefs.hideInactive()}>
                <Index each={inactive()}>{renderRow}</Index>
              </Show>
            </Show>
          </Show>
        </Show>
      </box>
    </Show>
  );
}
