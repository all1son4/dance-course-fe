import { Layer } from "./Garland.styles";

/**
 * The winter holidays: a string of small lights wound around the ends of the header
 * pill. Shows only while the holiday look is on (lib/festive.ts). The far side of the
 * string passes behind the glass, which blurs it; two layers of glow breathe in turn.
 */
export default function Garland() {
  return (
    <>
      <Layer $art="back" aria-hidden="true" />
      <Layer $art="front" aria-hidden="true" />
      <Layer $art="glow-a" aria-hidden="true" />
      <Layer $art="glow-b" aria-hidden="true" />
    </>
  );
}
