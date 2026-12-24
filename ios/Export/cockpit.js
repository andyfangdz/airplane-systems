// The cockpit instruments other than the PFD and MFD, drawn by the same functions
// as on the web. Placement and size come from the exported model; keys match
// SCREENS in each aircraft's Airplane.tsx, and ios/Tests/verify.mjs compares them.
import { record } from "./canvas";
import { drawOff } from "@/lib/canvas";
import { live as sr20 } from "@/aircraft/sr20/model";
import { live as sr22t } from "@/aircraft/sr22t/model";
import { live as c172s } from "@/aircraft/c172s/model";
import { live as c182t } from "@/aircraft/c182t/model";
import { live as da40 } from "@/aircraft/da40/model";
import { live as m20c } from "@/aircraft/m20c/model";
import * as sr20Faces from "@/aircraft/sr20/displays";
import * as sr22tFaces from "@/aircraft/sr22t/displays";
import * as c172sFaces from "@/aircraft/c172s/displays";
import * as c182tFaces from "@/aircraft/c182t/displays";
import * as da40Faces from "@/aircraft/da40/displays";
import * as m20cFaces from "@/aircraft/m20c/displays";
import { EASY_SCREENS } from "@/aircraft/falcon6x/displays";

const standby =
  (draw) =>
  (c, W, H, { s, E }) =>
    E.stby ? draw(c, W, H, s) : drawOff(c, W, H);
const round = [220, 220];

// [canvas size, draw(ctx, W, H, { s, E })]
const FACES = {
  sr20: { sby: [[420, 180], standby(sr20Faces.drawStandby)] },
  sr22t: { sby: [[420, 180], standby(sr22tFaces.drawStandby)] },
  c172s: {
    asi: [round, (c, W, H, { s }) => c172sFaces.drawStbyAsi(c, W, H, s)],
    ai: [round, (c, W, H) => c172sFaces.drawStbyAtt(c, W, H)],
    alt: [round, (c, W, H, { s }) => c172sFaces.drawStbyAlt(c, W, H, s)],
  },
  c182t: {
    asi: [round, (c, W, H, { s }) => c182tFaces.drawStbyAsi(c, W, H, s)],
    ai: [round, (c, W, H) => c182tFaces.drawStbyAtt(c, W, H)],
    alt: [round, (c, W, H, { s }) => c182tFaces.drawStbyAlt(c, W, H, s)],
    kap: [[400, 100], (c, W, H) => c182tFaces.drawKapScreen(c, W, H)],
  },
  da40: {
    sasi: [[200, 200], (c, W, H, { s }) => da40Faces.drawStbyAsi(c, W, H, s)],
    satt: [[200, 200], (c, W, H, { E }) => da40Faces.drawStbyAtt(c, W, H, E)],
    salt: [[200, 200], (c, W, H, { s }) => da40Faces.drawStbyAlt(c, W, H, s)],
    cbp: [[480, 608], (c, W, H, { s }) => da40Faces.drawBreakers(c, W, H, s)],
    gma: [[96, 320], (c, W, H, { E }) => da40Faces.drawGma(c, W, H, E.audio)],
  },
  m20c: {
    panel: [[1024, 400], (c, W, H, { s, E }) => m20cFaces.drawPanel(c, W, H, s, E)],
    cbc: [[160, 120], (c, W, H, { s }) => m20cFaces.drawBreakerCover(c, W, H, s)],
  },
  falcon6x: Object.fromEntries(EASY_SCREENS.map((face) => [face.key, [face.px, face.draw]])),
};
// These functions read the web's shared record. Each study window has a record of its own.
const RECORDS = { sr20, sr22t, c172s, c182t, da40, m20c };

/** Face names and canvas sizes, in the order `drawFaces` returns them. */
export const faceList = (id) => Object.entries(FACES[id] ?? {}).map(([key, [px]]) => [key, ...px]);

/** Every face on one airplane: key → display-list words. */
export function drawFaces(id, live, state) {
  if (RECORDS[id]) Object.assign(RECORDS[id], live);
  return Object.entries(FACES[id] ?? {}).map(([key, [[W, H], draw]]) => [
    key,
    record((c, w, h) => draw(c, w, h, state), W, H),
  ]);
}
