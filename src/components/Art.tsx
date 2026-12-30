import hands from "../assets/hands.svg?raw";
import shakeDry from "../assets/shake-dry.svg?raw";
import shake from "../assets/shake.svg?raw";

/** The drawings use the classic colors; on screen they follow the palette. */
const PAINT: Record<string, string> = {
  "#2340e0": "var(--me)",
  "#1328a0": "var(--me-deep)",
  "#5f78ff": "var(--me-lit)",
  "#ff7a3d": "var(--them)",
  "#d9531a": "var(--them-deep)",
  "#ffa476": "var(--them-lit)",
};

const paint = (svg: string) => svg.replace(/#[0-9a-f]{6}/g, (hex) => PAINT[hex] ?? hex);

const DRAWINGS = { shake: paint(shake), "shake-dry": paint(shakeDry), hands: paint(hands) };

/** One of our own drawings, in the colors people picked. */
export function Art({ name, className = "" }: { name: keyof typeof DRAWINGS; className?: string }) {
  return (
    <div
      className={`art ${className}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: DRAWINGS[name] }}
    />
  );
}
