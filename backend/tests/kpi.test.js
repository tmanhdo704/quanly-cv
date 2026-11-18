import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyTask,
  computeKpi,
  currentPeriodValue,
  periodRange,
  previousPeriodValue,
  scoreFromLateDays,
  scoreFromReturns,
} from '../src/services/kpi.js';

describe('Kỳ báo cáo theo giờ Việt Nam', () => {
  it('tháng bắt đầu lúc 0h giờ VN (17h UTC ngày hôm trước)', () => {
    const p = periodRange('month', '2026-11');
    assert.equal(p.start.toISOString(), '2026-10-31T17:00:00.000Z');
    assert.equal(p.end.toISOString(), '2026-11-30T17:00:00.000Z');
  });
  it('quý và năm', () => {
    assert.equal(periodRange('quarter', '2026-Q4').start.toISOString(), '2026-09-30T17:00:00.000Z');
    assert.equal(periodRange('quarter', '2026-Q4').end.toISOString(), '2026-12-31T17:00:00.000Z');
    assert.equal(periodRange('year', '2026').end.toISOString(), '2026-12-31T17:00:00.000Z');
  });
  it('từ chối giá trị sai', () => {
    assert.throws(() => periodRange('month', '2026-13'));
    assert.throws(() => periodRange('quarter', '2026-Q5'));
    assert.throws(() => periodRange('week', '2026'));
  });
  it('kỳ hiện tại và kỳ trước, kể cả lúc giao thừa theo giờ VN', () => {
    const newYearVN = new Date('2026-12-31T17:30:00Z'); // 0h30 ngày 1/1/2027 giờ VN
    assert.equal(currentPeriodValue('month', newYearVN), '2027-01');
    assert.equal(previousPeriodValue('month', newYearVN), '2026-12');
    assert.equal(previousPeriodValue('quarter', newYearVN), '2026-Q4');
    assert.equal(previousPeriodValue('year', newYearVN), '2026');
    assert.equal(previousPeriodValue('quarter', new Date('2026-05-10T00:00:00Z')), '2026-Q1');
  });
});

describe('Phân loại từng công việc', () => {
  const now = new Date('2026-11-20T00:00:00Z');
  const deadline = new Date('2026-11-15T16:59:59Z');
  it('đúng hạn / trễ hạn theo thời điểm nộp bản đạt', () => {
    assert.equal(classifyTask({ status: 'hoan_thanh', deadline, completedAt: new Date('2026-11-15T10:00:00Z') }, now), 'dung_han');
    assert.equal(classifyTask({ status: 'hoan_thanh', deadline, completedAt: new Date('2026-11-16T10:00:00Z') }, now), 'tre_han');
  });
  it('quá hạn / chưa đến hạn', () => {
    assert.equal(classifyTask({ status: 'dang_lam', deadline }, now), 'qua_han');
    assert.equal(classifyTask({ status: 'nop', deadline: new Date('2026-11-25T00:00:00Z') }, now), 'chua_den_han');
  });
});

describe('Tính KPI', () => {
  const now = new Date('2026-11-30T00:00:00Z');
  const a = { _id: 'u1', name: 'An', role: 'chuyen_vien' };
  const b = { _id: 'u2', name: 'Bình', role: 'chuyen_vien' };
  const d = (s) => new Date(s);
  const tasks = [
    // An: 1 việc N3 đúng hạn (hệ số 1,2), 1 việc N1 trễ hạn (0,8) → 1,2/2,0 = 0,6
    { _id: 't1', title: 'Khó', assignee: a, level: 'N3', status: 'hoan_thanh', assignedAt: d('2026-11-01'), deadline: d('2026-11-10'), originalDeadline: d('2026-11-08'), completedAt: d('2026-11-05') },
    { _id: 't2', title: 'Dễ', assignee: a, level: 'N1', status: 'hoan_thanh', assignedAt: d('2026-11-01'), deadline: d('2026-11-03'), completedAt: d('2026-11-04') },
    // Bình: 1 việc N2 quá hạn, 1 việc N3 chưa đến hạn (không tính vào tỷ lệ)
    { _id: 't3', title: 'TB', assignee: b, level: 'N2', status: 'dang_lam', assignedAt: d('2026-11-01'), deadline: d('2026-11-20') },
    { _id: 't4', title: 'Sắp tới', assignee: b, level: 'N3', status: 'giao', assignedAt: d('2026-11-25'), deadline: d('2026-12-05') },
  ];
  const returns = new Map([['t1', 2]]);
  const c = { _id: 'u3', name: 'Cường', role: 'chuyen_vien' };
  const { rows, details } = computeKpi({ tasks, returns, users: [a, b, c], now });
  const row = (id) => rows.find((r) => r.userId === id);

  it('tỷ lệ đúng hạn có hệ số theo mức N1–N5', () => {
    assert.equal(row('u1').onTimeRate, 0.6);
    assert.equal(row('u1').onTime, 1);
    assert.equal(row('u1').late, 1);
    assert.equal(row('u2').onTimeRate, 0);
    assert.equal(row('u2').overdue, 1);
    assert.equal(row('u2').pending, 1);
  });
  it('người không có việc vẫn có dòng, tỷ lệ để trống', () => {
    assert.equal(row('u3').total, 0);
    assert.equal(row('u3').onTimeRate, null);
  });
  it('số lần trả lại, thời gian xử lý, khối lượng', () => {
    assert.equal(row('u1').returns, 2);
    assert.equal(row('u1').avgProcessingDays, 3.5); // (4 + 3) / 2
    assert.equal(row('u1').totalWeight, 2);
    assert.equal(row('u2').totalWeight, 2.2);
    assert.deepEqual(row('u1').byLevel, { N1: 1, N2: 0, N3: 1, N4: 0, N5: 0 });
    assert.equal(row('u1').points, 2); // cả 2 việc đã hoàn thành
    assert.equal(row('u2').points, 0);
    assert.equal(row('u2').avgProcessingDays, null);
  });
  it('truy vết được về từng công việc, đánh dấu việc đã gia hạn', () => {
    assert.deepEqual(details.u1.map((x) => x.taskId), ['t2', 't1']);
    assert.equal(details.u1.find((x) => x.taskId === 't1').extended, true);
    assert.equal(details.u1.find((x) => x.taskId === 't2').outcome, 'tre_han');
  });
  it('hệ số tuỳ chỉnh; dữ liệu cũ (Dễ/TB/Khó) được quy sang N1–N3', () => {
    const r = computeKpi({ tasks, users: [a], weights: { N1: 1, N2: 1, N3: 1 }, now }).rows[0];
    assert.equal(r.onTimeRate, 0.5);
    const old = computeKpi({ tasks: [{ ...tasks[0], level: undefined, difficulty: 'kho' }], users: [a], now }).details.u1[0];
    assert.equal(old.level, 'N3');
  });
});

