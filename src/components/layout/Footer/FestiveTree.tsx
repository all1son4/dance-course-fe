import { Layer } from "./FestiveTree.styles";

/**
 * The winter holidays: a tree wound from the header garland's copper thread, with a
 * few presents, standing on the footer's top edge. Shows only while the holiday look
 * is on (lib/festive.ts).
 */
export default function FestiveTree() {
  return (
    <>
      <Layer $art="base" aria-hidden="true" />
      <Layer $art="glow-a" aria-hidden="true" />
      <Layer $art="glow-b" aria-hidden="true" />
    </>
  );
}
