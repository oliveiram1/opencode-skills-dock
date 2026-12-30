import { expect, test } from "bun:test";
import "@opentui/solid/preload";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";

const { default: plugin } = await import(
  process.env.SKILLS_DOCK_TEST_ENTRY ?? "../tui"
);

// This file also runs against the packed plugin, without access to src/.
function fixture() {
  const [directory, move] = createSignal("/one");
  const [messages, update] = createSignal<unknown[]>([]);
  const [skills, replace] = createSignal<unknown[]>([
    {
      name: "alpha",
      id: "a",
      content: "First",
      author: "Alice",
      path: "/one/alpha/SKILL.md",
    },
    { name: "beta", id: "b", content: "Second skill instructions" },
    { name: "gamma" },
  ]);
  const toasts: string[] = [];
  const copies: string[] = [];
  const prompts: unknown[] = [];
  const details: string[] = [];
  const color = "#ffffff";
  let render = () => undefined;
  let command: { run: () => Promise<void>; title: string; palette: boolean };
  const ctx = {
    theme: {
      text: {
        base: color,
        muted: color,
        feedback: { success: { base: color }, warning: { base: color } },
      },
    },
    renderer: {
      height: 20,
      copyToClipboardOSC52: (s: string) => Boolean(copies.push(s)),
    },
    keymap: {
      layer: (factory) => {
        command = factory().commands[0];
      },
    },
    client: {
      session: {
        prompt: async (request) => {
          prompts.push(request);
        },
      },
    },
    data: {
      location: { skill: { list: skills } },
      session: {
        get: () => ({ location: { directory: directory() } }),
        message: { list: messages },
      },
    },
    ui: {
      slot: (claim) => {
        render = () => claim.render({ sessionID: "session" });
        return () => {};
      },
      router: { current: () => ({ type: "session", sessionID: "session" }) },
      dialog: {
        select: async () => undefined,
        confirm: async (input) => {
          details.push(input.message);
          return true;
        },
      },
      toast: { show: (input) => toasts.push(input.message) },
    },
  };
  const dispose = plugin.setup(ctx);
  async function mount() {
    const ui = await testRender(() => render(), { width: 26, height: 18 });
    await ui.renderOnce();
    return {
      frame: () => ui.captureCharFrame(),
      render: () => ui.renderOnce(),
      click: async (text: string) => {
        const lines = ui.captureCharFrame().split("\n");
        const y = lines.findIndex((line) => line.includes(text));
        expect(y).toBeGreaterThanOrEqual(0);
        await ui.mockMouse.click(lines[y].indexOf(text), y);
        await ui.renderOnce();
      },
      close: async () => {
        await ui.dispose();
        dispose();
      },
    };
  }
  return {
    ctx,
    mount,
    dispose,
    command: () => command,
    move,
    update,
    replace,
    toasts,
    copies,
    prompts,
    details,
  };
}

test("failed load offers Retry, recovers, and hides a successful empty catalog", async () => {
  const f = fixture();
  f.replace([]);
  let attempts = 0;
  f.ctx.data.location.skill.sync = async () => {
    if (++attempts === 1) throw Error("offline");
    f.replace([{ name: "recovered" }]);
  };
  const ui = await f.mount();
  try {
    await ui.click("Retry");
    expect(attempts).toBe(2);
    expect(ui.frame()).toContain("recovered");
    expect(ui.frame()).not.toContain("Retry");
    f.replace([]);
    await ui.render();
    expect(ui.frame().trim()).toBe("");
  } finally {
    await ui.close();
  }
});

test("late HTTP results never replace a newer project's catalog", async () => {
  const f = fixture();
  f.ctx.data.location.skill = undefined;
  const pending = new Map<string, (value: unknown) => void>();
  f.ctx.client.skill = {
    list: ({ location }) =>
      new Promise((resolve) => pending.set(location.directory, resolve)),
  };
  const ui = await f.mount();
  try {
    f.move("/two");
    pending.get("/two")?.({ data: [{ name: "second" }] });
    await ui.render();
    expect(ui.frame()).toContain("second");
    pending.get("/one")?.({ data: [{ name: "first" }] });
    await ui.render();
    expect(ui.frame()).toContain("second");
    expect(ui.frame()).not.toContain("first");
    f.move("/three");
    await ui.render();
    expect(ui.frame()).not.toContain("second");
  } finally {
    await ui.close();
  }
});

test("collapse stays usable when saving the view fails", async () => {
  const f = fixture();
  f.ctx.storage = {
    store: (_, options) => [
      options.initial,
      async () => {
        throw Error("read only");
      },
    ],
  };
  const ui = await f.mount();
  try {
    await ui.click("Skills");
    expect(ui.frame()).toContain("▶ Skills");
    expect(ui.frame()).not.toContain("alpha");
    expect(f.toasts).toContain("Visibility changed, but could not be saved.");
    await ui.click("Skills");
    expect(ui.frame()).toContain("alpha");
  } finally {
    await ui.close();
  }
});

