// The cockpit faces share their drawing code with the web. There is no canvas in
// JavaScriptCore, so this stand-in records each call as the private display list
// that Core Graphics already plays for the G1000 (ios/AirplaneSystems/G1000.swift).
const number = new Float32Array(1);
const bits = new Uint32Array(number.buffer);
const colors = new Map();

function color(css) {
  let value = colors.get(css);
  if (value !== undefined) return value;
  if (css[0] === "#") {
    const hex = css.slice(1);
    const long = hex.length < 5 ? hex.replace(/./g, "$&$&") : hex;
    value = parseInt(long.padEnd(8, "f"), 16);
  } else {
    const parts = css
      .match(/^rgba?\(([^)]+)\)$/)?.[1]
      .split(",")
      .map(Number);
    if (!parts || parts.some((x) => !Number.isFinite(x))) throw Error("Unknown face color " + css);
    const [r, g, b, a = 1] = parts;
    value = ((r << 24) | (g << 16) | (b << 8) | Math.round(a * 255)) >>> 0;
  }
  colors.set(css, value);
  return value;
}

function utf8(text) {
  const bytes = [];
  for (const letter of text) {
    const c = letter.codePointAt(0);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return bytes;
}

const START = {
  fillStyle: "#000",
  strokeStyle: "#000",
  lineWidth: 1,
  lineCap: "butt",
  lineJoin: "miter",
  font: "10px sans-serif",
  textAlign: "left",
  textBaseline: "alphabetic",
};
// Arial's ascent and descent. The player puts the middle of the line at the anchor.
const BASELINE = { middle: 0, alphabetic: -0.3465, top: 0.5585, bottom: -0.5585 };

class Recorder {
  words = [];
  stack = [];
  path = [];
  // A path keeps the transform of its points, so it can't outlive a change of transform.
  space = 0;
  pathSpace = 0;
  spaces = 1;
  constructor() {
    Object.assign(this, START);
  }
  op(code, ...values) {
    this.words.push(code);
    this.numbers(values);
  }
  numbers(values) {
    for (const x of values) {
      if (!Number.isFinite(x)) throw Error("Invalid face coordinate");
      number[0] = x;
      this.words.push(bits[0]);
    }
  }
  save() {
    this.stack.push([Object.fromEntries(Object.keys(START).map((key) => [key, this[key]])), this.space]);
    this.op(1);
  }
  restore() {
    const last = this.stack.pop();
    if (!last) return;
    Object.assign(this, last[0]);
    this.space = last[1];
    this.op(2);
  }
  move(code, ...values) {
    this.op(code, ...values);
    this.space = this.spaces++;
  }
  translate(x, y) {
    this.move(4, x, y);
  }
  rotate(a) {
    this.move(5, a);
  }
  scale(x, y) {
    this.move(6, x, y);
  }
  beginPath() {
    this.path = [];
    this.pathSpace = this.space;
  }
  verb(code, ...values) {
    if (this.pathSpace !== this.space) throw Error("Face path crosses a transform");
    this.path.push([code, values]);
  }
  moveTo(x, y) {
    this.verb(0, x, y);
  }
  lineTo(x, y) {
    this.verb(1, x, y);
  }
  arc(x, y, r, from, to, back = false) {
    this.verb(back ? 3 : 2, x, y, r, from, to);
  }
  rect(x, y, w, h) {
    this.verb(4, x, y, w, h);
  }
  closePath() {
    this.verb(5);
  }
  outline() {
    if (this.pathSpace !== this.space) throw Error("Face path crosses a transform");
    this.words.push(this.path.length);
    for (const [code, values] of this.path) this.op(code, ...values);
  }
  paint(fill, stroke) {
    this.words.push(16, fill, stroke, +(this.lineCap === "round"));
    this.numbers([this.lineWidth]);
    this.outline();
  }
  fill() {
    if (typeof this.fillStyle === "string") return this.paint(color(this.fillStyle), 0);
    this.words.push(1, 17);
    this.outline();
    this.gradient(this.fillStyle, -1e4, -1e4, 2e4, 2e4);
    this.words.push(2);
  }
  stroke() {
    this.paint(0, color(this.strokeStyle));
  }
  clip() {
    this.words.push(17);
    this.outline();
  }
  fillRect(x, y, w, h) {
    if (typeof this.fillStyle !== "string") return this.gradient(this.fillStyle, x, y, w, h);
    this.op(8, x, y, w, h);
    this.words.push(color(this.fillStyle), 0, 0);
  }
  strokeRect(x, y, w, h) {
    // The player strokes inside its box. Canvas centers the line on it.
    const half = this.lineWidth / 2;
    this.op(8, x - half, y - half, w + 2 * half, h + 2 * half);
    this.words.push(0, color(this.strokeStyle));
    this.numbers([this.lineWidth]);
  }
  createLinearGradient(...line) {
    const stops = [];
    return { line, stops, addColorStop: (at, css) => stops.push([at, color(css)]) };
  }
  gradient({ line, stops }, ...area) {
    this.op(13, ...line, ...area);
    this.words.push(stops.length);
    for (const [at, ink] of stops) {
      this.numbers([at]);
      this.words.push(ink);
    }
  }
  fillText(text, x, y, limit = 0) {
    const [, style, px, family] = this.font.match(/^(\S+\s+)?([\d.]+)px\s+(.+)$/) ?? [];
    if (!px) throw Error("Unknown face font " + this.font);
    const weight = style ? (style.trim() === "bold" ? 700 : +style) : 400;
    const mono = family.includes("monospace");
    if (mono || limit) {
      this.words.push(18, +mono);
      this.numbers([limit]);
    }
    const bytes = utf8(String(text));
    this.op(12, x, y + BASELINE[this.textBaseline] * px, +px);
    this.words.push(color(this.fillStyle), { left: 0, center: 1, right: 2 }[this.textAlign], weight, bytes.length);
    for (let i = 0; i < bytes.length; i += 4)
      this.words.push(
        (bytes[i] | ((bytes[i + 1] ?? 0) << 8) | ((bytes[i + 2] ?? 0) << 16) | ((bytes[i + 3] ?? 0) << 24)) >>> 0,
      );
  }
}

/** Record one face as display-list words on its own W × H grid. */
export function record(draw, W, H) {
  const ctx = new Recorder();
  draw(ctx, W, H);
  if (ctx.stack.length) throw Error("Unbalanced face drawing");
  return ctx.words;
}
