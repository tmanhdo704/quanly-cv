import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyTask, computeKpi, currentPeriodValue, periodRange, previousPeriodValue } from '../src/services/kpi.js';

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
    // An: 1 việc khó đúng hạn (3), 1 việc dễ trễ hạn (1) → 3/4 = 0.75
    { _id: 't1', title: 'Khó', assignee: a, difficulty: 'kho', status: 'hoan_thanh', assignedAt: d('2026-11-01'), deadline: d('2026-11-10'), originalDeadline: d('2026-11-08'), completedAt: d('2026-11-05') },
    { _id: 't2', title: 'Dễ', assignee: a, difficulty: 'de', status: 'hoan_thanh', assignedAt: d('2026-11-01'), deadline: d('2026-11-03'), completedAt: d('2026-11-04') },
    // Bình: 1 việc trung bình quá hạn, 1 việc chưa đến hạn (không tính vào tỷ lệ)
    { _id: 't3', title: 'TB', assignee: b, difficulty: 'trung_binh', status: 'dang_lam', assignedAt: d('2026-11-01'), deadline: d('2026-11-20') },
    { _id: 't4', title: 'Sắp tới', assignee: b, difficulty: 'kho', status: 'giao', assignedAt: d('2026-11-25'), deadline: d('2026-12-05') },
  ];
  const returns = new Map([['t1', 2]]);
  const c = { _id: 'u3', name: 'Cường', role: 'chuyen_vien' };
  const { rows, details } = computeKpi({ tasks, returns, users: [a, b, c], now });
  const row = (id) => rows.find((r) => r.userId === id);

  it('tỷ lệ đúng hạn có trọng số', () => {
    assert.equal(row('u1').onTimeRate, 0.75);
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
    assert.equal(row('u1').totalWeight, 4);
    assert.equal(row('u2').totalWeight, 5);
    assert.equal(row('u2').avgProcessingDays, null);
  });
  it('truy vết được về từng công việc, đánh dấu việc đã gia hạn', () => {
    assert.deepEqual(details.u1.map((x) => x.taskId), ['t2', 't1']);
    assert.equal(details.u1.find((x) => x.taskId === 't1').extended, true);
    assert.equal(details.u1.find((x) => x.taskId === 't2').outcome, 'tre_han');
  });
  it('trọng số tuỳ chỉnh', () => {
    const r = computeKpi({ tasks, users: [a], weights: { de: 1, trung_binh: 1, kho: 1 }, now }).rows[0];
    assert.equal(r.onTimeRate, 0.5);
  });
});
