import type { Plugin } from "@opencode/plugin/tui";
import { homedir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import {
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from "solid-js";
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

export function createCatalogue(ctx: Plugin.Context, sessionID: () => string) {
  const location = () =>
    optional(() => ctx.data.session.get(sessionID()))?.location ?? ctx.location;
  const key = createMemo(() => JSON.stringify(location() ?? null));
  const [fallback, setFallback] = createSignal<unknown[]>();
  const [failed, setFailed] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);
  let mounted = true;
  onCleanup(() => {
    mounted = false;
  });

  // A move, retry or unmount invalidates outstanding requests, even when
  // the user returns to the original project before the request finishes.
  createEffect(
    on([key, attempt], async () => {
      let stale = false;
      onCleanup(() => {
        stale = true;
      });
      const loc = location();
      setFallback(undefined);
      setFailed(false);
      try {
        if (ctx.data.location?.skill?.sync) {
          await ctx.data.location.skill.sync(loc);
          return;
        }
        if (!ctx.client?.skill?.list) return;
        const list = extractSkillList(
          await ctx.client.skill.list({ location: loc }),
        );
        if (!list) throw new Error("Invalid skill list");
        if (!stale) setFallback(list);
      } catch {
        if (!stale) setFailed(true);
      }
    }),
  );
  const items = createMemo(
    () =>
      normalizeSkills(
        optional(() => ctx.data.location.skill.list(location())) ?? fallback(),
      ),
    [],
    { equals: isDeepStrictEqual },
  );
  const sources = createMemo(() => {
    const catalogue = items();
    const [resolved, setResolved] = createSignal<SkillInfo[]>();
    let pending: Promise<void> | undefined;
    const all = () =>
      (pending ??= resolveCurrentSkills(
        catalogue,
        createProvenanceResolver(),
        (original) => mounted && original === items(),
        setResolved,
      ));
    return { all, skills: () => resolved() ?? catalogue };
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
    key,
    retry: () => setAttempt((n) => n + 1),
    current: () => mounted,
    failed,
    sources,
    groups,
    rows,
    limit,
  };
}
