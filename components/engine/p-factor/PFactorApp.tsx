"use client";

import { useState } from "react";
import { Slider } from "@/components/ui/controls";
import { propellerLoading, SECTION_PITCH_DEG } from "@/engines/components/p-factor/model";
import { ComponentShell } from "../ComponentShell";
import { Toggle } from "../chrome";
import PFactorScene, { type PropellerView } from "./PFactorScene";
import "./p-factor.css";

const SOURCE = "https://www.faa.gov/sites/faa.gov/files/07_phak_ch5_0.pdf";

/** Overhead view of the cycle-averaged thrust line relative to the airplane's centerline. */
function YawDiagram({ offset, thrust, yawMoment }: { offset: number; thrust: number; yawMoment: number }) {
  const thrustX = 105 + offset * 60; // The propeller bar spans 60 diagram units each side.
  const tip = 67 - 0.48 * thrust;
  return (
    <svg className="pf-plan" viewBox="0 0 210 142" aria-hidden="true">
      <path
        className="pf-airframe"
        d="M105 56 Q112 57 113 74 L115 84 L167 96 Q170 97 170 102 L115 96 L109 120 L126 125 L127 129 L106 126 L104 132 L102 126 L83 129 L84 125 L101 120 L95 96 L40 102 Q40 97 43 96 L95 84 L97 74 Q98 57 105 56Z"
      />
      <path d="M45 67 H165" className="pf-prop-line" />
      <path d="M105 9 V136" className="pf-centerline" />
      {thrust > 0 && (
        <g className="pf-net">
          <path d={`M${thrustX} 68 V${tip}`} strokeWidth="3" />
          <path d={`M${thrustX - 4} ${tip + 4} l4 -7 4 7 Z`} />
        </g>
      )}
      {yawMoment !== 0 && (
        <g className="pf-yaw" transform={yawMoment > 0 ? "translate(210 0) scale(-1 1)" : undefined}>
          <path d="M94 32 Q77 34 66 49" fill="none" strokeWidth="2.5" />
          <path d="M65 42 L64 52 L74 48Z" />
        </g>
      )}
    </svg>
  );
}

export default function PFactorApp() {
  const [angle, setAngle] = useState(12);
  const [thrust, setThrust] = useState(85);
  const [rotating, setRotating] = useState(false);
  const [magnify, setMagnify] = useState(true);
  const [view, setView] = useState<PropellerView>("pilot");
  const { offset, yawMoment } = propellerLoading(angle, thrust);
  const yaw = yawMoment === 0 ? "No P-factor yaw" : yawMoment < 0 ? "Nose yaws left" : "Nose yaws right";
  const reason = !thrust
    ? "With thrust at zero, neither blade produces a yawing moment."
    : !angle
      ? "With the shaft aligned to the airflow, both blades pull equally. The thrust line passes through the center."
      : angle > 0
        ? "More thrust on the descending side shifts the average thrust line to the pilot’s right."
        : "More thrust on the rising side shifts the average thrust line to the pilot’s left.";
  return (
    <ComponentShell
      id="p-factor"
      scene={
        <PFactorScene angle={angle} thrust={thrust} rotating={rotating} view={view} angleScale={magnify ? 3 : 1} />
      }
      toolbar={
        <>
          <select
            className="tb pf-view"
            aria-label="Propeller view"
            value={view}
            onChange={(event) => setView(event.target.value as PropellerView)}
          >
            <option value="pilot">Pilot view</option>
            <option value="rising">Rising blade side</option>
            <option value="descending">Descending blade side</option>
          </select>
          {view === "pilot" && (
            <Toggle on={rotating} title="Show blade rotation in slow motion" onClick={() => setRotating(!rotating)}>
              Slow rotation
            </Toggle>
          )}
        </>
      }
      foot={
        <div className="pf-legend">
          <span className="pf-key-wind">Local relative wind</span>
          <span className="pf-key-chord">Chord line</span>
          <span className="pf-key-thrust">Blade thrust</span>
          <label className="pf-magnify">
            <input type="checkbox" checked={magnify} onChange={(event) => setMagnify(event.target.checked)} />
            Magnify angles 3×
          </label>
        </div>
      }
      panel={
        <div className="panel-inner pf-panel">
          <h2>Blade loading</h2>
          <p className="lead">
            {view === "pilot"
              ? "Follow the wind and thrust arrows at each blade. Switch to either side view to see the angle between the local relative wind and the blade’s chord."
              : "Look across the hub from the " +
                view +
                " blade tip. The amber angle (α) lies between the blade’s chord and the incoming local relative wind."}
          </p>
          <h3>Flow conditions</h3>
          <Slider
            id="pf-angle"
            label="Shaft angle to airflow"
            min={-15}
            max={15}
            step={1}
            value={angle}
            onChange={setAngle}
            fmt={(v) => `${v > 0 ? "+" : ""}${v}°`}
          />
          <div className="pf-presets" role="group" aria-label="Shaft angle presets">
            {(
              [
                [-12, "Nose low"],
                [0, "Aligned"],
                [12, "Nose high"],
              ] as const
            ).map(([v, label]) => (
              <button type="button" key={v} aria-pressed={angle === v} onClick={() => setAngle(v)}>
                {label}
              </button>
            ))}
          </div>
          <Slider
            id="pf-thrust"
            label="Thrust level"
            min={0}
            max={100}
            step={1}
            value={thrust}
            onChange={setThrust}
            fmt={(v) => `${v}%`}
          />
          <h3>Yaw tendency</h3>
          <div className="pf-result">
            <YawDiagram offset={offset} thrust={thrust} yawMoment={yawMoment} />
            <div>
              <div className="pf-result-title">{yaw}</div>
              <p>{reason}</p>
            </div>
          </div>
          <p className="pf-caption">
            Viewed from above. The green arrow shows thrust averaged over one turn. The dashed line marks the airplane’s
            centerline.
          </p>
          <h3>Reading the model</h3>
          <p>
            The propeller turns clockwise from the pilot’s seat. Both blades have {SECTION_PITCH_DEG}° of pitch at the
            marked 75% radius station. The side views hold the blades horizontal.
          </p>
          <p>
            Each percentage is that blade’s share of total thrust. Green arrow length shows the amount of thrust. Tilt
            the shaft to redistribute the load, or lower thrust to shorten both arrows.
          </p>
          <p className="pf-caption">
            The angle control enlarges the drawing. The readouts always show the modeled angle. This fixed-speed example
            gives 3° with the shaft aligned. Arrow lengths illustrate relative loading.
          </p>
          <a href={SOURCE + (view === "pilot" ? "#page=32" : "#page=29")}>
            {view === "pilot"
              ? "FAA Pilot’s Handbook · Fig. 5-51, pp. 5-32–5-33"
              : "FAA Pilot’s Handbook · Fig. 5-44, p. 5-29"}
          </a>
        </div>
      }
    />
  );
}
