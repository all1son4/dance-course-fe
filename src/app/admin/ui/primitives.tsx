import { ChevronDown, LoaderCircle } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from "react";
import styled, { css, keyframes } from "styled-components";

import { isNetworkHandle } from "@/lib/admin/client-input";
import { visuallyHidden } from "@/styles/mixins/a11y";
import { hitArea } from "@/styles/mixins/hitArea";
import { gridRowReveal } from "@/styles/mixins/motion";

import { type AdminTone, toneColors } from "../styles/tokens.styles";

const spin = keyframes`to { transform: rotate(360deg); }`;
const pulse = keyframes`50% { opacity: 0.45; }`;

export const focusVisible = css`
  &:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }
`;

/* Text fields match :focus-visible on a mouse click too, so instead of the ring
   their own edge turns wine and reads as 2px (border + inset), box unchanged. */
export const fieldFocus = css`
  &:focus-visible {
    outline: none;
    border-color: var(--a-accent);
    box-shadow: inset 0 0 0 1px var(--a-accent);
  }
`;

/** The small grey caps caption over a block: «КОМУ», «ДОСТУПЫ», journal areas. */
export const capsLabel = css`
  color: var(--a-ink-3);
  font-size: var(--a-text-xs);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
`;

/* ---------- Button ---------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const variantStyles: Record<ButtonVariant, ReturnType<typeof css>> = {
  danger: css`
    background: var(--a-danger);
    color: var(--a-on-accent);
    border-color: transparent;
    &:hover:not(:disabled) {
      filter: brightness(0.92);
    }
  `,
  ghost: css`
    background: transparent;
    color: var(--a-ink-2);
    border-color: transparent;
    &:hover:not(:disabled) {
      background: var(--a-surface-hover);
      color: var(--a-ink);
    }
  `,
  primary: css`
    background: var(--a-accent);
    color: var(--a-on-accent);
    border-color: transparent;
    &:hover:not(:disabled) {
      background: var(--a-accent-hover);
    }
  `,
  secondary: css`
    background: var(--a-surface);
    color: var(--a-ink);
    border-color: var(--a-border-strong);
    &:hover:not(:disabled) {
      background: var(--a-surface-hover);
    }
  `,
};

const StyledButton = styled.button<{
  $variant: ButtonVariant;
  $size: "sm" | "md";
  $full: boolean;
}>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  flex-shrink: 0;
  width: ${({ $full }) => ($full ? "100%" : "auto")};
  min-height: ${({ $size }) => ($size === "sm" ? "32px" : "40px")};
  padding: ${({ $size }) => ($size === "sm" ? "0 14px" : "0 18px")};
  border: 1px solid transparent;
  border-radius: var(--a-radius-pill);
  font: inherit;
  font-size: ${({ $size }) => ($size === "sm" ? "var(--a-text-sm)" : "var(--a-text)")};
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--a-motion-fast) var(--a-ease),
    color var(--a-motion-fast) var(--a-ease),
    filter var(--a-motion-fast) var(--a-ease);
  ${({ $variant }) => variantStyles[$variant]}
  ${focusVisible}

  svg {
    width: ${({ $size }) => ($size === "sm" ? "15px" : "17px")};
    height: ${({ $size }) => ($size === "sm" ? "15px" : "17px")};
    flex-shrink: 0;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  &[aria-busy="true"] svg[data-spinner] {
    animation: ${spin} 900ms linear infinite;
  }

  /* Phones: every button is a 44px target, the small ones included. */
  @media (max-width: 640px) {
    min-height: 44px;
  }
