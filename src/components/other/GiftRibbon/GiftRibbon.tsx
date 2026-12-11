import { Clip, Ribbon } from "./GiftRibbon.styles";

/**
 * The winter holidays: a thin satin ribbon across the card's top left corner, for
 * what can be bought right now. The card must be `position: relative`; its radius
 * clips the ribbon. Shows only while the holiday look is on (lib/festive.ts).
 */
export default function GiftRibbon() {
  return (
    <Clip aria-hidden="true">
      <Ribbon />
    </Clip>
  );
}