test("compact mode retains counts, ordering and settings at 26 columns", async () => {
  const f = fixture();
  const saved = { view: { open: true }, grouping: { mode: "none" } };
  f.ctx.storage = {
    store: (key) => [saved[key], async (change) => change(saved[key])],
  };
  const choices = ["layout", "name", "layout"];
  f.ctx.ui.dialog.select = async () => choices.shift();
  const ui = await f.mount();
  try {
    expect(ui.frame()).toContain("Group: [None] Scope Source");
    expect(ui.frame()).toContain("Sort: [Recent] Name Size");
    await ui.click("Size");
    expect(ui.frame().indexOf("beta")).toBeLessThan(
      ui.frame().indexOf("alpha"),
    );
    expect(ui.frame().indexOf("alpha")).toBeLessThan(
      ui.frame().indexOf("gamma"),
    );
    await ui.click("···");
    expect(saved.view.compact).toBe(true);
    expect(ui.frame()).not.toMatch(/Group:|Sort:/);
    await ui.click("···");
    expect(saved.grouping.sort).toBe("name");
    expect(ui.frame().indexOf("alpha")).toBeLessThan(
      ui.frame().indexOf("beta"),
    );
    await ui.click("Inactive");
    f.update([{ type: "skill", skill: "a" }]);
    await ui.render();
    expect(ui.frame()).toContain("1/3 used");
    expect(ui.frame()).toContain("Inactive (2) ▸");
    await ui.click("···");
    expect(ui.frame()).toContain("Sort: Recent [Name] Size");
  } finally {
    await ui.close();
  }
});

test("duplicate labels route actions by ID and refresh usage before details", async () => {
  const f = fixture();
  const items = [
    { name: "Review", id: "one", author: "A" },
    {
      name: "Review",
      id: "two",
      path: "/one/two/SKILL.md",
      author: "B",
      description: "Check changes",
    },
  ];
  f.replace(items);
  f.ctx.ui.format = { path: (p) => p.replace("/one", "~") };
  let stage = 0;
  f.ctx.ui.dialog.select = async ({ options }) => {
    expect(options.at(-1).title).toBe("Send now");
    expect(options[0].description).toBe("Check changes");
    if (++stage === 1) {
      f.update([{ type: "skill", skill: "two", time: { created: 1000 } }]);
      return "details";
    }
    return ["details", "path", "copy", "use"][stage - 2];
  };
  const ui = await f.mount();
  try {
    await ui.click("Review (@two)");
    expect(f.details[0]).toContain("Status: Used");
    expect(f.details[0]).toContain("Source: B");
    expect(f.details[0]).toContain("Path: ~/two/SKILL.md");
    f.replace(items.toReversed());
    await ui.render();
    expect(ui.frame()).toContain("1/2 used");
    f.update([
      { type: "skill", skill: "two", time: { created: 1000 } },
      { type: "compaction", status: "completed", time: { created: 2000 } },
    ]);
    await ui.render();
    await ui.click("Review (@two)");
    expect(f.details[1]).toContain("before compaction");
    expect(ui.frame()).toContain("0/2 used");
    await ui.click("Review (@two)");
    await ui.click("Review (@two)");
    expect(f.copies).toEqual(["/one/two/SKILL.md", "@two"]);
    expect(f.prompts).toHaveLength(0);
    await ui.click("Review (@two)");
    expect(f.prompts[0]).toMatchObject({ text: "@two" });
  } finally {
    await ui.close();
  }
});

test("preview scrolls through full instructions and returns without sending", async () => {
  const f = fixture();
  f.replace([
    {
      name: "long",
      content: `First line\n${"instructions\n".repeat(80)}Last line`,
    },
  ]);
  let renderPreview: Parameters<typeof testRender>[0], close: () => void;
  let menus = 0;
  f.ctx.ui.dialog.select = async () => (++menus === 1 ? "preview" : undefined);
  f.ctx.ui.dialog.show = (render, onClose) => {
    renderPreview = render;
    close = onClose;
  };
  f.ctx.ui.dialog.set = () => {};
  f.ctx.ui.dialog.clear = () => close();
  const ui = await f.mount();
  try {
    await ui.click("long");
    const preview = await testRender(renderPreview, { width: 48, height: 22 });
    try {
      await preview.renderOnce();
      expect(preview.captureCharFrame()).toContain("First line");
      preview.mockInput.pressKey("END");
      await preview.renderOnce();
      expect(preview.captureCharFrame()).toContain("Last line");
      const y = preview
        .captureCharFrame()
        .split("\n")
        .findIndex((line) => line.includes("[Back]"));
      await preview.mockMouse.click(2, y);
      expect(menus).toBe(2);
      expect(f.prompts).toHaveLength(0);
    } finally {
      await preview.dispose();
    }
  } finally {
    await ui.close();
  }
});