`;

type AdminButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  children?: ReactNode;
  fullWidth?: boolean;
  icon?: ReactNode;
  loading?: boolean;
  size?: "sm" | "md";
  variant?: ButtonVariant;
};

export const AdminButton = ({
  children,
  fullWidth = false,
  icon,
  loading = false,
  size = "md",
  type = "button",
  variant = "secondary",
  disabled,
  ...rest
}: AdminButtonProps) => (
  <StyledButton
    $full={fullWidth}
    $size={size}
    $variant={variant}
    aria-busy={loading || undefined}
    disabled={disabled || loading}
    type={type}
    {...rest}
  >
    {loading ? <LoaderCircle aria-hidden data-spinner /> : icon}
    {children}
  </StyledButton>
);

/**
 * A state action in its tone (owner rule): open = green, close = amber with a
 * lock, a new round = blue, «Ответы» = soft wine. Never the wine primary.
 */
type ButtonTone = Extract<AdminTone, "accent" | "info" | "success" | "warning">;

export const ToneButton = styled(AdminButton)<{ $tone: ButtonTone }>`
  ${({ $tone }) => css`
    background: ${toneColors[$tone].background};
    border-color: color-mix(in srgb, ${toneColors[$tone].color} 24%, transparent);
    color: ${toneColors[$tone].color};

    &:hover:not(:disabled) {
      background: color-mix(in srgb, ${toneColors[$tone].color} 12%, white);
    }
  `}
`;

export const IconButton = styled.button`
  display: inline-grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--a-radius-pill);
  background: transparent;
  color: var(--a-ink-2);
  cursor: pointer;
  transition: background-color var(--a-motion-fast) var(--a-ease);
  ${focusVisible}

  &:hover:not(:disabled) {
    background: var(--a-surface-hover);
    color: var(--a-ink);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  svg {
    width: 18px;
    height: 18px;
  }

  &[aria-busy="true"] svg {
    animation: ${spin} 900ms linear infinite;
  }

  @media (max-width: 640px) {
    width: 44px;
    height: 44px;
  }
`;

/* ---------- Badge ---------- */

export const Badge = styled.span<{ $tone?: AdminTone }>`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 22px;
  padding: 0 8px;
  border-radius: var(--a-radius-pill);
  font-size: var(--a-text-xs);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  background: ${({ $tone = "neutral" }) => toneColors[$tone].background};
  color: ${({ $tone = "neutral" }) => toneColors[$tone].color};

  svg {
    width: 13px;
    height: 13px;
  }
`;

/* ---------- Panel ---------- */

const PanelRoot = styled.section<{ $flush: boolean }>`
  min-width: 0;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius-lg);
  background: var(--a-surface);
  box-shadow: var(--a-shadow);
  padding: ${({ $flush }) => ($flush ? "0" : "18px 20px 20px")};

  @media (max-width: 640px) {
    border-radius: var(--a-radius);
    padding: ${({ $flush }) => ($flush ? "0" : "16px")};
  }
`;

const PanelHead = styled.header<{ $flush: boolean; $pinActions: boolean }>`
  display: flex;
  flex-wrap: ${({ $pinActions }) => ($pinActions ? "nowrap" : "wrap")};
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 16px;
  margin-bottom: 14px;
  padding: ${({ $flush }) => ($flush ? "18px 20px 0" : "0")};

  /* Pinned actions stay in the top-right corner; the text wraps beside them. */
  ${({ $pinActions }) =>
    $pinActions
      ? `
    > :first-child {
      flex: 1 1 0;
      min-width: 0;
    }

    > :last-child {
      flex-shrink: 0;
    }
  `
      : ""}

  @media (max-width: 640px) {
    padding: ${({ $flush }) => ($flush ? "16px 16px 0" : "0")};
  }
`;

const PanelTitle = styled.h2`
  margin: 0;
  font-size: var(--a-text-md);
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -0.01em;
`;

const PanelDescription = styled.p`
  margin: 3px 0 0;
  font-size: var(--a-text-sm);
  color: var(--a-ink-2);
`;

/** A title with a small control right after it (a «?» button, say). */
const PanelTitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;

  > button {
    margin: -6px 0;
  }
`;

const PanelActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

export const Panel = ({
  actions,
  children,
  description,
  flush = false,
  id,
  pinActions = false,
  title,
  titleAction,
}: {
  actions?: ReactNode;
  children: ReactNode;
  description?: ReactNode;
  flush?: boolean;
  id?: string;
  /** Keep the actions in the top-right corner at any width instead of wrapping below. */
  pinActions?: boolean;
  title?: ReactNode;
  /** Sits right after the title, outside the heading itself. */
  titleAction?: ReactNode;
}) => (
  <PanelRoot
    $flush={flush}
    id={id}
    aria-label={typeof title === "string" ? title : undefined}
  >
    {(title || actions) && (
      <PanelHead $flush={flush} $pinActions={pinActions}>
        <div>
          {title && titleAction ? (
            <PanelTitleRow>
              <PanelTitle>{title}</PanelTitle>
              {titleAction}
            </PanelTitleRow>
          ) : (
            title && <PanelTitle>{title}</PanelTitle>
          )}
          {description && <PanelDescription>{description}</PanelDescription>}
        </div>
        {actions && <PanelActions>{actions}</PanelActions>}
      </PanelHead>
    )}
    {children}
  </PanelRoot>
);

