// Draws vtime's icon and link preview into public/: favicon.svg, icon-192.png,
// icon-512.png, apple-touch-icon.png and preview.png (1200×630).
//
//   node scripts/generate-site-images.ts
//
// The icon is a clock face whose two hands are short lengths of rail track, in the
// app's teal accent. Everything is drawn from signed distance functions and written
// as PNG with a fixed zlib level, so the output is the same on every run and CI can
// check that the committed images are up to date. The lettering on the preview uses
// a small single-stroke alphabet defined below, which covers only the characters it
// needs, so the script has no dependencies.

import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const PUBLIC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "public");

const ACCENT = "#0f766e";
const FACE = "#ffffff";
const SLEEPER = "#14b8a6";
const PREVIEW_BG = "#f0fdfa";
const PREVIEW_TEXT = "#1f2937";
const TAGLINE = "Which V/Line train do I catch?";

// ---------------------------------------------------------------------------
// Shapes

type Rect = { kind: "rect"; x: number; y: number; w: number; h: number; r: number };
type Circle = { kind: "circle"; cx: number; cy: number; r: number };
/** A line segment with round ends, `r` being half its width. */
type Capsule = { kind: "capsule"; x1: number; y1: number; x2: number; y2: number; r: number };
type Primitive = Rect | Circle | Capsule;
/** Primitives filled together in one colour, so overlaps aren't blended twice. */
type Shape = { color: string; parts: Primitive[] };

const rect = (x: number, y: number, w: number, h: number, r = 0): Rect => ({
  kind: "rect",
  x,
  y,
  w,
  h,
  r,
});
const circle = (cx: number, cy: number, r: number): Circle => ({ kind: "circle", cx, cy, r });

/**
 * The icon on a 32-unit square. The minute hand points to 12 and the hour hand to 3;
 * each is a pair of rails on lighter sleepers, and they meet at a hub in the centre.
 */
function iconShapes(background: "rounded" | "square"): Shape[] {
  const rail = 1.2;
  const sleeper = 1;
  const sleepers: Primitive[] = [
    // Minute hand, from the centre up to 12.
    ...[7.6, 9.9, 12.2].map((y) => rect(13.2, y, 5.6, sleeper, 0.25)),
    // Hour hand, from the centre across to 3.
    ...[19.2, 21.5].map((x) => rect(x, 13.2, sleeper, 5.6, 0.25)),
  ];
  const rails: Primitive[] = [
    rect(14.3, 6.8, rail, 9.2),
    rect(16.5, 6.8, rail, 9.2),
    rect(16, 14.3, 7.2, rail),
    rect(16, 16.5, 7.2, rail),
    // The hub where the hands meet, and the marks at 12, 3, 6 and 9.
    circle(16, 16, 2.6),
    circle(16, 4.9, 0.9),
    circle(27.1, 16, 0.9),
    circle(16, 27.1, 0.9),
    circle(4.9, 16, 0.9),
  ];
  return [
    {
      color: ACCENT,
      parts: [background === "rounded" ? rect(0, 0, 32, 32, 7) : rect(0, 0, 32, 32)],
    },
    { color: FACE, parts: [circle(16, 16, 12.5)] },
    { color: SLEEPER, parts: sleepers },
    { color: ACCENT, parts: rails },
  ];
}

/** Scales and moves shapes: a point p becomes p × scale + (dx, dy). */
function place(shapes: Shape[], scale: number, dx: number, dy: number): Shape[] {
  const x = (v: number) => v * scale + dx;
  const y = (v: number) => v * scale + dy;
  const s = (v: number) => v * scale;
  return shapes.map(({ color, parts }) => ({
    color,
    parts: parts.map((p): Primitive => {
      if (p.kind === "rect") {
        return rect(x(p.x), y(p.y), s(p.w), s(p.h), s(p.r));
      }
      if (p.kind === "circle") {
        return circle(x(p.cx), y(p.cy), s(p.r));
      }
      return { kind: "capsule", x1: x(p.x1), y1: y(p.y1), x2: x(p.x2), y2: y(p.y2), r: s(p.r) };
    }),
  }));
}

