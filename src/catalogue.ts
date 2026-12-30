import type { Plugin } from "@opencode/plugin/tui";
import { homedir } from "node:os";
import { createMemo, createSignal, onCleanup } from "solid-js";
import { contextLimitFor, lastAssistantModel } from "./context";
import { createProvenanceResolver, resolveCurrentSkills } from "./provenance";
import {
  buildGroups,
  normalizeSkills,
  extractSkillList,
  type SkillInfo,
} from "./skills";
import { deriveUsage } from "./usage";

function optional<T>(read: () => T) {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function sameSkills(a: SkillInfo[], b: SkillInfo[]) {
  return (
    a.length === b.length &&
    a.every((s, i) => {
      const other = b[i];
      return (
        s.id === other.id &&
        s.name === other.name &&
        s.content === other.content &&
        s.location === other.location &&
        s.description === other.description &&
        s.author === other.author &&
        s.repository === other.repository
      );
    })
  );
}

export function createCatalogue(ctx: Plugin.Context, sessionID: () => string) {
  const location = () =>
    optional(() => ctx.data.session.get(sessionID()))?.location ?? ctx.location;
  const key = createMemo(() => JSON.stringify(location() ?? null));
  const [fallback, setFallback] = createSignal<{
    key: string;
    items: unknown[];
  }>();
  const [failed, setFailed] = createSignal<string>();
  let revision = 0;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const current = () => !disposed;
  async function refresh() {
    const request = ++revision;
    const target = key();
    const loc = location();
    const valid = () => current() && revision === request && target === key();
    setFailed(undefined);
    try {
      if (ctx.data.location?.skill?.sync)
        await ctx.data.location.skill.sync(loc);
      else if (ctx.client?.skill?.list) {
        const items = extractSkillList(
          await ctx.client.skill.list({ location: loc }),
        );
        if (!items) throw new Error("Invalid skill list");
        if (valid()) setFallback({ key: target, items });
      }
    } catch {
      if (valid()) setFailed(target);
    }
  }
  const items = createMemo(
    () => {
      const cached = fallback();
      return normalizeSkills(
        optional(() => ctx.data.location.skill.list(location())) ??
          (cached?.key === key() ? cached.items : undefined),
      );
    },
    [],
    { equals: sameSkills },
  );
  const sources = createMemo(() => {
    const catalogue = items();
    const resolve = createProvenanceResolver();
    const [resolved, setResolved] = createSignal<SkillInfo[]>();
    let pending: Promise<void> | undefined;
    const all = () =>
      (pending ??= resolveCurrentSkills(
        catalogue,
        resolve,
        (original) => current() && original === items(),
        setResolved,
      ));
    return { resolve, all, skills: () => resolved() ?? catalogue };
  });
  const messages = createMemo(
    () => optional(() => ctx.data.session.message.list(sessionID())) ?? [],
  );
  const limit = createMemo(() =>
    contextLimitFor(
      lastAssistantModel(messages()) ?? optional(() => ctx.ui.model.current()),
      optional(() => ctx.data.location.model.list(location())),
    ),
  );
  const usage = createMemo(() => deriveUsage(messages()));
  const groups = createMemo(() =>
    buildGroups(sources().skills(), usage(), {
      projectDir: location()?.directory ?? "",
      homeDir: homedir(),
      contextLimit: limit(),
    }),
  );
  const rows = createMemo(() => [...groups().local, ...groups().global]);
  return {
    sessionID,
    key,
    refresh,
    current,
    failed: () => failed() === key(),
    sources,
    groups,
    rows,
    limit,
  };
}

export type Catalogue = ReturnType<typeof createCatalogue>;