/* ---------- Disclosure ---------- */

const DisclosureRoot = styled.div`
  & + & {
    border-top: 1px solid var(--a-border);
  }
`;

const DisclosureButton = styled.button<{ $open: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  width: calc(100% + 20px);
  margin: 0 -10px;
  padding: 12px 10px;
  border: 0;
  border-radius: var(--a-radius-sm);
  background: transparent;
  color: var(--a-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--a-motion-fast) var(--a-ease);
  ${focusVisible}

  &:hover {
    background: var(--a-surface-hover);
  }

  > span {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    min-width: 0;
  }

  strong {
    font-size: var(--a-text);
    font-weight: 600;
  }

  small {
    color: var(--a-ink-3);
    font-size: var(--a-text-sm);
  }

  /* A journal row: who and what on the left, one column of states on the right. */
  &[data-aside] {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 18px;
    align-items: center;

    > span:first-child {
      flex-direction: column;
      align-items: flex-start;
    }

    > [data-row-aside] {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      max-width: 280px;
      text-align: right;
    }

    @container admin-content (max-width: 560px) {
      grid-template-columns: minmax(0, 1fr) 18px;

      > [data-row-aside] {
        grid-row: 2;
        grid-column: 1;
        flex-flow: row wrap;
        align-items: center;
        max-width: none;
        text-align: left;
      }

      > svg {
        grid-row: 1 / span 2;
        grid-column: 2;
      }
    }
  }

  > svg {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    color: var(--a-ink-2);
    transform: rotate(${({ $open }) => ($open ? "180deg" : "0deg")});
    transition: transform var(--motion-base, 220ms) var(--ease-emphasized, ease);
  }
`;

/* The row's track glides between 0fr and 1fr; the content fades with it. The
   4px side padding keeps the focus rings of full-width fields from being clipped. */
const DisclosureRegion = styled.div<{ $open: boolean }>`
  ${({ $open }) => gridRowReveal($open)}

  & > * {
    margin: 0 -4px;
    padding: 0 4px;
    opacity: ${({ $open }) => ($open ? 1 : 0)};
    transition: opacity var(--motion-base, 220ms) var(--ease-standard, ease);
    transition-delay: ${({ $open }) => ($open ? "var(--motion-settle, 40ms)" : "0ms")};
  }
`;

const DisclosureBody = styled.div`
  padding: 6px 0 18px;
`;

/**
 * A full-width row that opens a rarely used block under it. The content stays
 * mounted while closed (inert, so neither Tab nor a screen reader reaches it):
 * a half-typed form or a result survives closing, and nothing ever collapses
 * on its own.
 */
export const Disclosure = ({
  aside,
  children,
  defaultOpen = false,
  hint,
  title,
}: {
  /** The row's states, in one right-hand column (journals). */
  aside?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  hint?: ReactNode;
  title: ReactNode;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();

  return (
    <DisclosureRoot>
      <DisclosureButton
        type="button"
        id={`${id}-button`}
        aria-controls={id}
        aria-expanded={open}
        $open={open}
        data-aside={aside ? "" : undefined}
        onClick={() => setOpen(!open)}
      >
        <span>
          <strong>{title}</strong>
          {hint && <small>{hint}</small>}
        </span>
        {aside && <span data-row-aside>{aside}</span>}
        <ChevronDown aria-hidden />
      </DisclosureButton>
      <DisclosureRegion
        id={id}
        role="region"
        aria-labelledby={`${id}-button`}
        $open={open}
        inert={!open}
      >
        <div>
          <DisclosureBody>{children}</DisclosureBody>
        </div>
      </DisclosureRegion>
    </DisclosureRoot>
  );
};

/* ---------- Page header ---------- */

const HeaderRoot = styled.header`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    "title actions"
    "description description";
  align-items: center;
  gap: 6px 16px;

  > h1 {
    grid-area: title;
  }

  > p {
    grid-area: description;
  }

  > div {
    grid-area: actions;
  }
`;

const HeaderTitle = styled.h1`
  margin: 0;
  font-size: var(--a-text-2xl);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.02em;

  @media (max-width: 640px) {
    font-size: var(--a-text-xl);
  }
`;

const HeaderDescription = styled.p`
  max-width: 640px;
  margin: 0;
  color: var(--a-ink-2);
  font-size: var(--a-text-md);
`;

export const PageHeader = ({
  actions,
  description,
  title,
}: {
  actions?: ReactNode;
  description?: ReactNode;
  title: ReactNode;
}) => (
  <HeaderRoot>
    <HeaderTitle>{title}</HeaderTitle>
    {actions && <PanelActions>{actions}</PanelActions>}
    {description && <HeaderDescription>{description}</HeaderDescription>}
  </HeaderRoot>
);

/* ---------- Stat tile ---------- */

const TileRoot = styled.div<{ $interactive: boolean; $selected: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 16px 18px;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius-lg);
  background: var(--a-surface);
  box-shadow: var(--a-shadow);
  text-align: left;

  @container admin-content (max-width: 520px) {
    padding: 14px;
  }
  font: inherit;
  color: inherit;
  /* A tile that leads somewhere wears a field-strength edge at rest, so it reads
     as pressable on a phone too, where there is no hover. */
  ${({ $interactive }) =>
    $interactive &&
    css`
      border-color: var(--a-border-control);
      cursor: pointer;
      transition:
        border-color var(--a-motion-fast) var(--a-ease),
        box-shadow var(--a-motion-fast) var(--a-ease);
      &:hover {
        border-color: var(--a-ink-3);
      }
    `}
  /* The filter it set is on: an ink edge, doubled inside. */
  ${({ $selected }) =>
    $selected &&
    css`
      &,
      &:hover {
        border-color: var(--a-ink);
        box-shadow:
          inset 0 0 0 1px var(--a-ink),
          var(--a-shadow);
      }
    `}
  ${focusVisible}
`;

const TileLabel = styled.span`
  display: flex;
  align-items: flex-start;
  gap: 7px;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
  font-weight: 500;
  line-height: 1.4;

  svg {
    width: 15px;
    height: 15px;
    margin-top: 2px;
    flex-shrink: 0;
  }
`;

const TileValue = styled.span`
  font-size: var(--a-text-2xl);

  @container admin-content (max-width: 520px) {
    font-size: var(--a-text-xl);
  }

  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
`;

const TileHint = styled.span<{ $tone?: AdminTone }>`
  font-size: var(--a-text-sm);
  color: ${({ $tone }) => ($tone ? toneColors[$tone].color : "var(--a-ink-3)")};
`;

export const StatTile = ({
  hint,
  hintTone,
  icon,
  label,
  onClick,
  selected,
  value,
}: {
  hint?: ReactNode;
  hintTone?: AdminTone;
  icon?: ReactNode;
  label: ReactNode;
  onClick?: () => void;
  /** For a tile that sets a filter: whether that filter is on (aria-pressed). */
  selected?: boolean;
  value: ReactNode;
}) => (
  <TileRoot
    $interactive={Boolean(onClick)}
    $selected={Boolean(selected)}
    as={onClick ? "button" : "div"}
    onClick={onClick}
    type={onClick ? "button" : undefined}
    aria-pressed={onClick && selected !== undefined ? selected : undefined}
  >
    <TileLabel>
      {icon}
      {label}
    </TileLabel>
    <TileValue>{value}</TileValue>
    {hint && <TileHint $tone={hintTone}>{hint}</TileHint>}
  </TileRoot>
);

/**
 * Stat tiles in even rows: four across on wide screens, two on tablets and
 * phones, so a row never leaves one tile hanging on its own.
 */
export const TileGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;

  @container admin-content (max-width: 860px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

/* ---------- Empty state, callout, skeleton ---------- */

const EmptyRoot = styled.div`
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 28px 16px;
  text-align: center;
  color: var(--a-ink-2);

  svg {
    width: 26px;
    height: 26px;
    color: var(--a-ink-3);
    margin-bottom: 4px;
  }

  strong {
    color: var(--a-ink);
    font-size: var(--a-text-md);
  }

  p {
    max-width: 420px;
    margin: 0;
    font-size: var(--a-text-sm);
  }
`;

export const EmptyState = ({
  action,
  icon,
  text,
  title,
}: {
  action?: ReactNode;
  icon?: ReactNode;
  text?: ReactNode;
  title: ReactNode;
}) => (
  <EmptyRoot>
    {icon}
    <strong>{title}</strong>
    {text && <p>{text}</p>}
    {action && <div style={{ marginTop: 8 }}>{action}</div>}
  </EmptyRoot>
);

const CalloutRoot = styled.div<{ $tone: AdminTone }>`
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 12px 14px;
  border-radius: var(--a-radius);
  background: ${({ $tone }) => toneColors[$tone].background};
  color: var(--a-ink);
  font-size: var(--a-text-sm);

  > svg {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    margin-top: 1px;
    color: ${({ $tone }) => toneColors[$tone].color};
  }

  strong {
    display: block;
    margin-bottom: 2px;
    color: ${({ $tone }) => toneColors[$tone].color};
  }
`;

export const Callout = ({
  children,
  icon,
  title,
  tone = "info",
}: {
  children?: ReactNode;
  icon?: ReactNode;
  title?: ReactNode;
  tone?: AdminTone;
}) => (
  <CalloutRoot $tone={tone} role={tone === "danger" ? "alert" : "status"}>
    {icon}
    <div>
      {title && <strong>{title}</strong>}
      {children}
    </div>
  </CalloutRoot>
);

export const Skeleton = styled.div<{ $height?: number; $width?: string }>`
  height: ${({ $height = 14 }) => $height}px;
  width: ${({ $width = "100%" }) => $width};
  border-radius: 6px;
  background: var(--a-surface-hover);
  animation: ${pulse} 1.4s ease-in-out infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

/* ---------- Segmented tabs ---------- */

const TabsRoot = styled.div`
  display: inline-flex;
  justify-self: start;
  max-width: 100%;
  gap: 2px;
  padding: 3px;
  border-radius: var(--a-radius-pill);
  background: var(--a-surface-hover);

  /* Phones: an even grid instead of a strip that would scroll out of view. */
  @container admin-content (max-width: 520px) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));

    /* An odd last item takes the whole row instead of hanging alone. */
    & > :last-child:nth-child(odd) {
      grid-column: 1 / -1;
    }
    justify-self: stretch;
    border-radius: 14px;

    > button {
      justify-content: center;
      border-radius: 11px;
    }
  }