// ---------------------------------------------------------------------------
// Lettering: a single-stroke alphabet on a grid with the baseline at 0, the x-height
// at 5 and capitals 7 high, y pointing up. Each glyph is a list of strokes and a width.

type Point = [number, number];
type Glyph = { width: number; strokes: Point[][] };

/** Points along an elliptical arc from angle a0 to a1 in degrees, anticlockwise when a1 > a0. */
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Point[] {
  const steps = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 7.5));
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180;
    points.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return points;
}

const bowl = (): Point[] => arc(2.2, 2.5, 2.2, 2.5, 0, 360);
const arch = (x: number): Point[] => [
  [x, 3.4],
  ...arc(x + 1.7, 3.4, 1.7, 1.7, 180, 0),
  [x + 3.4, 0],
];

const GLYPHS = new Map<string, Glyph>(
  Object.entries({
    " ": { width: 1.4, strokes: [] },
    "/": {
      width: 3,
      strokes: [
        [
          [0, -0.6],
          [3, 7.4],
        ],
      ],
    },
    "?": {
      width: 3.8,
      strokes: [
        [...arc(1.9, 5.2, 1.9, 1.8, 160, -90), [1.9, 2.2]],
        [
          [1.9, 0],
          [1.9, 0],
        ],
      ],
    },
    I: {
      width: 0,
      strokes: [
        [
          [0, 0],
          [0, 7],
        ],
      ],
    },
    L: {
      width: 3.8,
      strokes: [
        [
          [0, 7],
          [0, 0],
          [3.8, 0],
        ],
      ],
    },
    V: {
      width: 5.2,
      strokes: [
        [
          [0, 7],
          [2.6, 0],
          [5.2, 7],
        ],
      ],
    },
    W: {
      width: 6.6,
      strokes: [
        [
          [0, 7],
          [1.6, 0],
          [3.3, 7],
          [5, 0],
          [6.6, 7],
        ],
      ],
    },
    a: {
      width: 4.4,
      strokes: [
        bowl(),
        [
          [4.4, 5],
          [4.4, 0],
        ],
      ],
    },
    c: { width: 4, strokes: [arc(2.2, 2.5, 2.2, 2.5, 40, 320)] },
    d: {
      width: 4.4,
      strokes: [
        bowl(),
        [
          [4.4, 7],
          [4.4, 0],
        ],
      ],
    },
    e: { width: 4.4, strokes: [[[0, 2.5], [4.4, 2.5], ...arc(2.2, 2.5, 2.2, 2.5, 0, 315)]] },
    h: {
      width: 3.4,
      strokes: [
        [
          [0, 7],
          [0, 0],
        ],
        arch(0),
      ],
    },
    i: {
      width: 0,
      strokes: [
        [
          [0, 0],
          [0, 5],
        ],
        [
          [0, 6.8],
          [0, 6.8],
        ],
      ],
    },
    m: {
      width: 6.8,
      strokes: [
        [
          [0, 5],
          [0, 0],
        ],
        arch(0),
        arch(3.4),
      ],
    },
    n: {
      width: 3.4,
      strokes: [
        [
          [0, 5],
          [0, 0],
        ],
        arch(0),
      ],
    },
    o: { width: 4.4, strokes: [bowl()] },
    r: {
      width: 3,
      strokes: [
        [
          [0, 5],
          [0, 0],
        ],
        [[0, 2.8], ...arc(2, 2.8, 2, 2.2, 180, 60)],
      ],
    },
    t: {
      width: 2.8,
      strokes: [
        [[1, 6.6], [1, 1.1], ...arc(2.1, 1.1, 1.1, 1.1, 180, 270)],
        [
          [0, 5],
          [2.8, 5],
        ],
      ],
    },
    v: {
      width: 4,
      strokes: [
        [
          [0, 5],
          [2, 0],
          [4, 5],
        ],
      ],
    },
  }),
);
const GAP = 1.8;

