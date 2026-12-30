import type { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import {
  parseGroupingMode,
  SORT_MODES,
  type GroupingMode,
  type SortMode,
} from "./skills";

// Writes to one store run in order. Each field keeps its latest local value
// until that particular write succeeds, including when storage is unavailable.
function preferences<T extends object>(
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
  const [local, setLocal] = createSignal<Partial<T>>({});
  let writes = Promise.resolve();
  const revisions = new Map<keyof T, number>();
  function read<K extends keyof T>(field: K) {
    return local()[field] ?? store?.[0][field] ?? initial[field];
  }
  function write<K extends keyof T>(field: K, value: T[K], label: string) {
    setLocal((old) => ({ ...old, [field]: value }));
    if (!store) return;
    const revision = (revisions.get(field) ?? 0) + 1;
    revisions.set(field, revision);
    writes = writes.then(async () => {
      try {
        await store[1]((draft) => {
          draft[field] = value;
        });
        if (revisions.get(field) === revision)
          setLocal((old) => ({ ...old, [field]: undefined }));
      } catch {
        if (revisions.get(field) === revision)
          ctx.ui.toast.show({
            message: `${label} changed, but could not be saved.`,
            variant: "error",
          });
      }
    });
  }
  return { read, write };
}

export function createPreferences(ctx: Plugin.Context) {
  const view = preferences(ctx, "view", { open: true, compact: false });
  const grouping = preferences(ctx, "grouping", {
    mode: "none",
    hideInactive: false,
    sort: "recent",
  });
  return {
    open: () => view.read("open") !== false,
    compact: () => view.read("compact") === true,
    mode: () => parseGroupingMode(grouping.read("mode")),
    sort: () =>
      SORT_MODES.find((option) => option.value === grouping.read("sort"))
        ?.value ?? "recent",
    hideInactive: () => grouping.read("hideInactive") === true,
    setOpen: (v: boolean) => view.write("open", v, "Visibility"),
    setCompact: (v: boolean) => view.write("compact", v, "Layout"),
    setMode: (v: GroupingMode) => grouping.write("mode", v, "Grouping"),
    setSort: (v: SortMode) => grouping.write("sort", v, "Sort order"),
    setHideInactive: (v: boolean) =>
      grouping.write("hideInactive", v, "Filter"),
  };
}
