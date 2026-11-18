import fs from 'node:fs';
import { Position } from '../models/index.js';

// Khung vị trí việc làm (chỉ để tham khảo) đọc từ src/data/positions.json — sinh bằng scripts/extract-positions.js
// từ Bộ tiêu chí đánh giá theo vị trí việc làm. Lần đầu dùng thì tự nạp vào database; sau đó đọc từ database.
const FILE = new URL('../data/positions.json', import.meta.url);

export function positionsFromFile() {
  return JSON.parse(fs.readFileSync(FILE, 'utf8')).positions;
}

let seeded = false;
/** Nạp khung vị trí vào database nếu còn thiếu (không ghi đè vị trí đã có, trừ khi force). */
export async function ensurePositions({ force = false } = {}) {
  if (seeded && !force) return;
  const items = positionsFromFile();
  const existing = new Set((await Position.find().select('code').lean()).map((p) => p.code));
  for (const p of items) {
    if (existing.has(p.code) && !force) continue;
    await Position.findOneAndUpdate({ code: p.code }, p, { upsert: true, setDefaultsOnInsert: true });
  }
  seeded = true;
}

export async function listPositions() {
  await ensurePositions();
  return Position.find().sort({ group: 1, code: 1 }).lean();
}