function glyph(char: string): Glyph {
  const found = GLYPHS.get(char);
  if (found === undefined) {
    throw new Error(`The lettering has no glyph for ${JSON.stringify(char)}`);
  }
  return found;
}

function textWidth(text: string): number {
  return text.split("").reduce((sum, char) => sum + glyph(char).width + GAP, -GAP);
}

/** One shape per glyph, `size` pixels to a grid unit, starting at (x, baseline). */
function textShapes(
  text: string,
  color: string,
  x: number,
  baseline: number,
  size: number,
  weight: number,
): Shape[] {
  const shapes: Shape[] = [];
  let pen = x;
  for (const char of text.split("")) {
    const { width, strokes } = glyph(char);
    const parts: Primitive[] = [];
    for (const stroke of strokes) {
      for (let i = 0; i < Math.max(1, stroke.length - 1); i++) {
        const a = stroke[i];
        const b = stroke[Math.min(i + 1, stroke.length - 1)];
        if (a === undefined || b === undefined) {
          continue;
        }
        const [ax, ay] = a;
        const [bx, by] = b;
        parts.push({
          kind: "capsule",
          x1: pen + ax * size,
          y1: baseline - ay * size,
          x2: pen + bx * size,
          y2: baseline - by * size,
          r: (weight * size) / 2,
        });
      }
    }
    if (parts.length > 0) {
      shapes.push({ color, parts });
    }
    pen += (width + GAP) * size;
  }
  return shapes;
}

// ---------------------------------------------------------------------------
// Rasterising

/** Signed distance in pixels from (px, py) to the primitive's edge, negative inside. */
function distance(p: Primitive, px: number, py: number): number {
  if (p.kind === "rect") {
    const hw = p.w / 2;
    const hh = p.h / 2;
    const qx = Math.abs(px - (p.x + hw)) - hw + p.r;
    const qy = Math.abs(py - (p.y + hh)) - hh + p.r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - p.r;
  }
  if (p.kind === "circle") {
    return Math.hypot(px - p.cx, py - p.cy) - p.r;
  }
  const dx = p.x2 - p.x1;
  const dy = p.y2 - p.y1;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - p.x1) * dx + (py - p.y1) * dy) / length2));
  return Math.hypot(px - (p.x1 + t * dx), py - (p.y1 + t * dy)) - p.r;
}

function bounds(p: Primitive): [number, number, number, number] {
  if (p.kind === "rect") {
    return [p.x, p.y, p.x + p.w, p.y + p.h];
  }
  if (p.kind === "circle") {
    return [p.cx - p.r, p.cy - p.r, p.cx + p.r, p.cy + p.r];
  }
  return [
    Math.min(p.x1, p.x2) - p.r,
    Math.min(p.y1, p.y2) - p.r,
    Math.max(p.x1, p.x2) + p.r,
    Math.max(p.y1, p.y2) + p.r,
  ];
}

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mixes `value` into the image's channel at `i` by `alpha`, from 0 to 1. */
function blend(pixels: Float64Array, i: number, value: number, alpha: number): void {
  const old = pixels[i] ?? 0;
  pixels[i] = old + (value - old) * alpha;
}

