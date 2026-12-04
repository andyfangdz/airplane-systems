import { bladeSectionFlow, SECTION_PITCH_DEG } from "@/engines/components/p-factor/model";
import { afRing } from "@/lib/geometry";
import { D2R } from "@/lib/math";

// Same cambered section as installedPropeller at 75% radius. The leading edge is the origin.
const chord = 235;
const profile = afRing(0, 1, 0.12, 0.025, 40)
  .map(([x, y]) => [x * chord, -y * chord].join(","))
  .join(" ");

function BladeProfile({ side, angle }: { side: "rising" | "descending"; angle: number }) {
  const { inflowDeg, attackDeg } = bladeSectionFlow(angle, side);
  const name = side === "rising" ? "Rising blade" : "Descending blade";
  // Draw the angle upstream of the leading edge, where it stays clear of the section.
  const radius = 158;
  const onArc = (deg: number) => [-radius * Math.cos(deg * D2R), -radius * Math.sin(deg * D2R)];
  const wind = onArc(inflowDeg);
  const pitch = onArc(SECTION_PITCH_DEG);
  const [midX, midY] = onArc((inflowDeg + SECTION_PITCH_DEG) / 2);
  return (
    <figure className="pf-profile" aria-label={name}>
      <figcaption>
        <div>
          <strong>{name}</strong> <span>{side === "rising" ? "9 o’clock" : "3 o’clock"}</span>
        </div>
        <output aria-label={name + " angle of attack"}>α {attackDeg.toFixed(1)}°</output>
      </figcaption>
      <svg
        viewBox="0 0 520 145"
        role="img"
        aria-label={`${name} section at 75% radius, angle of attack ${attackDeg.toFixed(1)} degrees`}
      >
        <g transform="translate(253 70)">
          <path className="pf-rotation-plane" d="M-241 0 H247" />
          <g transform={`rotate(${SECTION_PITCH_DEG})`}>
            <polygon className="pf-airfoil" points={profile} />
            <path className="pf-chord" d={`M-241 0 H${chord + 12}`} />
          </g>
          <g className="pf-local-wind" transform={`rotate(${inflowDeg})`}>
            <path d="M-241 0 H-5" />
            <path d="M-4 0 l-11 -4 v8 Z" />
          </g>
          <path className="pf-angle-sector" d={`M0 0 L${wind} A${radius} ${radius} 0 0 1 ${pitch} Z`} />
          <path
            className="pf-angle-mark"
            d={`M${wind} A${radius} ${radius} 0 0 1 ${pitch} M${midX} ${midY} l-15 19 h-10`}
          />
          <text className="pf-alpha" x={midX - 30} y={midY + 23} textAnchor="end">
            α
          </text>
        </g>
      </svg>
    </figure>
  );
}

export default function BladeSideViews({ angle }: { angle: number }) {
  return (
    <section className="pf-sections" aria-label="Blade side views">
      <div className="pf-profiles">
        <BladeProfile side="rising" angle={angle} />
        <BladeProfile side="descending" angle={angle} />
      </div>
    </section>
  );
}