test("palette includes folded rows and cancels if the session changes", async () => {
  const f = fixture();
  const ui = await f.mount();
  try {
    await ui.click("Inactive");
    expect(ui.frame()).not.toContain("alpha");
    f.ctx.ui.dialog.select = async (input) => {
      const result = input.search("alice", input.options);
      expect(result.map((o) => o.title)).toEqual(["alpha"]);
      f.ctx.ui.router.current = () => ({ type: "session", sessionID: "other" });
      return result[0].value;
    };
    await f.command().run();
    expect(f.prompts).toHaveLength(0);
  } finally {
    await ui.close();
  }
});

test("palette opens without a sidebar and searches a large catalog by metadata", async () => {
  const f = fixture();
  f.replace([
    ...Array.from({ length: 120 }, (_, i) => ({ name: `tool-${i}` })),
    {
      name: "Review",
      id: "rev",
      description: "Check changes",
      repository: "Org/tools",
    },
  ]);
  f.ctx.ui.dialog.select = async (input) => {
    if (input.title !== "Browse skills") return "copy";
    expect(input.options).toHaveLength(121);
    for (const term of ["review", "CHANGES", "Org/tools", "org check"]) {
      expect(input.search(term, input.options).map((o) => o.title)).toEqual([
        "Review",
      ]);
    }
    return input.search("org", input.options)[0].value;
  };
  try {
    expect(f.command()).toMatchObject({
      palette: true,
      title: "Browse skills",
    });
    await f.command().run();
    expect(f.copies).toEqual(["@rev"]);
    expect(f.prompts).toHaveLength(0);
  } finally {
    f.dispose();
  }
});

test("unavailable actions and clipboard or send failures do not imply success", async () => {
  const f = fixture();
  const actions = ["copy", "use"];
  f.ctx.ui.dialog.select = async ({ options }) => {
    expect(options.filter((o) => o.disabled).map((o) => o.value)).toEqual([
      "preview",
      "path",
    ]);
    return actions.shift();
  };
  f.ctx.renderer.copyToClipboardOSC52 = () => false;
  f.ctx.client.session.prompt = async () => {
    throw Error("offline");
  };
  const ui = await f.mount();
  try {
    await ui.click("gamma");
    await ui.click("gamma");
    expect(f.toasts[0]).toContain("Could not copy");
    expect(f.toasts[1]).toContain("Could not send");
    expect(ui.frame()).toContain("0/3 used");
  } finally {
    await ui.close();
  }
});

test("loading stays visible, estimates stay in details, and only Send now sends", async () => {
  let renderSidebar = () => undefined;
  const prompts: unknown[] = [];
  const copies: string[] = [];
  const details: string[] = [];
  const actions = ["details", "details", "copy", "use"];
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
                  state: { status: "pending", input: { name: "debug" } },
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
      await ui.mockMouse.click(lines[y].indexOf(text), y);
      await ui.renderOnce();
    };
    expect(ui.captureCharFrame()).not.toMatch(/tokens|%/);
    await click("Inactive");
    expect(ui.captureCharFrame()).toMatch(/debug\s+Loading/);
    expect(ui.captureCharFrame()).not.toContain("unused");
    await click("debug");
    expect(details[0]).toContain("Status: Loading");
    expect(details[0]).toContain("Estimated size: unknown");
    await click("review");
    expect(details[1]).toContain("Status: Used");
    expect(details[1]).toContain("Estimated size: 2 tokens ~2.0%");
    expect(details[1]).toContain(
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
        await ui.mockMouse.click(lines[y].indexOf(text), y);
        await ui.renderOnce();
      };
      expect(ui.captureCharFrame()).toContain("Group: [None] Scope Source");
      expect(ui.captureCharFrame()).toContain("Inactive (2) ▾");
      expect(ui.captureCharFrame()).toMatch(/^• local-skill/m);
      expect(ui.captureCharFrame().indexOf("local-skill")).toBeLessThan(
        ui.captureCharFrame().indexOf("Inactive (2) ▾"),
      );
      expect(ui.captureCharFrame().indexOf("Inactive (2) ▾")).toBeLessThan(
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
      expect(ui.captureCharFrame()).not.toContain("Inactive (");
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
      expect(ui.captureCharFrame()).toContain("Group: None Scope [Source]");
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
      await clickText("Inactive (2) ▾");
      expect(ui.captureCharFrame()).toContain("Inactive (2) ▸");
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
