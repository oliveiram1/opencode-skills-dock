import { expect, onTestFinished, test } from "bun:test";
import "@opentui/solid/preload";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";

const { default: plugin } = await import(
  process.env.SKILLS_DOCK_TEST_ENTRY ?? "../tui"
);

type State = Record<string, unknown>;
type Store = (
  key: string,
  options: { initial: State },
) => [State, (update: (state: State) => void) => Promise<void>];

async function sidebar(
  options: {
    skills?: unknown[];
    messages?: unknown[];
    store?: Store;
    sync?: () => Promise<void>;
    fetch?: () => Promise<unknown>;
    select?: () => string | undefined;
  } = {},
) {
  let renderSidebar = () => undefined;
  let slotDisposed = false;
  const [directory, move] = createSignal("/project");
  const [skills, replace] = createSignal(options.skills ?? []);
  const [messages, update] = createSignal(options.messages ?? []);
  const prompts: unknown[] = [];
  const copies: string[] = [];
  const details: { title: string; message: string }[] = [];
  const toasts: string[] = [];
  const color = "#ffffff";
  const dispose = plugin.setup({
    storage: options.store && { store: options.store },
    theme: {
      text: {
        base: color,
        muted: color,
        feedback: { success: { base: color }, warning: { base: color } },
      },
    },
    client: {
      session: { prompt: (request: unknown) => prompts.push(request) },
      skill: options.fetch && { list: options.fetch },
    },
    renderer: {
      copyToClipboardOSC52: (text: string) => {
        copies.push(text);
        return true;
      },
    },
    data: {
      location: {
        skill: options.fetch ? undefined : { list: skills, sync: options.sync },
        model: { list: () => [{ id: "model", limit: { context: 100 } }] },
      },
      session: {
        get: () => ({ location: { directory: directory() } }),
        message: { list: messages },
      },
    },
    ui: {
      slot: ({ render }) => {
        renderSidebar = () => render({ sessionID: "test" });
        return () => {
          slotDisposed = true;
        };
      },
      model: { current: () => ({ modelID: "model" }) },
      dialog: {
        select: async ({ options: choices }) => {
          const action = options.select?.();
          return choices.find(
            (choice: { value: string }) => choice.value === action,
          )?.value;
        },
        confirm: async (input) => {
          details.push(input);
          return true;
        },
      },
      toast: { show: ({ message }) => toasts.push(message) },
    },
  });
  const ui = await testRender(() => renderSidebar(), { width: 32, height: 20 });
  onTestFinished(async () => {
    await ui.dispose();
    dispose();
    expect(slotDisposed).toBe(true);
  });
  await ui.renderOnce();
  expect(slotDisposed).toBe(false);
  const click = async (text: string) => {
    const lines = ui.captureCharFrame().split("\n");
    const y = lines.findIndex((line) => line.includes(text));
    expect(y).toBeGreaterThanOrEqual(0);
    await ui.mockMouse.click(lines[y].indexOf(text), y);
    await ui.renderOnce();
  };
  return { ui, click, details, toasts, copies, prompts, move, replace, update };
}

test("failed sync offers Retry and a successful empty catalog hides the dock", async () => {
  let attempts = 0;
  const { ui, click, replace } = await sidebar({
    sync: async () => {
      if (++attempts === 1) throw Error("offline");
      replace([{ name: "recovered" }]);
    },
  });
  await click("Retry");
  expect(ui.captureCharFrame()).toContain("recovered");
  expect(ui.captureCharFrame()).not.toContain("Retry");
  replace([]);
  await ui.renderOnce();
  expect(ui.captureCharFrame().trim()).toBe("");
});

test("late responses cannot replace a newer catalog, even after returning to the same project", async () => {
  const requests: ((response: unknown) => void)[] = [];
  const { ui, move } = await sidebar({
    fetch: () => new Promise((resolve) => requests.push(resolve)),
  });
  move("/two");
  requests[1]({ data: [{ name: "second" }] });
  await ui.renderOnce();
  expect(ui.captureCharFrame()).toContain("second");
  move("/project");
  await ui.renderOnce();
  expect(ui.captureCharFrame()).not.toContain("second");
  requests[2]({ data: [{ name: "latest" }] });
  requests[0]({ data: [{ name: "stale" }] });
  await ui.renderOnce();
  expect(ui.captureCharFrame()).toContain("latest");
  expect(ui.captureCharFrame()).not.toContain("stale");
});

