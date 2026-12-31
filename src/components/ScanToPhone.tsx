import qrcode from "qrcode-generator";

/** The page you're on, as a code to point a phone at. Drawn here, not fetched:
 *  the link has the whole message in it. */
export default function ScanToPhone() {
  const code = qrcode(0, "L");
  code.addData(location.href);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  }
  return (
    <section className="card scan">
      <svg viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label="Code for this link">
        <rect x="-3" y="-3" width={size + 6} height={size + 6} fill="#fff" />
        <path d={path} fill="#141a3a" shapeRendering="crispEdges" />
      </svg>
      <p>
        <b>Better on your phone</b>
        <br />
        Point your camera at this to open it there.
      </p>
    </section>
  );
}
