/**
 * Upholstered cabin seats. Every shape is centred on its cushion or back so that an airplane can place it at the loading
 * arm in its handbook. Proportions are visual fits to cabin photographs.
 */
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const seatPad = (depth: number, height: number, width: number, r: number) =>
  new RoundedBoxGeometry(depth, height, width, r > 0.03 ? 4 : 2, r);

export interface SeatSize {
  /** Cushion length and width. */
  length: number;
  width: number;
  /** Seat back height and width. */
  backHeight: number;
  backWidth: number;
  backDepth?: number;
  /** Head cushion height. Omit it for a low back. */
  head?: number;
  /** Occupants side by side, each with their own inserts. */
  places?: number;
}

const places = ({ places = 1 }: SeatSize, width: number) =>
  Array.from({ length: places }, (_, i) => ({ z: (width * (i + 0.5)) / places - width / 2, w: width / places }));

/** The cushion with a raised bolster on each side. */
export const seatCushion = (s: SeatSize) =>
  mergeGeometries([
    seatPad(s.length, 0.1, s.width, 0.039),
    ...[-1, 1].map((d) =>
      seatPad(s.length - 0.064, 0.078, 0.075, 0.035).translate(0.021, 0.035, d * (s.width / 2 - 0.0375)),
    ),
  ])!;

/** The back with bolsters turned toward the occupant. */
export const seatBackrest = (s: SeatSize) =>
  mergeGeometries([
    seatPad(s.backDepth ?? 0.095, s.backHeight, s.backWidth, Math.min(0.047, (s.backDepth ?? 0.095) / 2 - 0.0005)),
    ...[-1, 1].map((d) =>
      seatPad(0.103, s.backHeight - 0.1, 0.073, 0.035)
        .rotateZ(-0.087)
        .translate(0.026, 0, d * (s.backWidth / 2 - 0.0365)),
    ),
  ])!;

/** Two cushion pads for each place. */
export const cushionInserts = (s: SeatSize) =>
  mergeGeometries(
    places(s, s.width).flatMap(({ z, w }) => {
      const width = w - (s.places ? 0.1 : 0.145);
      return [
        seatPad(s.length * 0.456, 0.045, width, 0.021).translate(-s.length * 0.1125, 0.048, z),
        seatPad(s.length * 0.315, 0.045, width, 0.021).translate(s.length * 0.281, 0.048, z),
      ];
    }),
  )!;

/** Three back pads and a head cushion for each place. */
export const backInserts = (s: SeatSize) => {
  const step = s.backHeight * 0.2655;
  return mergeGeometries(
    places(s, s.backWidth).flatMap(({ z, w }) => {
      const width = w - (s.places ? 0.1 : 0.138);
      return [
        ...[-1, 0, 1].map((i) => seatPad(0.035, step - 0.005, width, 0.017).translate(0.047, 0.005 + i * step, z)),
        ...(s.head
          ? [
              seatPad(0.12, s.head, Math.min(width + 0.018, 0.26), 0.055).translate(
                0,
                s.backHeight / 2 + s.head / 2 - 0.024,
                z,
              ),
            ]
          : []),
      ];
    }),
  )!;
};
