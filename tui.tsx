import type { Plugin } from "@opencode/plugin/tui";
import { createCatalogue } from "./src/catalogue";
import { SkillsSection } from "./src/sidebar";

export default {
  id: "skills-sidebar",
  setup(ctx) {
    return ctx.ui.slot({
      append: "sidebar.content",
      render: (props: { sessionID: string }) => {
        const catalogue = createCatalogue(ctx, () => props.sessionID);
        return <SkillsSection ctx={ctx} catalogue={catalogue} />;
      },
    });
  },
} satisfies Plugin.Definition;
