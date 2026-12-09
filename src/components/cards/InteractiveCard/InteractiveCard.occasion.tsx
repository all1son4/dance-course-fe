import { type ComponentType, useContext } from "react";

import { StampIn } from "@/components/other/BlackFriday/BlackFridayMotion";

import { OccasionBackdrop, OccasionPhotoBadge } from "./InteractiveCard.occasion.styles";
import { CardOccasionContext } from "./InteractiveCard.occasion-context";
import type { InteractiveCardOccasionTheme } from "./InteractiveCard.types";

/** Black Friday: the card's label ("Black Friday −33%") as a badge on the photo. */
function BlackFridayHeaderBadge() {
  const occasion = useContext(CardOccasionContext);

  return occasion ? (
    <StampIn as={OccasionPhotoBadge}>
      {occasion.label}
      {occasion.highlight ? <b>{occasion.highlight}</b> : null}
    </StampIn>
  ) : null;
}

/** Black Friday: pinstripes rising from the card's bottom (blackFridayBackdrop). */
function BlackFridayBackgroundArtwork() {
  return <OccasionBackdrop aria-hidden="true" />;
}

type OccasionArtworkSet = {
  header: ComponentType;
  background?: ComponentType;
};

export const occasionArtwork: Record<InteractiveCardOccasionTheme, OccasionArtworkSet> = {
  "black-friday": {
    header: BlackFridayHeaderBadge,
    background: BlackFridayBackgroundArtwork,
  },
};
