import { createSimulation } from "@/lib/simulation";
import { rampFlight } from "./flight";
import { initialLive, initialSim, solve, type Sim, type Elec } from "./model";
import { stepModel } from "./step";

/** `caps` runs or resets the deployment; `scenario` puts the airplane in level cruise, or on the ground with the engine idling. */
export type SR20Command = { type: "caps"; playing: boolean } | { type: "scenario"; name: "cruise" | "ground" };

export function createSR20Simulation() {
  return createSimulation<Sim, Elec, ReturnType<typeof initialLive>, undefined, SR20Command>({
    id: "sr20",
    initialState: () => structuredClone(initialSim),
    initialLive,
    initialMemory: () => undefined,
    solve,
    memoryFrom: () => undefined,
    step: stepModel,
    command: ({ store, live }, command) => {
      if (command.type === "scenario") {
        const cruise = command.name === "cruise",
          start = initialLive();
        store.getState().update((d) => {
          const f = structuredClone(initialSim);
          Object.assign(d, { eng: f.eng, flaps: f.flaps, ctrl: f.ctrl, ann: f.ann, capsOn: false });
          d.stall.aoa = null;
          d.pitot.oat = f.pitot.oat;
          if (!cruise) d.eng = { ...f.eng, lever: 0, mix: 1 };
        });
        Object.assign(live, start, cruise ? {} : { rpm: 700, fs: rampFlight(initialSim.pitot.oat) });
        return;
      }
      live.capsT = command.playing ? 0 : -1;
      live.capsPlaying = command.playing;
      store.getState().update((d) => {
        d.capsOn = command.playing;
      });
    },
  });
}