`;

const Tab = styled.button<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--a-radius-pill);
  font: inherit;
  font-size: var(--a-text-sm);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  background: ${({ $active }) => ($active ? "var(--a-surface)" : "transparent")};
  color: ${({ $active }) => ($active ? "var(--a-ink)" : "var(--a-ink-2)")};
  box-shadow: ${({ $active }) => ($active ? "var(--a-shadow)" : "none")};
  ${focusVisible}

  @media (max-width: 640px) {
    min-height: 38px;
  }
`;

/** The id of a tab, for the panel's aria-labelledby when the tabs get a panelId. */
export const segmentedTabId = (panelId: string, id: string) => `${panelId}-tab-${id}`;

export const SegmentedTabs = <T extends string>({
  items,
  label,
  onChange,
  panelId,
  value,
}: {
  items: { id: T; label: ReactNode; count?: number }[];
  label: string;
  onChange: (value: T) => void;
  /** The tabpanel these tabs switch; it labels itself with segmentedTabId. */
  panelId?: string;
  value: T;
}) => {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (index + delta + items.length) % items.length;
    refs.current[next]?.focus();
    onChange(items[next]!.id);
  };

  return (
    <TabsRoot role="tablist" aria-label={label}>
      {items.map((item, index) => (
        <Tab
          key={item.id}
          ref={(element) => {
            refs.current[index] = element;
          }}
          id={panelId ? segmentedTabId(panelId, item.id) : `${baseId}-${item.id}`}
          role="tab"
          aria-controls={panelId}
          type="button"
          aria-selected={item.id === value}
          tabIndex={item.id === value ? 0 : -1}
          $active={item.id === value}
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {item.label}
          {item.count ? <Badge $tone="danger">{item.count}</Badge> : null}
        </Tab>
      ))}
    </TabsRoot>
  );
};

