import { expect, test } from "bun:test";
import "@opentui/solid/preload";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";

const { default: plugin } = await import(
  process.env.SKILLS_DOCK_TEST_ENTRY ?? "../tui"
);

test("Retry recovers and a late response cannot replace a newer catalog", async () => {
  const [directory, move] = createSignal("/one");
  const previous = Promise.withResolvers<unknown>();
  const responses = [
    { error: "offline" },
    { data: [{ name: "recovered" }] },
    previous.promise,
    { data: [] },
    { data: [] },
  ];
  let renderSidebar = () => undefined;
  const color = "#ffffff";
  const dispose = plugin.setup({
    theme: {
      text: {
        base: color,
        muted: color,
        feedback: { warning: { base: color } },
      },
    },
    data: {
      session: { get: () => ({ location: { directory: directory() } }) },
    },
    client: { skill: { list: () => responses.shift() } },
    ui: {
      slot: ({ render }) => {
        renderSidebar = () => render({ sessionID: "test" });
        return () => {};
      },
    },
  });
  const ui = await testRender(renderSidebar, { width: 32, height: 12 });
  try {
    await ui.renderOnce();
    const lines = ui.captureCharFrame().split("\n");
    const y = lines.findIndex((line) => line.includes("Retry"));
    expect(y).toBeGreaterThanOrEqual(0);
    await ui.mockMouse.click(lines[y].indexOf("Retry"), y);
    await ui.renderOnce();
    expect(ui.captureCharFrame()).toContain("recovered");
    expect(ui.captureCharFrame()).not.toContain("Retry");
    move("/two");
    move("/one");
    move("/two");
    await ui.renderOnce();
    expect(responses).toHaveLength(0);
    previous.resolve({ data: [{ name: "stale" }] });
    await ui.renderOnce();
    expect(ui.captureCharFrame().trim()).toBe("");
  } finally {
    await ui.dispose();
    dispose();
  }
});

test("loading stays visible, estimates stay in details, and only Use now sends", async () => {
  let renderSidebar = () => undefined;
  const prompts: unknown[] = [];
  const copies: string[] = [];
  const details: string[] = [];
  const actions = ["details", "details", "copy", "use", "details"];
  const [status, setStatus] = createSignal("pending");
  let finishDuringSelection = false;
  const color = "#ffffff";
  const dispose = plugin.setup({
    theme: {
      text: {
        base: color,
        muted: color,
        feedback: { success: { base: color }, warning: { base: color } },
      },
    },
    client: {
      session: { prompt: (request: unknown) => prompts.push(request) },
    },
    renderer: {
      copyToClipboardOSC52: (text: string) => {
        copies.push(text);
        return true;
      },
    },
    data: {
      location: {
        skill: {
          list: () => [
            { name: "review", id: "other" },
            { name: "review", id: "review-id", content: "abcdefgh" },
            { name: "debug" },
            { name: "unused" },
          ],
        },
        model: { list: () => [{ id: "model", limit: { context: 100 } }] },
      },
      session: {
        get: () => undefined,
        message: {
          list: () => [
            { type: "skill", skill: "review-id" },
            { type: "skill", skill: "review-id" },
            {
              parts: [
                {
                  type: "tool",
                  tool: "skill",
                  state: { status: status(), input: { name: "debug" } },
                },
              ],
            },
          ],
        },
      },
    },
    ui: {
      slot: ({ render }) => {
        renderSidebar = () => render({ sessionID: "test" });
        return () => {};
      },
      model: { current: () => ({ modelID: "model" }) },
      dialog: {
        select: async ({ options }) => {
          const action = actions.shift();
          if (finishDuringSelection) setStatus("completed");
          return options.find(
            (option: { value: string }) => option.value === action,
          )?.value;
        },
        confirm: async ({ message }) => {
          details.push(message);
          return true;
        },
      },
      toast: { show: () => {} },
    },
  });
  const ui = await testRender(() => renderSidebar(), { width: 48, height: 16 });
  try {
    await ui.renderOnce();
    const click = async (text: string) => {
      const lines = ui.captureCharFrame().split("\n");
      const y = lines.findIndex((line) => line.includes(text));
      expect(y).toBeGreaterThanOrEqual(0);
      await ui.mockMouse.click(lines[y]!.indexOf(text), y);
      await ui.renderOnce();
    };
    expect(ui.captureCharFrame()).not.toMatch(/tokens|%/);
    expect(ui.captureCharFrame()).toContain("review (@other)");
    await click("Inactive");
    expect(ui.captureCharFrame()).toMatch(/debug\s+Loading/);
    expect(ui.captureCharFrame()).not.toContain("unused");
    await click("debug");
    expect(details[0]).toContain("Status: Loading");
    expect(details[0]).toContain("Estimated size: unknown");
    await click("review (@review-id)");
    expect(details[1]).toContain("Status: Used");
    expect(details[1]).toContain("Estimated size: 2 tokens ~2.0%");
    expect(details[1]).toContain(
      "Estimated size of all used skills: 2 tokens ~2.0%",
    );
    await click("review (@review-id)");
    expect(copies).toEqual(["@review-id"]);
    expect(prompts).toEqual([]);
    await click("review (@review-id)");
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
    await click("Skills");
    finishDuringSelection = true;
    await click("debug");
    expect(details[2]).toContain("Status: Used");
  } finally {
    await ui.dispose();
    dispose();
  }
});

