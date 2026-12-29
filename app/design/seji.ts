// Written by `seji setup` (do not edit): what the design pages in design/ are made of.
// Plain functions and types; nothing here ships with the app.
import type { JSX } from "nsh";

export type FrameSize = [width: number, height: number];
export type ColorScheme = "light" | "dark";

type ParamLabel = { label?: string; labelZh?: string };
export type ParamSpec = ParamLabel &
  (
    | { type: "number"; default: number; min: number; max: number; step?: number; unit?: string; format?: "percent" }
    | { type: "select"; default: string; options: readonly (string | ({ value: string } & ParamLabel))[] }
    | { type: "boolean"; default: boolean }
    | { type: "text"; default: string; multiline?: boolean }
  );
export type ParamSpecs = Record<string, ParamSpec>;
export type ParamValues<S extends ParamSpecs> = {
  -readonly [K in keyof S]: S[K] extends { type: "number" }
    ? number
    : S[K] extends { type: "boolean" }
      ? boolean
      : S[K] extends { type: "select"; options: readonly (infer O)[] }
        ? O extends string
          ? O
          : O extends { value: infer V extends string }
            ? V
            : never
        : string;
};

/** What a frame's component gets. */
export type FrameProps = {
  /** The frame's `state` ("default" when it sets none). */
  state: string;
  frame: FrameConfig;
  /** The values of the frame's `params`. Read them where the JSX uses them (`params.edge`): they are live. */
  params: any;
};

export type FrameConfig = {
  id: string;
  title?: string;
  titleZh?: string;
  /** The app window the frame plays in, in points. */
  size: FrameSize;
  /** Component pages: what this frame shows. */
  category?: "style" | "state" | "content" | "usage";
  /** Omitted: the canvas' light / dark switch decides. */
  colorScheme?: ColorScheme;
  /** What `idiom()` answers. Omitted: "phone" for a narrow, tall window, else "desktop". */
  idiom?: "phone" | "pad" | "desktop";
  /** The width breakpoints (`md:`) see, in points. Omitted: the frame's own. */
  mediaWidth?: number;
  state?: string;
  role?: "current" | "option" | "candidate";
  section?: string;
  sectionZh?: string;
  summary?: string;
  summaryZh?: string;
  bet?: string;
  betZh?: string;
  risk?: string;
  riskZh?: string;
  highlights?: {
    id: string;
    label: string;
    labelZh?: string;
    kind?: "token" | "component" | "layout";
    pillar?: "color" | "typography" | "space-size" | "shape-motion";
  }[];
  impact?: { summary: string; summaryZh?: string; scope?: "system" | "component" | "page"; tokens?: number; components?: string[] };
  /** Values the canvas shows as controls under the frame (`defineParams`). */
  params?: ParamSpecs;
  component?: (props: FrameProps) => JSX.Element;
  render?: (props: FrameProps) => JSX.Element;
};

export type PageConfig = {
  /** Omitted: the file's name. Every page of `definePages` needs one. */
  id?: string;
  title?: string;
  titleZh?: string;
  description?: string;
  descriptionZh?: string;
  /** Omit it: the board is laid out from the frames. */
  size?: FrameSize;
  exploration?: {
    goal: string;
    goalZh?: string;
    axis?: "interaction" | "priority" | "visual";
    scope?: "system" | "component" | "page";
    constraints?: string[];
    constraintsZh?: string[];
    sparks?: string[];
    sparksZh?: string[];
    references?: { src: string; label?: string; labelZh?: string; borrow?: string; borrowZh?: string; avoid?: string; avoidZh?: string }[];
    recommendation?: string;
    recommendationZh?: string;
  };
  frames: FrameConfig[];
};

/** A page file's default export (design/pages/<name>.tsx). */
export const definePage = (page: PageConfig): PageConfig => page;

/** A page file's default export when it holds several pages. */
export const definePages = (pages: (PageConfig & { id: string })[]): PageConfig[] => pages;

/**
 * Declares a frame's params once and uses them in several frames:
 *
 *   const card = defineParams({ radius: { type: "number", default: 12, min: 0, max: 32 } });
 *   { id: "soft", size: [360, 240], ...card.frame((p) => <Card radius={p.radius} />) }
 *   { id: "round", size: [360, 240], ...card.frame((p) => <Card radius={p.radius} />, { radius: 28 }) }
 */
export function defineParams<const S extends ParamSpecs>(spec: S) {
  return {
    spec,
    frame: (render: (values: ParamValues<S>, props: { state: string }) => JSX.Element, overrides?: Partial<ParamValues<S>>): Pick<FrameConfig, "params" | "render"> => {
      const params: ParamSpecs = {};
      for (const [key, item] of Object.entries(spec)) {
        const preset = overrides?.[key as keyof S];
        params[key] = preset === undefined ? item : ({ ...item, default: preset } as ParamSpec);
      }
      return { params, render: (props) => render(props.params, props) };
    },
  };
}