/* ---------- Layout helpers ---------- */

export const Stack = styled.div<{ $gap?: number }>`
  display: grid;
  gap: ${({ $gap = 16 }) => $gap}px;
  min-width: 0;
`;

export const Row = styled.div<{ $gap?: number; $wrap?: boolean; $justify?: string }>`
  display: flex;
  align-items: center;
  flex-wrap: ${({ $wrap = true }) => ($wrap ? "wrap" : "nowrap")};
  justify-content: ${({ $justify = "flex-start" }) => $justify};
  gap: ${({ $gap = 8 }) => $gap}px;
  min-width: 0;
`;

export const Muted = styled.span`
  color: var(--a-ink-2);
`;

/** A secondary line under a heading: who, when, what for. */
export const Meta = styled.p`
  margin: 0;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
  overflow-wrap: anywhere;
`;

/** A link-looking button that sits inside a sentence, on its baseline. */
export const TextButton = styled.button`
  position: relative;
  /* A word in a sentence; taps land on a 44px halo. */
  ${hitArea()}
  display: inline;
  padding: 0;
  border: 0;
  background: none;
  color: var(--a-ink);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  ${focusVisible}

  &:hover {
    color: var(--a-ink-2);
  }
`;

/**
 * What is wrong with a value, right under its field (owner rule: toasts are for
 * results of actions; what a field needs stays at the field).
 */
