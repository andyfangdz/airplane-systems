import { displayList } from "@/simulation/wasm";
import { FONT, frame, line, rect } from "./draw";
import { displayJSON } from "./inputs";
import type { MfdData, PfdData } from "./types";

const colors = new Map<number, string>([[255, "#000"]]);
function css(rgba: number) {
  let value = colors.get(rgba);
  if (!value) {
    value =
      "#" +
      ((rgba & 255) === 255
        ? (rgba >>> 8).toString(16).padStart(6, "0")
        : rgba.toString(16).padStart(8, "0")
      ).toUpperCase();
    colors.set(rgba, value);
  }
  return value;
}

// The vector protocol is defined by Canvas in simulation/src/gdu.rs. This
// player never interprets aircraft data or makes instrument layout decisions.
function play(ctx: CanvasRenderingContext2D, words: Uint32Array) {
  const values = new Float32Array(words.buffer, words.byteOffset, words.length);
  const decoder = new TextDecoder();
  let i = 0;
  const f = () => values[i++];
  const u = () => words[i++];
  const brush = () => {
    const fill = u(),
      stroke = u(),
      width = f();
    if (fill) {
      ctx.fillStyle = css(fill);
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = css(stroke);
      ctx.lineWidth = width;
      ctx.stroke();
    }
  };
  while (i < words.length) {
    const op = u();
    switch (op) {
      case 1:
        ctx.save();
        break;
      case 2:
        ctx.restore();
        break;
      case 3:
        ctx.beginPath();
        ctx.rect(f(), f(), f(), f());
        ctx.clip();
        break;
      case 4:
        ctx.translate(f(), f());
        break;
      case 5:
        ctx.rotate(f());
        break;
      case 6:
        ctx.scale(f(), f());
        break;
      case 7: {
        const n = u();
        ctx.setLineDash(Array.from(values.subarray(i, i + n)));
        i += n;
        break;
      }
      case 8: {
        const x = f(),
          y = f(),
          w = f(),
          h = f(),
          fill = u(),
          stroke = u();
        rect(ctx, x, y, w, h, fill ? css(fill) : null, stroke ? css(stroke) : null, f());
        break;
      }
      case 9: {
        const x = f(),
          y = f(),
          x2 = f(),
          y2 = f(),
          width = f(),
          color = u();
        line(ctx, x, y, x2, y2, css(color), width);
        break;
      }
      case 10: {
        const n = u();
        ctx.beginPath();
        ctx.moveTo(f(), f());
        for (let j = 2; j < n; j += 2) ctx.lineTo(f(), f());
        ctx.closePath();
        brush();
        break;
      }
      case 11:
        ctx.beginPath();
        ctx.arc(f(), f(), f(), f(), f(), Boolean(u()));
        brush();
        break;
      case 12: {
        const x = f(),
          y = f(),
          px = f(),
          color = u(),
          align = u(),
          weight = u(),
          n = u();
        const s = decoder.decode(new Uint8Array(words.buffer, words.byteOffset + i * 4, n));
        i += Math.ceil(n / 4);
        ctx.font = `${weight} ${px}px ${FONT}`;
        ctx.fillStyle = css(color);
        ctx.textAlign = align === 1 ? "center" : align === 2 ? "right" : "left";
        ctx.textBaseline = "middle";
        ctx.fillText(s, x, y);
        break;
      }
      case 13:
      case 14: {
        const x = f(),
          y = f(),
          r = op === 14 ? f() : 0;
        const gradient =
          op === 13 ? ctx.createLinearGradient(x, y, f(), f()) : ctx.createRadialGradient(x, y, 0, x, y, r);
        if (op === 13) {
          ctx.beginPath();
          ctx.rect(f(), f(), f(), f());
        } else {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, 2 * Math.PI);
        }
        const n = u();
        for (let j = 0; j < n; j++) gradient.addColorStop(f(), css(u()));
        ctx.fillStyle = gradient;
        ctx.fill();
        break;
      }
      case 15: {
        ctx.save();
        ctx.lineWidth = f();
        ctx.strokeStyle = css(u());
        ctx.lineCap = "round";
        ctx.beginPath();
        const count = u();
        for (let j = 0; j < count; j++) {
          ctx.moveTo(f(), f());
          ctx.lineTo(f(), f());
        }
        ctx.stroke();
        ctx.restore();
        break;
      }
      default:
        throw Error("Unknown GDU command " + op);
    }
  }
}
export function drawPFD(ctx: CanvasRenderingContext2D, w: number, h: number, d: PfdData) {
  frame(ctx, w, h, () => play(ctx, displayList(displayJSON(d), false)));
}
export function drawMFD(ctx: CanvasRenderingContext2D, w: number, h: number, d: MfdData) {
  frame(ctx, w, h, () => play(ctx, displayList(displayJSON(d), true)));
}
