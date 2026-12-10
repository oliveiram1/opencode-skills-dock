// `spinner` is registered by the OpenCode host (OpenTUI `extend`); declare it for typechecking only.
import type {
  ColorInput,
  Renderable,
  RenderableOptions,
  RenderContext,
} from "@opentui/core";

declare class SpinnerRenderable extends Renderable {
  constructor(
    ctx: RenderContext,
    options: RenderableOptions<SpinnerRenderable> & {
      frames?: string[];
      interval?: number;
      color?: ColorInput;
    },
  );
}

declare module "@opentui/solid" {
  interface OpenTUIComponents {
    spinner: typeof SpinnerRenderable;
  }
}
