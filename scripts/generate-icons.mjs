import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((size * 4 + 1) * size);
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(radius - x, 0, x - (size - 1 - radius));
      const dy = Math.max(radius - y, 0, y - (size - 1 - radius));
      const inside = dx * dx + dy * dy <= radius * radius;
      if (!inside) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Crisp indigo-blue gradient background with geometric white "B" mark for BrightAnts AI
      const nx = x / size;
      const ny = y / size;
      const inSpine = nx >= 0.27 && nx <= 0.39 && ny >= 0.22 && ny <= 0.78;
      const inTopBar = nx >= 0.27 && nx <= 0.58 && ny >= 0.22 && ny <= 0.32;
      const inMidBar = nx >= 0.27 && nx <= 0.60 && ny >= 0.45 && ny <= 0.55;
      const inBotBar = nx >= 0.27 && nx <= 0.60 && ny >= 0.68 && ny <= 0.78;
      const topBowlDx = (nx - 0.56) / 0.16;
      const topBowlDy = (ny - 0.385) / 0.165;
      const topBowlR2 = topBowlDx * topBowlDx + topBowlDy * topBowlDy;
      const inTopBowl = nx >= 0.54 && topBowlR2 <= 1.0 && topBowlR2 >= 0.22;
      const botBowlDx = (nx - 0.58) / 0.18;
      const botBowlDy = (ny - 0.615) / 0.165;
      const botBowlR2 = botBowlDx * botBowlDx + botBowlDy * botBowlDy;
      const inBotBowl = nx >= 0.56 && botBowlR2 <= 1.0 && botBowlR2 >= 0.22;

      if (inSpine || inTopBar || inMidBar || inBotBar || inTopBowl || inBotBowl) {
        raw[idx] = 255;
        raw[idx + 1] = 255;
        raw[idx + 2] = 255;
        raw[idx + 3] = 255;
      } else {
        raw[idx] = Math.round(29 + nx * 18);
        raw[idx + 1] = Math.round(78 + ny * 26);
        raw[idx + 2] = Math.round(216 + ny * 22);
        raw[idx + 3] = 255;
      }
    }
  }

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve("apps/extension/public/icon");
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), createIconPng(size));
}
console.log("Generated BrightAnts AI extension icons (16, 32, 48, 128) in", outDir);
