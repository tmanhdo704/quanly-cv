import fs from 'node:fs';
import { KPI_EXCLUDED_STATUSES, NOT_VIEW_ONLY, ratingOf, STATUS } from '../constants.js';
import { Task } from '../models/Task.js';
import { periodRange } from './kpi.js';
import { unitFilter } from './units.js';

/**
 * Tiêu chí tự đánh giá, chấm điểm của tập thể (phòng chuyên môn) theo QĐ 73/2026/QĐ-UBND của UBND TP Đồng Nai,
 * lấy từ "Phiếu tự nhận xét, đánh giá" trong hồ sơ đề xuất mức xếp loại. Mã: A.x (tiêu chí chung, 30 điểm), B.x (kết quả, 70 điểm).
 * Sinh từ file Excel gốc; tổng điểm các tiêu chí lá là 100.
 */
const FILE = new URL('../data/org-criteria.json', import.meta.url);
export const ORG_CRITERIA = JSON.parse(fs.readFileSync(FILE, 'utf8'));
export const ORG_LEAF = new Map(ORG_CRITERIA.filter((c) => c.leaf).map((c) => [c.code, c]));

const round2 = (n) => Math.round(n * 100) / 100;

/** Cộng điểm tự đánh giá từ tiêu chí lá lên các cấp trên. */
export function orgTotals(items = {}) {
  const totals = {};
  for (const c of [...ORG_CRITERIA].sort((a, b) => b.code.split('.').length - a.code.split('.').length)) {
    if (c.leaf) {
      const v = items[c.code]?.score;
      totals[c.code] = v == null ? 0 : Math.min(c.max, Math.max(0, Number(v)));
    } else {
      const kids = ORG_CRITERIA.filter((k) => k.code.startsWith(`${c.code}.`) && k.code.split('.').length === c.code.split('.').length + 1);
      totals[c.code] = round2(kids.reduce((s, k) => s + (totals[k.code] ?? 0), 0));
    }
  }
  totals.total = round2((totals.A ?? 0) + (totals.B ?? 0));
  return totals;
}

/**
 * Tổng hợp + gợi ý từ dữ liệu công việc của phòng trong năm (để tham khảo khi chấm tiêu chí B.2.1.1, B.2.2.1):
 * tỷ lệ việc theo kế hoạch / việc phát sinh hoàn thành đúng hạn trên số việc đã đến hạn.
 */
export async function orgSummary(year, doc, unitId) {
  const totals = orgTotals(doc.items);
  const { start, end } = periodRange('year', String(year));
  const tasks = await Task.find({
    ...NOT_VIEW_ONLY,
    ...(unitId ? unitFilter(unitId) : {}),
    deadline: { $gte: start, $lt: new Date(Math.min(end.getTime(), Date.now())) },
    status: { $nin: KPI_EXCLUDED_STATUSES },
    role: { $ne: 'phoi_hop' },
  })
    .select('status completedAt deadline unplanned objectiveDelay')
    .lean();
  const stat = (list) => {
    const done = list.filter((t) => t.status === STATUS.HOAN_THANH && t.completedAt && (new Date(t.completedAt) <= new Date(t.deadline) || t.objectiveDelay));
    return { total: list.length, onTime: done.length, rate: list.length ? round2((done.length / list.length) * 100) : null };
  };
  const hints = {
    'B.2.1.1': { label: 'Việc theo kế hoạch đã đến hạn trong năm (theo phần mềm)', ...stat(tasks.filter((t) => !t.unplanned)) },
    'B.2.2.1': { label: 'Việc phát sinh, đột xuất đã đến hạn trong năm (theo phần mềm)', ...stat(tasks.filter((t) => t.unplanned)) },
  };
  return { totals, rating: ratingOf(totals.total), hints };
}