test("collapse stays usable when saving the view fails", async () => {
  const { ui, click, toasts } = await sidebar({
    skills: [{ name: "a" }, { name: "b" }, { name: "c" }],
    store: (_, { initial }) => [
      initial,
      async () => {
        throw Error("read only");
      },
    ],
  });
  await click("Skills");
  expect(ui.captureCharFrame()).toContain("▶ Skills");
  expect(toasts).toContain("Visibility changed, but could not be saved.");
  await click("Skills");
  expect(ui.captureCharFrame()).toContain("Inactive");
});

test("duplicate display names keep their IDs and details read the latest status", async () => {
  const skills = [
    { name: "Review", id: "one" },
    { name: "Review", id: "two" },
  ];
  const actions = ["details", "copy", "use"];
  const { ui, click, details, update, replace, copies, prompts } =
    await sidebar({
      skills,
      select: () => {
        update([{ type: "skill", skill: "two" }]);
        return actions.shift();
      },
    });
  await click("Review (@two)");
  expect(details[0].message).toContain("Status: Used");
  replace(skills.toReversed());
  await ui.renderOnce();
  await click("Review (@two)");
  expect(copies).toEqual(["@two"]);
  expect(prompts).toHaveLength(0);
  await click("Review (@two)");
  expect(prompts[0]).toMatchObject({ text: "@two" });
});

test("loading stays visible, estimates stay in details, and only Use now sends", async () => {
  const actions = ["details", "details", "copy", "use"];
  const { ui, click, details, copies, prompts } = await sidebar({
    skills: [
      { name: "review", id: "review-id", content: "abcdefgh" },
      { name: "debug" },
      { name: "unused" },
    ],
    messages: [
      { type: "skill", skill: "review-id" },
      { type: "skill", skill: "review-id" },
      {
        parts: [
          {
            type: "tool",
            tool: "skill",
            state: { status: "pending", input: { name: "debug" } },
          },
        ],
      },
    ],
    select: () => actions.shift(),
  });
  expect(ui.captureCharFrame()).not.toMatch(/tokens|%/);
  await click("Inactive");
  expect(ui.captureCharFrame()).toMatch(/debug\s+Loading/);
  expect(ui.captureCharFrame()).not.toContain("unused");
  await click("debug");
  expect(details[0].message).toContain("Status: Loading");
  expect(details[0].message).toContain("Estimated size: unknown");
  await click("review");
  expect(details[1].message).toContain("Status: Used");
  expect(details[1].message).toContain("Estimated size: 2 tokens ~2.0%");
  expect(details[1].message).toContain(
    "Estimated size of all used skills: 2 tokens ~2.0%",
  );
  await click("review");
  expect(copies).toEqual(["@review-id"]);
  expect(prompts).toEqual([]);
  await click("review");
  expect(prompts).toEqual([
    {
      sessionID: "test",
      text: "@review-id",
      skills: [
        {
          id: "review-id",
          mention: { start: 0, end: 10, text: "@review-id" },
        },
      ],
    },
  ]);
  await click("Skills");
  expect(ui.captureCharFrame()).toContain("1 used, 1 loading");
  expect(ui.captureCharFrame()).not.toMatch(/tokens|%/);
});

