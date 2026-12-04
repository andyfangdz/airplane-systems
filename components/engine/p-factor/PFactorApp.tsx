"use client";

import { useState } from "react";
import { Slider } from "@/components/ui/controls";
import { propellerLoading, SECTION_PITCH_DEG } from "@/engines/components/p-factor/model";
import { ComponentShell } from "../ComponentShell";
import { Toggle } from "../chrome";
import PFactorScene from "./PFactorScene";
import BladeSideViews from "./BladeSideViews";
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
  const [sideViews, setSideViews] = useState(false);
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
        sideViews ? (
          <BladeSideViews angle={angle} />
        ) : (
          <PFactorScene angle={angle} thrust={thrust} rotating={rotating} />
        )
      }
      showCameraReset={!sideViews}
      toolbar={
        <>
          <Toggle
            on={sideViews}
            title="Compare both blade sections from the side"
            onClick={() => setSideViews(!sideViews)}
          >
            Blade side views
          </Toggle>
          {!sideViews && (
            <Toggle on={rotating} title="Show blade rotation in slow motion" onClick={() => setRotating(!rotating)}>
              Slow rotation
            </Toggle>
          )}
        </>
      }
      foot={
        sideViews ? (
          <div className="pf-legend pf-profile-key">
            <span>Chord line</span>
            <span>Local relative wind</span>
            <span>Plane of rotation</span>
          </div>
        ) : (
          <div className="pf-legend">
            <span>Blade thrust</span>
            <span>Relative wind</span>
          </div>
        )
      }
      panel={
        <div className="panel-inner pf-panel">
          <h2>{sideViews ? "Blade angle of attack" : "Blade loading"}</h2>
          <p className="lead">
            {sideViews
              ? "Angle of attack (α) is the angle between the blade’s chord line and its local relative wind. Tilt the shaft to compare the two blades as they pass through horizontal."
              : "Follow either blade around the disk. When the shaft tilts up into the airflow, the descending blade meets the air faster and pulls harder."}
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
          {sideViews ? (
            <p>
              Each section is viewed at 75% radius with its leading edge facing left. Both have {SECTION_PITCH_DEG}° of
              pitch. The example holds airspeed and rotational speed fixed, giving 3° of blade angle of attack with the
              shaft aligned. The thrust slider scales the force arrows.
            </p>
          ) : (
            <p>
              The propeller turns clockwise as seen from the pilot’s seat. Each green arrow follows its blade and grows
              with its forward thrust. The largest difference occurs when the blades pass through horizontal.
            </p>
          )}
          <p className="pf-caption">
            Arrow lengths illustrate relative loading. The model isolates P-factor from other turning tendencies.
          </p>
          {sideViews ? (
            <a href={SOURCE + "#page=29"}>FAA Pilot’s Handbook · Fig. 5-44, p. 5-29</a>
          ) : (
            <a href={SOURCE + "#page=32"}>FAA Pilot’s Handbook · Fig. 5-51, pp. 5-32–5-33</a>
          )}
        </div>
      }
    />
  );
}