/** Draws the shapes in order onto an opaque RGB image, anti-aliased by distance. */
function rasterise(width: number, height: number, shapes: Shape[]): Float64Array {
  const pixels = new Float64Array(width * height * 3);
  for (const { color, parts } of shapes) {
    const [r, g, b] = rgb(color);
    const boxes = parts.map((p) => bounds(p));
    const x0 = Math.max(0, Math.floor(Math.min(...boxes.map((box) => box[0])) - 1));
    const y0 = Math.max(0, Math.floor(Math.min(...boxes.map((box) => box[1])) - 1));
    const x1 = Math.min(width, Math.ceil(Math.max(...boxes.map((box) => box[2])) + 1));
    const y1 = Math.min(height, Math.ceil(Math.max(...boxes.map((box) => box[3])) + 1));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        let d = Infinity;
        for (const part of parts) {
          d = Math.min(d, distance(part, x + 0.5, y + 0.5));
        }
        const alpha = Math.min(1, Math.max(0, 0.5 - d));
        if (alpha > 0) {
          const i = (y * width + x) * 3;
          blend(pixels, i, r, alpha);
          blend(pixels, i + 1, g, alpha);
          blend(pixels, i + 2, b, alpha);
        }
      }
    }
  }
  return pixels;
}

/** An opaque 8-bit RGB PNG, compressed at a fixed level so the bytes are reproducible. */
function png(width: number, height: number, pixels: Float64Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // No filter.
    for (let i = 0; i < width * 3; i++) {
      raw[row + 1 + i] = Math.round(pixels[y * width * 3 + i] ?? 0);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // Bit depth.
  header[9] = 2; // Colour type: RGB.
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// SVG

function svg(shapes: Shape[]): string {
  const n = (v: number) => String(Math.round(v * 100) / 100);
  const element = (p: Primitive, fill: string) => {
    if (p.kind === "rect") {
      const r = p.r > 0 ? ` rx="${n(p.r)}"` : "";
      return `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}"${r}${fill}/>`;
    }
    if (p.kind === "circle") {
      return `<circle cx="${n(p.cx)}" cy="${n(p.cy)}" r="${n(p.r)}"${fill}/>`;
    }
    throw new Error("The icon has no capsules to write as SVG");
  };
  const lines = shapes.map(({ color, parts }) =>
    parts.length === 1 && parts[0] !== undefined
      ? `  ${element(parts[0], ` fill="${color}"`)}`
      : [`  <g fill="${color}">`, ...parts.map((p) => `    ${element(p, "")}`), "  </g>"].join(
          "\n",
        ),
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">`,
    ...lines,
    "</svg>",
    "",
  ].join("\n");
}

// ---------------------------------------------------------------------------

/**
 * Installed icons are opaque squares with the clock shrunk into the middle 72 %, inside
 * the circle that maskable icons keep whatever shape the platform cuts them to.
 */
function appIcon(size: number): Buffer {
  const scale = (size / 32) * 0.92;
  const offset = (size - 32 * scale) / 2;
  const [background, ...clock] = iconShapes("square");
  if (background === undefined) {
    throw new Error("The icon has no background to draw");
  }
  const shapes = [...place([background], size / 32, 0, 0), ...place(clock, scale, offset, offset)];
  return png(size, size, rasterise(size, size, shapes));
}

function preview(): Buffer {
  const width = 1200;
  const height = 630;
  const iconSize = 300;
  const iconX = 100;
  const textX = 470;
  const tagSize = Math.min(5.2, (width - 70 - textX) / textWidth(TAGLINE));
  const shapes: Shape[] = [
    { color: PREVIEW_BG, parts: [rect(0, 0, width, height)] },
    ...place(iconShapes("rounded"), iconSize / 32, iconX, (height - iconSize) / 2),
    ...textShapes("vtime", ACCENT, textX, 320, 17, 1.1),
    ...textShapes(TAGLINE, PREVIEW_TEXT, textX, 420, tagSize, 0.9),
  ];
  return png(width, height, rasterise(width, height, shapes));
}

writeFileSync(join(PUBLIC, "favicon.svg"), svg(iconShapes("rounded")));
writeFileSync(join(PUBLIC, "icon-192.png"), appIcon(192));
writeFileSync(join(PUBLIC, "icon-512.png"), appIcon(512));
writeFileSync(join(PUBLIC, "apple-touch-icon.png"), appIcon(180));
writeFileSync(join(PUBLIC, "preview.png"), preview());