test.each([false, true])(
  "clickable grouping and collapse state (storage: %s)",
  async (withStorage) => {
    let renderSidebar = () => undefined;
    let slotDisposed = false;
    const saved: Record<string, Record<string, unknown>> = {};
    let delayGroupingWrites = false;
    const pendingGroupingSaves: Array<{
      succeed: () => void;
      fail: () => void;
    }> = [];
    let notifySecondGroupingSave: (() => void) | undefined;
    const toasts: string[] = [];
    let selectedAction: string | undefined;
    let details: { title: string; message: string } | undefined;
    const color = "#ffffff";
    const dispose = plugin.setup({
      location: { directory: "/project" },
      theme: {
        text: {
          base: color,
          muted: color,
          feedback: { success: { base: color }, warning: { base: color } },
        },
      },
      renderer: { copyToClipboardOSC52: () => true },
      storage: withStorage
        ? {
            store: (key, { initial }) => {
              const state = (saved[key] ??= { ...initial });
              return [
                state,
                (update) => {
                  if (key === "view")
                    return Promise.reject(new Error("Read only"));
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
            },
          }
        : undefined,
      data: {
        location: {
          skill: {
            list: () => [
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
          },
        },
        session: {
          get: () => undefined,
          message: {
            list: () => [
              { type: "skill", skill: "local-skill", time: { created: 1 } },
            ],
          },
        },
      },
      ui: {
        slot: ({ render }) => {
          renderSidebar = () => render({ sessionID: "test" });
          return () => {
            slotDisposed = true;
          };
        },
        dialog: {
          select: async () => selectedAction,
          confirm: async (input) => {
            details = input;
            return undefined;
          },
        },
        toast: {
          show: ({ message }) => {
            toasts.push(message);
          },
        },
      },
    });
    expect(slotDisposed).toBe(false);
    const ui = await testRender(() => renderSidebar(), {
      width: 32,
      height: 20,
    });
    try {
      await ui.renderOnce();
      const clickText = async (text: string) => {
        const lines = ui.captureCharFrame().split("\n");
        const y = lines.findIndex((line) => line.includes(text));
        expect(y).toBeGreaterThanOrEqual(0);
        await ui.mockMouse.click(lines[y]!.indexOf(text), y);
        await ui.renderOnce();
      };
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
        pendingGroupingSaves[0]!.succeed();
        await secondSaveStarted;
        await ui.renderOnce();
        expect(ui.captureCharFrame()).toContain("[Source]");
        pendingGroupingSaves[1]!.fail();
        await ui.renderOnce();
        expect(ui.captureCharFrame()).toContain("[Source]");
        expect(saved.grouping?.mode).toBe("scope");
        expect(toasts).toEqual(["Grouping changed, but could not be saved."]);
        await clickText("Skills");
        expect(ui.captureCharFrame()).toContain("▶ Skills");
        expect(toasts.at(-1)).toContain("Visibility changed");
        await clickText("Skills");
        expect(ui.captureCharFrame()).toContain("[Source]");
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
      expect(details?.title).toBe("local-skill");
      expect(details?.message).toContain("Path: /project/local/SKILL.md");
    } finally {
      await ui.dispose();
      dispose();
      expect(slotDisposed).toBe(true);
    }
  },
);
