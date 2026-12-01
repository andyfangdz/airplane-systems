"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { SimulationShell } from "@/components/engine/ComponentShell";
import { Toggle } from "@/components/engine/chrome";
import { studyGroups } from "@/components/pickerEntries";
import { EIGHTS_ON_PYLONS } from "@/maneuvers";
import { AIRSPEED_KT, makePattern, PHASES } from "@/maneuvers/eights-on-pylons";
import "./maneuvers.css";

const Scene = dynamic(() => import("./PylonScene"), { ssr: false });
const FAA =
  "https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/08_afh_ch7.pdf#page=14";
const DENKER = "https://www.av8n.com/how/htm/maneuver.html#sec-on-pylons";
const CUES = [
  "Cross diagonally between the pylons toward the start of the turn on pylon A.",
  "Follow the right wing’s sightline to the base of pylon A. It stays there throughout the turn.",
  "Roll wings level and cross diagonally. Shift attention from pylon A to pylon B.",
  "The left wing is low. Its sightline meets pylon B as the airplane turns in the opposite direction.",
  "Roll wings level and return to the entry heading between the pylons.",
];
const CALM = makePattern(0);
const WINDY = makePattern(15);

export default function EightsOnPylons() {
  const [windy, setWindy] = useState(true);
  const [overhead, setOverhead] = useState(false);
  const pattern = windy ? WINDY : CALM;
  const [fraction, setFraction] = useState(0.15);
  const [running, setRunning] = useState(false);
  const playing = running && fraction < 1;
  const time = fraction * pattern.duration;
  const frame = pattern.sample(time);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const advance = ((now - last) * 4) / (1000 * pattern.duration);
      last = now;
      setFraction((f) => Math.min(1, f + advance));
    }, 40);
    return () => window.clearInterval(timer);
  }, [playing, pattern]);

  function seek(value: number) {
    setRunning(false);
    setFraction(value);
  }

  return (
    <SimulationShell
      id={EIGHTS_ON_PYLONS.id}
      current={EIGHTS_ON_PYLONS}
      kind="maneuver"
      groups={studyGroups({ maneuver: EIGHTS_ON_PYLONS.id })}
      scene={<Scene pattern={pattern} time={time} overhead={overhead} windy={windy} />}
      toolbar={
        <Toggle on={overhead} title="View the ground track from above" onClick={() => setOverhead(!overhead)}>
          Overhead
        </Toggle>
      }
      foot={
        <div className="maneuver-key" aria-label="Diagram legend">
          <span>Flightpath</span>
          <span>Ground track</span>
          <span>Wing sightline</span>
        </div>
      }
      panel={
        <div className="panel-inner maneuver-panel">
          <p className="maneuver-intro">
            Keep a sightline parallel to the wings on one pylon, then reverse the turn and pick up the other.
          </p>
          <section aria-labelledby="phase-title">
            <h2 id="phase-title">Maneuver sequence</h2>
            <div className="maneuver-phases" role="group" aria-label="Jump to phase">
              {PHASES.map((label, i) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={i === frame.phase}
                  onClick={() => {
                    const start = pattern.starts[i];
                    const end = pattern.starts[i + 1] ?? pattern.duration;
                    seek((start + (i === 0 ? 0 : (end - start) / 2)) / pattern.duration);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="maneuver-cue">{CUES[frame.phase]}</p>
            <div className="maneuver-playback">
              <button
                onClick={() => {
                  if (fraction >= 1) setFraction(0);
                  setRunning(!playing);
                }}
              >
                {playing ? "Pause" : fraction >= 1 ? "Replay" : "Play"} <small>4×</small>
              </button>
              <input
                type="range"
                aria-label="Maneuver progress"
                min="0"
                max="1000"
                step="1"
                value={Math.round(fraction * 1000)}
                aria-valuetext={`${PHASES[frame.phase]}, ${Math.round(fraction * 100)}%`}
                onChange={(event) => seek(Number(event.target.value) / 1000)}
              />
            </div>
          </section>
          <section aria-labelledby="wind-title">
            <h2 id="wind-title">Wind and pivotal altitude</h2>
            <div className="maneuver-wind" role="group" aria-label="Wind condition">
              <button aria-pressed={!windy} onClick={() => setWindy(false)}>
                Calm
              </button>
              <button aria-pressed={windy} onClick={() => setWindy(true)}>
                From north · 15 kt
              </button>
            </div>
            <dl className="maneuver-data">
              <div>
                <dt>Groundspeed</dt>
                <dd>
                  {Math.round(frame.groundspeedKt)} <small>kt</small>
                </dd>
              </div>
              <div>
                <dt>Height above pylons</dt>
                <dd>
                  {Math.round(frame.altitudeFt)} <small>ft</small>
                </dd>
              </div>
            </dl>
            <p>
              {windy
                ? "Watch the airplane descend as it turns upwind and climb as it turns downwind. The sightline stays on the pylon as the radius changes."
                : "In calm air the turn has a constant radius. At 100 kt, the sightline stays on the pylon at about 885 ft above it."}
            </p>
            <p>
              If the pylon appears to move forward of the wing reference, descend. If it appears to move aft, climb.
            </p>
          </section>
          <section className="maneuver-sources" aria-labelledby="source-title">
            <h2 id="source-title">References</h2>
            <a href={FAA}>FAA Airplane Flying Handbook · Chapter 7, pp. 7-14–7-17</a>
            <a href={DENKER}>See How It Flies · §16.17, Eights and Turns on Pylons</a>
            <p>
              The FAA estimates height in feet by dividing groundspeed in knots squared by 11.3. In wind this example
              uses Denker’s constant-airspeed model at {AIRSPEED_KT} kt, which predicts a smaller height change. The
              terrain is level, the airplane is enlarged and the roll transitions are simplified.
            </p>
          </section>
        </div>
      }
    />
  );
}
