import { css } from "styled-components";

/**
 * The control centre's design tokens, scoped to the admin root. The palette is
 * the public site's own: white surfaces on its light grey, near-black text, its
 * #484848 secondary grey and the brand wine for the one primary action and the
 * active section. Status tones pair a soft fill with readable text.
 */
export const adminTokens = css`
  --a-font: var(--font-manrope), system-ui, -apple-system, "Segoe UI", sans-serif;
  --a-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;

  --a-canvas: #f4f5f6;
  --a-surface: #ffffff;
  --a-surface-sunken: #f7f8f9;
  --a-surface-hover: #eff0f2;
  --a-border: rgba(0, 0, 0, 0.08);
  --a-border-strong: rgba(0, 0, 0, 0.14);
  /* Edges of inputs, checkboxes and search: they must read as fields on a
     white card, so a step darker than the card borders above. */
  --a-border-control: rgba(0, 0, 0, 0.28);

  --a-ink: #0b0b0b;
  --a-ink-2: #484848;
  /* #6b6b6b keeps 4.5:1 on every admin tint (sunken, hover, row tones). */
  --a-ink-3: #6b6b6b;

  --a-accent: #7c0002;
  --a-accent-hover: #5f0002;
  --a-accent-soft: rgba(124, 0, 2, 0.06);
  --a-accent-ring: rgba(124, 0, 2, 0.24);

  --a-success: #18703a;
  --a-success-soft: #e9f4ed;
  --a-warning: #8a5300;
  --a-warning-soft: #fdf3e2;
  /* The site's cinnabar, so an error never reads as the wine primary. */
  --a-danger: #b63e03;
  --a-danger-soft: #fdeceb;
  --a-info: #2b4a6f;
  --a-info-soft: #edf1f6;

  --a-radius-sm: 10px;
  --a-radius: 14px;
  --a-radius-lg: 18px;
  --a-radius-pill: 999px;
  --a-shadow: 0 1px 2px rgba(0, 0, 0, 0.04), 0 2px 8px rgba(0, 0, 0, 0.03);
  --a-shadow-lg: 0 20px 56px rgba(0, 0, 0, 0.14), 0 4px 14px rgba(0, 0, 0, 0.06);
  /* White gap plus a full wine ring: clears 3:1 on every admin surface
     (the former .24-alpha ring sat at 1.66:1). */
  --a-focus: 0 0 0 2px var(--a-surface), 0 0 0 4px var(--a-accent);
  --a-on-accent: #ffffff;

  /* Hover and state changes; the longer one for drawers and backdrops. */
  --a-motion-fast: 140ms;
  --a-motion: 200ms;
  --a-ease: ease;

  --a-text-xs: 12px;
  --a-text-sm: 13px;
  --a-text: 14px;
  --a-text-md: 15px;
  --a-text-lg: 18px;
  --a-text-xl: 22px;
  --a-text-2xl: 28px;

  --a-sidebar-width: 252px;
  --a-topbar-height: 60px;

  font-family: var(--a-font);
  font-size: var(--a-text);
  line-height: 1.5;
  color: var(--a-ink);
  background: var(--a-canvas);
  -webkit-font-smoothing: antialiased;
`;

export type AdminTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

/** Soft fill and readable text for a status tone. */
export const toneColors: Record<AdminTone, { background: string; color: string }> = {
  accent: { background: "var(--a-accent-soft)", color: "var(--a-accent)" },
  danger: { background: "var(--a-danger-soft)", color: "var(--a-danger)" },
  info: { background: "var(--a-info-soft)", color: "var(--a-info)" },
  neutral: { background: "var(--a-surface-sunken)", color: "var(--a-ink-2)" },
  success: { background: "var(--a-success-soft)", color: "var(--a-success)" },
  warning: { background: "var(--a-warning-soft)", color: "var(--a-warning)" },
};
