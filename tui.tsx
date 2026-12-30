import type { Plugin } from "@opencode/plugin/tui";
import { createRoot, onCleanup } from "solid-js";
import { browse } from "./src/actions";
import { type Catalogue, createCatalogue } from "./src/catalogue";
import { SkillsSection } from "./src/sidebar";

export default {
  id: "skills-sidebar",
  setup(ctx) {
    const mounted = new Set<Catalogue>();
    ctx.keymap?.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "skills-sidebar.browse",
          title: "Browse skills",
          group: "Skills",
          palette: true,
          enabled: () => ctx.ui.router.current().type === "session",
          run: async () => {
            const route = ctx.ui.router.current();
            if (route.type !== "session") return;
            const active = [...mounted].find(
              (item) => item.sessionID() === route.sessionID,
            );
            if (active) return browse(ctx, active);
            // Narrow windows may have no mounted sidebar.
            return createRoot((dispose) =>
              browse(
                ctx,
                createCatalogue(ctx, () => route.sessionID),
              ).finally(dispose),
            );
          },
        },
      ],
    }));
    return ctx.ui.slot({
      append: "sidebar.content",
      render: (props: { sessionID: string }) => {
        const catalogue = createCatalogue(ctx, () => props.sessionID);
        mounted.add(catalogue);
        onCleanup(() => mounted.delete(catalogue));
        return <SkillsSection ctx={ctx} catalogue={catalogue} />;
      },
    });
  },
} satisfies Plugin.Definition;