export const FieldError = styled.p`
  margin: 0;
  max-width: 560px;
  color: var(--a-danger);
  font-size: var(--a-text-xs);
  font-weight: 600;
  line-height: 1.45;
`;

/** Small grey help text under a control. */
export const FieldNote = styled.p`
  margin: 0;
  max-width: 560px;
  color: var(--a-ink-3);
  font-size: var(--a-text-xs);
  line-height: 1.45;
`;

export const Mono = styled.span`
  font-family: var(--a-mono);
  font-size: var(--a-text-xs);
  color: var(--a-ink-2);
  overflow-wrap: anywhere;
`;

/* The site's own Instagram and Telegram marks (src/svg/Insta, Telegram) without
   their wine circle: a thin outline as tall as a capital, in each network's own
   colours (owner, 2026-12-12): Instagram's gradient, Telegram's blue. */
const NetworkSvg = styled.svg`
  display: inline-block;
  flex-shrink: 0;
  width: 1.05em;
  height: 1.05em;
  margin-right: 0.28em;
  vertical-align: -0.17em;
`;

const VisuallyHidden = styled.span`
  ${visuallyHidden}
`;

const NETWORK_NAMES = { instagram: "Instagram", telegram: "Telegram" } as const;
const TELEGRAM_BLUE = "#229ed9";
const INSTAGRAM_STOPS = ["#feda75", "#fa7e1e", "#d62976", "#962fbf", "#4f5bd5"];