describe('Chấm A, B, C, D chung một bảng', () => {
  const now = new Date('2026-12-31T00:00:00Z');
  const u = { _id: 'u1', name: 'An', role: 'chuyen_vien' };
  const dl = new Date('2026-12-10T16:59:59.999Z'); // hết ngày 10/12 giờ VN
  const late = (days) => new Date(dl.getTime() + days * 86400000 - 3600000);
  const tasks = [
    // 2 hồ sơ N3, đúng hạn, đạt ngay, D 100.
    { _id: 't1', title: 'Kế hoạch', assignee: u, level: 'N3', quantity: 2, quantityDone: 2, status: 'hoan_thanh', deadline: dl, completedAt: dl, scores: { d: 100 } },
    // 1 báo cáo N2, chậm 3 ngày (C 85), bị trả lại 1 lần (B 95), D 95.
    { _id: 't2', title: 'Báo cáo', assignee: u, level: 'N2', status: 'hoan_thanh', deadline: dl, completedAt: late(3), returnCount: 1, scores: { d: 95 } },
    // Quá hạn 12 ngày chưa xong → chỉ có C = 50, không có khối lượng hoàn thành.
    { _id: 't3', title: 'Hướng dẫn', assignee: u, level: 'N3', status: 'dang_lam', deadline: new Date('2026-12-18T16:59:59.999Z') },
    // Phối hợp 50%.
    { _id: 't4', title: 'Phối hợp', assignee: u, level: 'N2', share: 50, role: 'phoi_hop', status: 'hoan_thanh', deadline: dl, completedAt: dl },
    // Chưa đến hạn, chưa xong: chưa tính.
    { _id: 't5', title: 'Sắp tới', assignee: u, level: 'N2', status: 'nhan', deadline: new Date('2027-01-05T00:00:00Z') },
  ];
  const run = () => computeKpi({ tasks, users: [u], now });

  it('thang B, C tự tính', () => {
    assert.deepEqual([0, 1, 2, 3, 5].map(scoreFromReturns), [100, 95, 85, 70, 70]);
    assert.deepEqual([0, 1, 2, 3, 5, 6, 10, 11].map(scoreFromLateDays), [100, 95, 95, 85, 85, 70, 70, 50]);
  });

  it('khối lượng = số lượng × hệ số × tỷ trọng; từng việc có B, C, D', () => {
    const { details } = run();
    const t = Object.fromEntries(details.u1.map((x) => [x.taskId, x]));
    assert.equal(t.t1.klGiao, 2.4);
    assert.equal(t.t1.klHT, 2.4);
    assert.deepEqual([t.t2.b, t.t2.c, t.t2.d, t.t2.lateDays], [95, 85, 95, 3]);
    assert.deepEqual([t.t3.klHT, t.t3.b, t.t3.c, t.t3.d], [0, null, 50, null]);
    assert.equal(t.t4.klGiao, 0.5);
    assert.equal(t.t5.counted, false);
  });

  it('KPI = trung bình A, B, C, D; điểm = KPI × 70 ÷ 100', () => {
    const r = run().rows[0];
    assert.deepEqual([r.counted, r.klGiao, r.klHT], [4, 5.1, 3.9]);
    assert.equal(r.A, 76.5); // 3,9 ÷ 5,1
    assert.equal(r.B, 98.7); // (100×2,4 + 95×1 + 100×0,5) ÷ 3,9
    assert.equal(r.C, 85.3); // (100×2,4 + 85×1 + 50×1,2 + 100×0,5) ÷ 5,1
    assert.equal(r.D, 98.7);
    assert.equal(r.kpi, 89.8);
    assert.equal(r.officialPoints, 62.86);
    assert.equal(r.axes, undefined);
  });

  it('không có việc nào được tính thì 0 điểm', () => {
    const r = computeKpi({ tasks: [tasks[4]], users: [u], now }).rows[0];
    assert.deepEqual([r.kpi, r.officialPoints], [null, 0]);
  });
});
