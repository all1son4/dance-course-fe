"use client";

import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  ElementType,
  ReactNode,
} from "react";

import { useCookieConsent } from "@/components/common/CookieConsent";
import {
  getLinkRel,
  HASH_PREFIX,
  isInDocumentHashHref,
  isModifiedClickEvent,
  isSameRoute,
  SELF_TARGET,
  shouldTrackRouteLoading,
} from "@/lib/button-navigation";
import { getCtaEventProperties, trackAnalyticsEvent } from "@/lib/mixpanel-analytics";

import {
  ButtonAnchorWrapper,
  ButtonContent,
  ButtonLabel,
  ButtonLabelText,
  ButtonLinkWrapper,
  ButtonSpinner,
  ButtonSpinnerHolder,
  ButtonSpinnerSlot,
  StyledButton,
} from "./Button.styles";
import type { ButtonProps, ButtonSize } from "./Button.types";
import { useHashLinkClick } from "./useHashLinkClick";
import { useMeaningfulImpression } from "./useMeaningfulImpression";
import { useRouteLoadingState } from "./useRouteLoadingState";

type LinkClickHandler = NonNullable<AnchorHTMLAttributes<HTMLAnchorElement>["onClick"]>;

const DEFAULT_BUTTON_TYPE = "button";

const renderButtonContent = (
  content: ReactNode,
  isButtonLoading: boolean,
  size: ButtonSize,
  loadingText?: string,
) => {
  const showsLoadingText = Boolean(loadingText) && isButtonLoading;

  return (
    <ButtonContent>
      <ButtonLabel>
        <ButtonLabelText
          $isHidden={showsLoadingText}
          aria-hidden={showsLoadingText || undefined}
        >
          {content}
        </ButtonLabelText>
        {loadingText ? (
          <ButtonLabelText
            $isHidden={!showsLoadingText}
            aria-hidden={!showsLoadingText || undefined}
          >
            {loadingText}
          </ButtonLabelText>
        ) : null}
      </ButtonLabel>
      <ButtonSpinnerSlot $isLoading={isButtonLoading} $size={size}>
        <ButtonSpinnerHolder $isLoading={isButtonLoading}>
          <ButtonSpinner aria-hidden $size={size} />
        </ButtonSpinnerHolder>
      </ButtonSpinnerSlot>
    </ButtonContent>
  );
};

export default function Button<T extends ElementType = "button">({
  variant = "primary",
  width = "100%",
  buttonText = "",
  size = "lg",
  frost = "static",
  href = "",
  prefetch,
  target = SELF_TARGET,
  isLoading = false,
  loadingText,
  analytics,
  children,
  ...rest
}: ButtonProps<T>) {
  const { canUseAnalytics, isReady: isCookieConsentReady } = useCookieConsent();
  const { isRouteLoading, startRouteLoadingState } = useRouteLoadingState();
  const buttonProps = rest as ButtonHTMLAttributes<HTMLButtonElement>;
  const {
    disabled: isDisabled,
    rel: relFromProps,
    onClick: onLinkClick,
    ...restLinkProps
  } = rest as AnchorHTMLAttributes<HTMLAnchorElement> & {
    disabled?: boolean;
    type?: string;
  };
  const linkRel = getLinkRel(target, relFromProps);
  const shouldDisableAutoScroll = href.includes(HASH_PREFIX) && target === SELF_TARGET;
  const isButtonLoading = isLoading || isRouteLoading;
  const getSemanticEventProperties = () =>
    analytics ? getCtaEventProperties(analytics, href) : null;
  const analyticsImpressionKey = analytics
    ? JSON.stringify([
        analytics.id,
        analytics.placement,
        analytics.currency,
        analytics.is_renewal,
        analytics.offer_code,
        analytics.offer_id,
        analytics.product_code,
        analytics.product_id,
        analytics.value,
        href,
      ])
    : "";
  const impressionTargetRef = useMeaningfulImpression({
    enabled:
      Boolean(analytics) &&
      isCookieConsentReady &&
      canUseAnalytics &&
      !isDisabled &&
      !isButtonLoading,
    impressionKey: analyticsImpressionKey,
    onImpression: () => {
      const properties = getSemanticEventProperties();

      if (properties) {
        void trackAnalyticsEvent("cta_impression", properties);
      }
    },
  });
  const trackSemanticClick = () => {
    const properties = getSemanticEventProperties();

    if (properties) {
      void trackAnalyticsEvent("cta_clicked", properties);
    }
  };
  const handleLinkClick: LinkClickHandler = (event) => {
    onLinkClick?.(event);

    if (!event.defaultPrevented) {
      trackSemanticClick();
    }
  };
  const onHashLinkClick = useHashLinkClick({
    href,
    isDisabled,
    onLinkClick: handleLinkClick,
  });

  const buttonContent = renderButtonContent(
    children ?? buttonText,
    isButtonLoading,
    size,
    loadingText,
  );

  if (href && isInDocumentHashHref(href, target)) {
    return (
      <ButtonAnchorWrapper
        ref={impressionTargetRef}
        $frost={frost}
        $size={size}
        $variant={variant}
        $width={width}
        href={href}
        rel={linkRel}
        target={target}
        {...restLinkProps}
        onClick={onHashLinkClick}
        aria-disabled={isDisabled || undefined}
      >
        {buttonContent}
      </ButtonAnchorWrapper>
    );
  }

  if (href) {
    const onRouteLinkClick: LinkClickHandler = (event) => {
      if (isDisabled) {
        event.preventDefault();
        return;
      }

      handleLinkClick(event);

      if (event.defaultPrevented) {
        return;
      }

      if (!shouldTrackRouteLoading(href, target) || isModifiedClickEvent(event)) {
        return;
      }

      if (isSameRoute(href, window.location.href)) {
        return;
      }

      startRouteLoadingState();
    };

    return (
      <ButtonLinkWrapper
        ref={impressionTargetRef}
        $frost={frost}
        $size={size}
        $variant={variant}
        $width={width}
        $isLoading={isButtonLoading}
        href={href}
        prefetch={prefetch}
        scroll={shouldDisableAutoScroll ? false : undefined}
        rel={linkRel}
        target={target}
        {...restLinkProps}
        onClick={onRouteLinkClick}
        aria-busy={isButtonLoading || undefined}
        aria-disabled={isDisabled || isButtonLoading || undefined}
      >
        {buttonContent}
      </ButtonLinkWrapper>
    );
  }

  return (
    <StyledButton
      ref={impressionTargetRef}
      $frost={frost}
      $variant={variant}
      $width={width}
      $size={size}
      $isLoading={isButtonLoading}
      {...buttonProps}
      onClick={(event) => {
        // Loading is aria-disabled rather than disabled, so keyboard focus
        // stays on the button; a click (or Enter in the form) does nothing.
        if (isButtonLoading) {
          event.preventDefault();
          return;
        }

        buttonProps.onClick?.(event);

        if (!event.defaultPrevented) {
          trackSemanticClick();
        }
      }}
      disabled={buttonProps.disabled}
      aria-disabled={isButtonLoading || undefined}
      aria-busy={isButtonLoading || undefined}
      type={buttonProps.type ?? DEFAULT_BUTTON_TYPE}
    >
      {buttonContent}
    </StyledButton>
  );
}