/** A person's network, drawn instead of its name; the name stays for screen readers. */
export const NetworkIcon = ({ network }: { network: "instagram" | "telegram" }) => {
  const gradientId = useId();
  const stroke = network === "instagram" ? `url(#${gradientId})` : TELEGRAM_BLUE;

  return (
    <>
      <NetworkSvg
        viewBox="13.1 13.1 17.8 17.8"
        fill="none"
        stroke={stroke}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        focusable="false"
      >
        {network === "instagram" ? (
          <>
            <defs>
              <linearGradient
                id={gradientId}
                x1="14"
                y1="30"
                x2="30"
                y2="14"
                gradientUnits="userSpaceOnUse"
              >
                {INSTAGRAM_STOPS.map((color, index) => (
                  <stop
                    key={color}
                    offset={index / (INSTAGRAM_STOPS.length - 1)}
                    stopColor={color}
                  />
                ))}
              </linearGradient>
            </defs>
            <path d="M14.0834 21.9999C14.0834 18.268 14.0834 16.402 15.2427 15.2426C16.4021 14.0833 18.2681 14.0833 22 14.0833C25.732 14.0833 27.598 14.0833 28.7574 15.2426C29.9167 16.402 29.9167 18.268 29.9167 21.9999C29.9167 25.7318 29.9167 27.5978 28.7574 28.7573C27.598 29.9166 25.732 29.9166 22 29.9166C18.2681 29.9166 16.4021 29.9166 15.2427 28.7573C14.0834 27.5978 14.0834 25.7318 14.0834 21.9999Z" />
            <path d="M25.75 22C25.75 24.0711 24.0711 25.75 22 25.75C19.9289 25.75 18.25 24.0711 18.25 22C18.25 19.9289 19.9289 18.25 22 18.25C24.0711 18.25 25.75 19.9289 25.75 22Z" />
            <path d="M26.5907 17.4167H26.5823" strokeWidth={2.2} />
          </>
        ) : (
          <path d="M21.9877 24.8402L24.6888 27.9113C25.6896 29.0491 26.19 29.618 26.7138 29.4795C27.2375 29.341 27.4172 28.5923 27.7763 27.0948L29.7689 18.7882C30.3222 16.4819 30.5988 15.3288 29.9838 14.76C29.369 14.1912 28.3032 14.6144 26.1716 15.4607L16.2821 19.3871C14.5773 20.0639 13.7248 20.4024 13.6707 20.984C13.6652 21.0435 13.6651 21.1034 13.6705 21.1629C13.7228 21.7447 14.5742 22.0861 16.277 22.7686C17.0485 23.0778 17.4343 23.2325 17.7108 23.5287C17.7419 23.5619 17.7718 23.5964 17.8005 23.632C18.0553 23.9487 18.1641 24.3642 18.3816 25.1953L18.7886 26.7508C19.0003 27.5596 19.1061 27.964 19.3832 28.0192C19.6604 28.0742 19.9017 27.7389 20.3843 27.0682L21.9877 24.8402ZM21.9877 24.8402L21.7228 24.5642C21.4214 24.2501 21.2708 24.0931 21.2708 23.8979C21.2708 23.7027 21.4214 23.5457 21.7228 23.2315L24.7003 20.1284" />
        )}
      </NetworkSvg>
      <VisuallyHidden>{NETWORK_NAMES[network]} </VisuallyHidden>
    </>
  );
};

/** A warm envelope beside an email address, in the same size as the network marks. */
const MAIL_COLOR = "#d9822b";

export const MailIcon = () => (
  <NetworkSvg
    viewBox="1.2 2.6 21.6 18.8"
    fill="none"
    stroke={MAIL_COLOR}
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
    focusable="false"
  >
    <rect width="20" height="16" x="2" y="4" rx="2.5" />
    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
  </NetworkSvg>
);

/** An email led by the envelope (owner, 2026-12-13), the way a handle is led by its network. */
export const EmailText = ({ email }: { email: string }) => (
  <span>
    <MailIcon />
    {email}
  </span>
);

const HandleAnchor = styled.a`
  color: inherit;
  text-decoration: underline;
  text-decoration-color: var(--a-border-strong);
  text-underline-offset: 2px;
  overflow-wrap: anywhere;
  ${focusVisible}

  &:hover {
    color: var(--a-accent);
  }
`;

/**
 * A person's handle as a link to the profile, led by the network's mark instead of
 * its name (owner, 2026-12-12): no «Instagram»/«Telegram» words next to a handle.
 * A stored value that is not a handle (an old invitation's «Для кого» label, a
 * name typed at payment) stays plain text: no «@», no mark, no link.
 */
export const HandleLink = ({
  handle,
  network,
}: {
  handle: string;
  network: "instagram" | "telegram";
}) => {
  if (!isNetworkHandle(network, handle)) return <span>{handle.trim()}</span>;
  const name = handle.trim().replace(/^@+/u, "");
  const href =
    network === "instagram"
      ? `https://www.instagram.com/${encodeURIComponent(name)}/`
      : `https://t.me/${encodeURIComponent(name)}`;

  return (
    <HandleAnchor
      href={href}
      target="_blank"
      rel="noreferrer"
      title={network === "instagram" ? "Профиль в Instagram" : "Профиль в Telegram"}
    >
      <NetworkIcon network={network} />@{name}
    </HandleAnchor>
  );
};