test.each([false, true])(
  "clickable grouping and collapse state (storage: %s)",
  async (withStorage) => {
    const saved: Record<string, Record<string, unknown>> = {};
    let delayGroupingWrites = false;
    const pendingGroupingSaves: Array<{
      succeed: () => void;
      fail: () => void;
    }> = [];
    let notifySecondGroupingSave: (() => void) | undefined;
    let selectedAction: string | undefined;
    const {
      ui,
      click: clickText,
      toasts,
      details,
    } = await sidebar({
      store: withStorage
        ? (key, { initial }) => {
            const state = (saved[key] ??= { ...initial });
            return [
              state,
              (update) => {
                if (key === "grouping" && delayGroupingWrites) {
                  return new Promise<void>((resolve, reject) => {
                    pendingGroupingSaves.push({
                      succeed: () => {
                        update(state);
                        resolve();
                      },
                      fail: () => reject(new Error("Save failed")),
                    });
                    if (pendingGroupingSaves.length === 2)
                      notifySecondGroupingSave?.();
                  });
                }
                update(state);
                return Promise.resolve();
              },
            ];
          }
        : undefined,
      skills: [
        {
          name: "local-skill",
          path: "/project/local/SKILL.md",
          author: "Alice",
        },
        {
          name: "global-skill",
          path: "/global/SKILL.md",
          author: "GoogleChrome/modern-web-guidance",
        },
        { name: "unknown-skill", path: "/global/unknown/SKILL.md" },
      ],
      messages: [{ type: "skill", skill: "local-skill", time: { created: 1 } }],
      select: () => selectedAction,
    });
    expect(ui.captureCharFrame()).toContain("Group By: [None] Scope Source");
    expect(ui.captureCharFrame()).toContain("Inactive ▾");
    expect(ui.captureCharFrame()).toMatch(/^• local-skill/m);
    expect(ui.captureCharFrame().indexOf("local-skill")).toBeLessThan(
      ui.captureCharFrame().indexOf("Inactive ▾"),
    );
    expect(ui.captureCharFrame().indexOf("Inactive ▾")).toBeLessThan(
      ui.captureCharFrame().indexOf("global-skill"),
    );
    if (withStorage) {
      delayGroupingWrites = true;
      await clickText("Scope");
      await clickText("Source");
      expect(ui.captureCharFrame()).toContain("[Source]");
      expect(pendingGroupingSaves).toHaveLength(1);
      const secondSaveStarted = new Promise<void>((resolve) => {
        notifySecondGroupingSave = resolve;
      });
      pendingGroupingSaves[0].succeed();
      await secondSaveStarted;
      await ui.renderOnce();
      expect(ui.captureCharFrame()).toContain("[Source]");
      pendingGroupingSaves[1].fail();
      await ui.renderOnce();
      expect(ui.captureCharFrame()).toContain("[Source]");
      expect(saved.grouping?.mode).toBe("scope");
      expect(toasts).toEqual(["Grouping changed, but could not be saved."]);
      delayGroupingWrites = false;
    }
    await clickText("Scope");
    expect(ui.captureCharFrame()).toContain("[Scope]");
    expect(ui.captureCharFrame()).not.toContain("Inactive ▾");
    expect(ui.captureCharFrame()).toContain("Local (1)");
    await clickText("Source");
    expect(ui.captureCharFrame()).toContain("Alice (1)");
    expect(ui.captureCharFrame()).toContain("Unknown source (1)");
    expect(ui.captureCharFrame()).toMatch(/^• local-skill/m);
    await clickText("Alice (1)");
    expect(ui.captureCharFrame()).not.toContain("local-skill");
    await clickText("Scope");
    expect(ui.captureCharFrame()).toContain("local-skill");
    expect(ui.captureCharFrame()).toMatch(/^• local-skill/m);
    await clickText("Source");
    expect(ui.captureCharFrame()).not.toContain("local-skill");
    ui.resize(26, 20);
    await ui.renderOnce();
    expect(ui.captureCharFrame()).toContain("[Source]");
    expect(ui.captureCharFrame()).toContain("Unknown source (1)");
    const longHeading = ui
      .captureCharFrame()
      .split("\n")
      .find((line) => line.includes("Google"));
    expect(longHeading).toContain("(1)");
    expect(longHeading).toContain("...");
    expect(longHeading).not.toContain("GoogleChrome/modern-web-guidance");
    expect(ui.captureCharFrame()).not.toMatch(/^ {2}\S/m);
    await clickText("None");
    expect(ui.captureCharFrame()).toContain("[None]");
    expect(ui.captureCharFrame()).not.toContain("Alice (1)");
    expect(ui.captureCharFrame()).not.toContain("Unknown source (1)");
    expect(ui.captureCharFrame()).toMatch(/^• local-skill/m);
    await clickText("Inactive ▾");
    expect(ui.captureCharFrame()).toContain("Inactive ▸");
    expect(ui.captureCharFrame()).toContain("local-skill");
    expect(ui.captureCharFrame()).not.toContain("global-skill");
    expect(ui.captureCharFrame()).not.toContain("unknown-skill");
    if (withStorage) expect(saved.grouping?.hideInactive).toBe(true);
    selectedAction = "details";
    await clickText("local-skill");
    expect(details[0].title).toBe("local-skill");
    expect(details[0].message).toContain("Path: /project/local/SKILL.md");
  },
);
