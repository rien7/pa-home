// A QR code as rows of dark modules: bytes (UTF-8), error correction M, up to
// version 20 (666 bytes), the mask with the lowest penalty. ISO/IEC 18004.

/** By version, for level M: error correction codewords of each block, and how many blocks. */
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];

const modulesFor = (v: number) => {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const align = Math.floor(v / 7) + 2;
    n -= (25 * align - 10) * align - 55;
    if (v >= 7) n -= 36;
  }
  return n;
};
const dataWords = (v: number) => Math.floor(modulesFor(v) / 8) - EC[v]! * BLOCKS[v]!;

/** Multiplication in GF(2^8) over 0x11D. */
function mul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = ((z << 1) ^ ((z >>> 7) * 0x11d)) ^ (((y >>> i) & 1) * x);
  return z & 0xff;
}

function divisor(degree: number): number[] {
  const out = Array<number>(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) out[j] = mul(out[j]!, root) ^ (out[j + 1] ?? 0);
    root = mul(root, 2);
  }
  return out;
}

function remainder(data: number[], by: number[]): number[] {
  const out = by.map(() => 0);
  for (const b of data) {
    const f = b ^ out.shift()!;
    out.push(0);
    by.forEach((c, i) => (out[i]! ^= mul(c, f)));
  }
  return out;
}

function utf8(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The code's rows, true where it is dark; null: the text is too long for one. */
export function qrCode(text: string): boolean[][] | null {
  const bytes = utf8(text);
  const head = (v: number) => 4 + (v < 10 ? 8 : 16);
  let v = 1;
  while (v <= 20 && head(v) + bytes.length * 8 > dataWords(v) * 8) v++;
  if (v > 20) return null;

  // The data: a mode, a length, the bytes, then padding up to size.
  const bits: number[] = [];
  const put = (value: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(4, 4);
  put(bytes.length, head(v) - 4);
  for (const b of bytes) put(b, 8);
  const room = dataWords(v) * 8;
  put(0, Math.min(4, room - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  // Split into blocks with their error correction, and interleaved.
  const raw = Math.floor(modulesFor(v) / 8);
  const n = BLOCKS[v]!;
  const short = n - (raw % n);
  const len = Math.floor(raw / n) - EC[v]!;
  const by = divisor(EC[v]!);
  const parts: { d: number[]; e: number[] }[] = [];
  for (let i = 0, k = 0; i < n; i++) {
    const d = data.slice(k, k + len + (i < short ? 0 : 1));
    k += d.length;
    parts.push({ d, e: remainder(d, by) });
  }
  const words: number[] = [];
  for (let i = 0; i <= len; i++) for (const p of parts) if (i < p.d.length) words.push(p.d[i]!);
  for (let i = 0; i < EC[v]!; i++) for (const p of parts) words.push(p.e[i]!);

  // The fixed patterns.
  const size = v * 4 + 17;
  const dark = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    dark[y]![x] = on;
    fixed[y]![x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const)
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const [x, y, d] = [cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy))];
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
      }
  if (v > 1) {
    const count = Math.floor(v / 7) + 2;
    const step = Math.ceil((v * 4 + 4) / (count * 2 - 2)) * 2;
    const at = [6];
    for (let p = size - 7; at.length < count; p -= step) at.splice(1, 0, p);
    at.forEach((cx, i) =>
      at.forEach((cy, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === count - 1) || (i === count - 1 && j === 0)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }),
    );
  }
  const format = (mask: number) => {
    // Level M is 0 here.
    let rem = mask;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const f = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const [a, b] = [size - 11 + (i % 3), Math.floor(i / 3)];
      set(a, b, ((f >>> i) & 1) === 1);
      set(b, a, ((f >>> i) & 1) === 1);
    }
  }

  // The words, up and down in pairs of columns from the right.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++)
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
        if (fixed[y]![x] || i >= words.length * 8) continue;
        dark[y]![x] = ((words[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
  }

  const flip = (m: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y]![x] && MASKS[m]!(x, y)) dark[y]![x] = !dark[y]![x];
  };
  let best = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let m = 0; m < 8; m++) {
    flip(m);
    format(m);
    const p = penalty(dark);
    if (p < least) [best, least] = [m, p];
    flip(m);
  }
  flip(best);
  format(best);
  return dark;
}

/** How hard a pattern is to read: long runs, blocks, what looks like a corner, too much of one colour. */
function penalty(q: boolean[][]): number {
  const n = q.length;
  let out = 0;
  let on = 0;
  for (const turn of [false, true]) {
    const at = (a: number, b: number) => (turn ? q[b]![a]! : q[a]![b]!);
    for (let a = 0; a < n; a++) {
      let run = 0;
      for (let b = 0; b < n; b++) {
        run = b > 0 && at(a, b) === at(a, b - 1) ? run + 1 : 1;
        if (run === 5) out += 3;
        else if (run > 5) out++;
        // A corner's 1:1:3:1:1 with four light ones on a side; outside the code is light.
        const see = (k: number) => k >= 0 && k < n && at(a, k);
        if ([1, 0, 1, 1, 1, 0, 1].every((d, k) => b + k < n && at(a, b + k) === (d === 1))) {
          if ([1, 2, 3, 4].every((k) => !see(b - k))) out += 40;
          if ([7, 8, 9, 10].every((k) => !see(b + k))) out += 40;
        }
      }
    }
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (q[y]![x]) on++;
      if (y && x && q[y]![x] === q[y - 1]![x] && q[y]![x] === q[y]![x - 1] && q[y]![x] === q[y - 1]![x - 1]) out += 3;
    }
  return out + Math.floor((Math.abs(on * 20 - n * n * 10) + n * n - 1) / (n * n) - 1) * 10;
}
