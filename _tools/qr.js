// 自写 QR 编码器：byte 模式，纠错等级 M，版本 1–4 自动选。
// 只做「扫码打开一个链接」这一件事，所以不引入库、不支持汉字/ECI。
'use strict';

const EC_M = { 1: 10, 2: 16, 3: 26, 4: 36 };        // 每块纠错码字数
const DATA_M = { 1: 16, 2: 28, 3: 44, 4: 64 };      // 每版数据码字总数
const BLOCKS_M = { 1: 1, 2: 1, 3: 1, 4: 2 };        // v4-M 分两块

// GF(256) 0x11d
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(function initGF() {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const res = new Array(ecLen).fill(0);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ res[0];
    res.shift();
    res.push(0);
    if (factor) {
      for (let j = 0; j < ecLen; j += 1) res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

function pickVersion(byteLen) {
  // 数据码字里要扣掉 mode(4bit) + 长度(8bit) 和若干零头，留 2 字节余量更稳
  // 只做到 v3：v4 起需要按 QR 规范做「分块交织」，而本功能只装 /bind/<token> 这种短链接
  for (const v of [1, 2, 3]) {
    const total = DATA_M[v];
    const capacityBytes = total - 2;
    if (byteLen <= capacityBytes) return v;
  }
  return null;
}

function buildCodewords(text, version) {
  const bytes = Buffer.from(text, 'utf8');
  const total = DATA_M[version];
  const bits = [];
  const push = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };
  push(0b0100, 4);            // byte 模式
  push(bytes.length, 8);      // v1–9 的长度位是 8
  bytes.forEach((b) => push(b, 8));

  const capBits = total * 8;
  const term = Math.min(4, capBits - bits.length);
  for (let i = 0; i < term; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j += 1) v = (v << 1) | bits[i + j];
    data.push(v);
  }
  const padBytes = [0xec, 0x11];
  let k = 0;
  while (data.length < total) {
    data.push(padBytes[k % 2]);
    k += 1;
  }

  const blocks = BLOCKS_M[version];
  const ecLen = EC_M[version];
  const per = total / blocks;
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < blocks; b += 1) {
    const chunk = data.slice(b * per, (b + 1) * per);
    dataBlocks.push(chunk);
    ecBlocks.push(rsEncode(chunk, ecLen));
  }
  const out = [];
  dataBlocks.forEach((blk) => out.push(...blk));
  ecBlocks.forEach((blk) => out.push(...blk));
  return out;
}

function placeFinders(mat, size) {
  const put = (r, c, v) => { mat[r][c] = v; };
  const draw = (r0, c0) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const inRing = (r >= 0 && r <= 6 && (c === 0 || c === 6))
          || (c >= 0 && c <= 6 && (r === 0 || r === 6));
        const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        put(rr, cc, inRing || inCore ? 1 : 0);
      }
    }
  };
  draw(0, 0);
  draw(0, size - 7);
  draw(size - 7, 0);
}

function placeTiming(mat, size) {
  for (let i = 8; i < size - 8; i += 1) {
    const v = i % 2 === 0 ? 1 : 0;
    mat[6][i] = v;
    mat[i][6] = v;
  }
}

function placeAlignment(mat, size, version) {
  if (version < 2) return;
  const pos = version === 2 ? [6, 18] : [6, 22];
  const centers = [];
  pos.forEach((r) => pos.forEach((c) => centers.push([r, c])));
  centers.forEach(([cr, cc]) => {
    if ((cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 9) || (cr >= size - 9 && cc <= 8)) return;
    for (let r = -2; r <= 2; r += 1) {
      for (let c = -2; c <= 2; c += 1) {
        const on = Math.max(Math.abs(r), Math.abs(c)) !== 1;
        mat[cr + r][cc + c] = on ? 1 : 0;
      }
    }
  });
}

function reservedMask(size, version) {
  const res = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (r0, c0, h, w) => {
    for (let r = r0; r < r0 + h; r += 1) {
      for (let c = c0; c < c0 + w; c += 1) {
        if (r >= 0 && c >= 0 && r < size && c < size) res[r][c] = true;
      }
    }
  };
  mark(0, 0, 9, 9);
  mark(0, size - 8, 9, 8);
  mark(size - 8, 0, 8, 9);
  mark(6, 0, 1, size);
  mark(0, 6, size, 1);
  if (version >= 2) {
    const p = version === 2 ? 18 : 22;
    [[p, p]].forEach(([cr, cc]) => mark(cr - 2, cc - 2, 5, 5));
  }
  return res;
}

function placeData(mat, size, codewords, reserved) {
  const bits = [];
  codewords.forEach((b) => {
    for (let i = 7; i >= 0; i -= 1) bits.push((b >> i) & 1);
  });
  let idx = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1; // 竖向时序列跳过
    for (let n = 0; n < size; n += 1) {
      const row = up ? size - 1 - n : n;
      for (let k = 0; k < 2; k += 1) {
        const c = col - k;
        if (reserved[row][c]) continue;
        const bit = idx < bits.length ? bits[idx] : 0;
        idx += 1;
        mat[row][c] = bit;
      }
    }
    up = !up;
  }
}

function applyMask(mat, size, reserved) {
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (reserved[r][c]) continue;
      if ((r + c) % 2 === 0) mat[r][c] ^= 1; // mask 0
    }
  }
}

const FORMAT_M_MASK0 = (() => {
  // 纠错等级 M = 00，mask 0 → BCH(15,5) 校验
  const data = (0b00 << 3) | 0;
  let v = data << 10;
  for (let i = 4; i >= 0; i -= 1) {
    if ((v >> (i + 10)) & 1) v ^= 0b10100110111 << i;
  }
  return ((data << 10) | v) ^ 0b101010000010010;
})();

function placeFormat(mat, size) {
  // 格式信息按 LSB 起放：第 i 位放到第 i 个位置，不能倒着放（倒着放解码器读不出来）
  const bits = [];
  for (let i = 0; i < 15; i += 1) bits.push((FORMAT_M_MASK0 >> i) & 1);
  // 左上角
  // 第 i 位的位置：先竖向绕左上角往上，再横向往左（顺序反了读出来就是乱码）
  const coordsA = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]];
  coordsA.forEach(([r, c], i) => { mat[r][c] = bits[i]; });
  // 右上 / 左下
  for (let i = 0; i < 8; i += 1) mat[8][size - 1 - i] = bits[i];
  for (let i = 8; i < 15; i += 1) mat[size - 15 + i][8] = bits[i];
  mat[size - 8][8] = 1; // dark module
}

function qrMatrix(text) {
  const version = pickVersion(Buffer.byteLength(text, 'utf8'));
  if (!version) throw new Error('链接太长，这一步的二维码装不下（本二维码只支持到 v3）');
  const size = 17 + version * 4;
  const mat = Array.from({ length: size }, () => new Array(size).fill(0));
  const reserved = reservedMask(size, version);

  placeFinders(mat, size);
  placeTiming(mat, size);
  placeAlignment(mat, size, version);
  placeFormat(mat, size);

  const codewords = buildCodewords(text, version);
  placeData(mat, size, codewords, reserved);
  applyMask(mat, size, reserved);
  return { version, size, matrix: mat };
}

module.exports = { qrMatrix };
