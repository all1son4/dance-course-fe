import Button from "@/components/common/Button";
import SvgAsset from "@/components/common/SvgAsset";
import { PriceDrop, StrikeDraw } from "@/components/other/BlackFriday";
import GiftRibbon from "@/components/other/GiftRibbon";
import PreviewClip from "@/components/other/PreviewClip";
import VideoPlayer from "@/components/other/VideoPlayer/VideoPlayer";
import { previewClipRootProps } from "@/lib/preview-clip";

import ChoreoCampaignBadge from "./ChoreoCampaignBadge";
import {
  ButtonBox,
  CampaignBackdrop,
  CARD_MEDIA_RADIUS,
  CardContainer,
  CardFooter,
  CardHighlight,
  CardHighlights,
  CardPrice,
  CardPriceFact,
  CardPriceLabel,
  CardPriceLine,
  CardSubtitle,
  CardSurface,
  CardText,
  CardTitle,
  CompareAtPrice,
  IconBox,
  InteractiveBox,
  PosterBox,
  PriceAnchorCurrent,
  PriceAnchorLabel,
  PriceAnchorRow,
} from "./ChoreoCard.styles";
import type { ChoreoCardProps } from "./ChoreoCard.types";

export default function ChoreoCard({
  analyticsId,
  campaignBadge,
  campaignHighlight,
  firstButtonOptions,
  highlights,
  icon,
  posterColor,
  posterSrc,
  previewSrc,
  price,
  priceAnchor,
  priceDrop,
  priceLabel,
  secondButtonOptions,
  specialOffer,
  subtitle,
  title,
  videoSrc,
}: ChoreoCardProps) {
  const hasFirstButton = Boolean(firstButtonOptions?.text);
  const hasSecondButton = Boolean(secondButtonOptions?.text);
  const hasHighlights = Boolean(highlights?.length);
  const compareAt = priceAnchor && (
    <CompareAtPrice>
      <PriceAnchorLabel>{priceAnchor.label}</PriceAnchorLabel>
      {priceDrop ? (
        <StrikeDraw>{priceAnchor.compareAt}</StrikeDraw>
      ) : (
        <s>{priceAnchor.compareAt}</s>
      )}
    </CompareAtPrice>
  );

  return (
    <CardContainer {...(previewSrc ? previewClipRootProps : {})}>
      {icon && <IconBox className="choreoCardIconBox">{icon}</IconBox>}
      <CardSurface
        className="choreoCardSurface"
        $isCampaign={Boolean(campaignBadge)}
        $isSpecialOffer={specialOffer}
      >
        {hasFirstButton || hasSecondButton ? <GiftRibbon /> : null}
        {campaignBadge && <CampaignBackdrop aria-hidden="true" />}
        {campaignBadge && (
          <ChoreoCampaignBadge>
            {campaignBadge}
            {campaignHighlight ? <b>{campaignHighlight}</b> : null}
          </ChoreoCampaignBadge>
        )}
        {videoSrc && (
          <VideoPlayer
            analyticsId={analyticsId}
            src={videoSrc}
            previewSrc={previewSrc}
            poster={posterSrc}
            posterColor={posterColor}
            iconSize="40px"
            buttonSize="80px"
            radius={CARD_MEDIA_RADIUS}
            aspectRatio="1 / 0.67"
          />
        )}
        {!videoSrc && posterSrc && (
          <PosterBox style={posterColor ? { backgroundColor: posterColor } : undefined}>
            <SvgAsset
              src={posterSrc}
              width={1290}
              height={966}
              sizes="(max-width: 767px) 100vw, (max-width: 1200px) 50vw, 390px"
              unoptimized
            />
            {previewSrc && <PreviewClip src={previewSrc} />}
          </PosterBox>
        )}
        <InteractiveBox>
          {(title || subtitle || hasHighlights) && (
            <CardText>
              {title && <CardTitle>{title}</CardTitle>}
              {subtitle && <CardSubtitle>{subtitle}</CardSubtitle>}
              {!price && priceAnchor?.current && (
                <PriceAnchorRow>
                  {compareAt}
                  <PriceAnchorCurrent>{priceAnchor.current}</PriceAnchorCurrent>
                </PriceAnchorRow>
              )}
              {hasHighlights && (
                <CardHighlights>
                  {highlights?.map((highlight) => (
                    <CardHighlight key={highlight}>{highlight}</CardHighlight>
                  ))}
                </CardHighlights>
              )}
            </CardText>
          )}
          {(price || hasFirstButton || hasSecondButton) && (
            <CardFooter>
              {price && (
                <CardPriceFact $isCampaign={Boolean(campaignBadge)}>
                  {priceLabel && <CardPriceLabel>{priceLabel}</CardPriceLabel>}
                  <CardPriceLine>
                    <CardPrice>
                      {priceDrop ? (
                        <PriceDrop from={priceDrop.from} to={priceDrop.to} />
                      ) : (
                        price
                      )}
                    </CardPrice>
                    {compareAt}
                  </CardPriceLine>
                </CardPriceFact>
              )}
              <ButtonBox>
                {firstButtonOptions?.text && (
                  <Button
                    buttonText={firstButtonOptions.text}
                    // Cards repeat the same button text; screen readers get the product too.
                    aria-label={
                      title ? `${firstButtonOptions.text} — ${title}` : undefined
                    }
                    href={firstButtonOptions.href}
                    prefetch={false}
                    rel="nofollow"
                    analytics={firstButtonOptions.analytics}
                  />
                )}
                {secondButtonOptions?.text && (
                  <Button
                    variant={hasFirstButton ? "secondary" : "primary"}
                    buttonText={secondButtonOptions.text}
                    aria-label={
                      title ? `${secondButtonOptions.text} — ${title}` : undefined
                    }
                    href={secondButtonOptions.href}
                    prefetch={false}
                    rel="nofollow"
                    analytics={secondButtonOptions.analytics}
                  />
                )}
              </ButtonBox>
            </CardFooter>
          )}
        </InteractiveBox>
      </CardSurface>
    </CardContainer>
  );
}
