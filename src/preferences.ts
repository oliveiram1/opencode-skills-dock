import type { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import { parseGroupingMode, type GroupingMode } from "./skills";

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
  const view = preferences(ctx, "view", { open: true });
  const grouping = preferences(ctx, "grouping", {
    mode: "none",
    hideInactive: false,
  });
  return {
    open: () => view.read("open") !== false,
    mode: () => parseGroupingMode(grouping.read("mode")),
    hideInactive: () => grouping.read("hideInactive") === true,
    setOpen: (v: boolean) => view.write("open", v, "Visibility"),
    setMode: (v: GroupingMode) => grouping.write("mode", v, "Grouping"),
    setHideInactive: (v: boolean) =>
      grouping.write("hideInactive", v, "Filter"),
  };
}
