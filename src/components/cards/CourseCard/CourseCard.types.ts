import type { ReactNode } from "react";

import type { ButtonAnalyticsMetadata } from "@/lib/mixpanel-analytics";

export type CourseCardProps = {
  analyticsId?: string;
  icon?: ReactNode;
  title?: string;
  subtitle?: string;
  cardContent?: ReactNode | string;
  buttonText?: string;
  buttonHref?: string;
  buttonAnalytics?: ButtonAnalyticsMetadata;
  buttonPrefetch?: boolean;
  buttonRel?: string;
  buttonTarget?: string;
  /** Marks the button as an anchor the page's sticky CTA mirrors. */
  buttonIsStickyAnchor?: boolean;
  /** On sale now: while the holiday look is on, a satin ribbon sits above the button. */
  gift?: boolean;
  bgColor?: string;
  /** "raised" for cards resting on the white slab, where plain glass loses its edge. */
  surface?: "default" | "raised";
};
