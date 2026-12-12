import type { AnchorHTMLAttributes, HTMLAttributeAnchorTarget, ReactNode } from "react";

/**
 * `live` turns on the real backdrop blur. Needed when the card is pinned over
 * scrolling content - on a flat background the blur is invisible and only costs
 * a backdrop root.
 */
export type InteractiveCardFrost = "static" | "live";

export type InteractiveCardOccasionTheme = "black-friday";

export type InteractiveCardOccasion = {
  theme: InteractiveCardOccasionTheme;
  label: string;
  /** A short figure shown as a chip after the label: "−33%". */
  highlight?: string;
};

export type InteractiveCardProps = {
  analyticsCollection?: "offline_courses" | "online_courses";
  analyticsId?: string;
  title: string;
  /** A photo in place of the tinted header; the title then sits on the photo. */
  headerPhoto?: string;
  frost?: InteractiveCardFrost;
  /** Omit to restore the standard card, including its header and button. */
  occasion?: InteractiveCardOccasion;
  /** On sale now: while the holiday look is on, its divider becomes a satin ribbon. */
  gift?: boolean;
  topRowContent?: ReactNode;
  bottomRowContent?: ReactNode;
  buttonText?: string;
  buttonHref?: string;
  buttonPrefetch?: boolean;
  buttonTarget?: HTMLAttributeAnchorTarget;
  buttonRel?: AnchorHTMLAttributes<HTMLAnchorElement>["rel"];
  /** An inactive button with no link («Запись закрыта»): the card says why, nothing happens on press. */
  buttonDisabled?: boolean;
  isTopRowCollapsible?: boolean;
  defaultCollapseTopRow?: boolean;
};
