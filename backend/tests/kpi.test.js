import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyTask,
  computeKpi,
  currentPeriodValue,
  excellentQuota,
  periodRange,
  previousPeriodValue,
  qualityFactor,
  quarterKeyOf,
  timelyFactor,
} from '../src/services/kpi.js';
import { computeGeneral, selfTotal, validateDeduction } from '../src/services/criteria.js';
import { ratingOf } from '../src/constants.js';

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

describe('Chỉ tiêu phụ (thống kê): tỷ lệ đúng hạn theo hệ số', () => {
  const now = new Date('2026-11-30T00:00:00Z');
  const a = { _id: 'u1', name: 'An', role: 'chuyen_vien' };
  const b = { _id: 'u2', name: 'Bình', role: 'chuyen_vien' };
  const c = { _id: 'u3', name: 'Cường', role: 'chuyen_vien' };
  const d = (s) => new Date(s);
  const tasks = [
    // An: việc 30 điểm (hệ số 6) đúng hạn, việc 20 điểm (hệ số 4) trễ hạn → 6 / 10 = 0,6
    { _id: 't1', title: 'Khó', assignee: a, level: 'N2', points: 30, status: 'hoan_thanh', assignedAt: d('2026-11-01'), deadline: d('2026-11-10'), originalDeadline: d('2026-11-08'), completedAt: d('2026-11-05'), returnCount: 2 },
    { _id: 't2', title: 'Dễ', assignee: a, level: 'N1', points: 20, status: 'hoan_thanh', assignedAt: d('2026-11-01'), deadline: d('2026-11-03'), completedAt: d('2026-11-04') },
    { _id: 't3', title: 'TB', assignee: b, level: 'N2', status: 'dang_lam', assignedAt: d('2026-11-01'), deadline: d('2026-11-20') },
    { _id: 't4', title: 'Sắp tới', assignee: b, level: 'N3', status: 'giao', assignedAt: d('2026-11-25'), deadline: d('2026-12-05') },
  ];
  const { rows, details } = computeKpi({ tasks, users: [a, b, c], now });
  const row = (id) => rows.find((r) => r.userId === id);

  it('tỷ lệ đúng hạn, số việc theo kết quả', () => {
    assert.equal(row('u1').onTimeRate, 0.6);
    assert.deepEqual([row('u1').onTime, row('u1').late], [1, 1]);
    assert.equal(row('u2').onTimeRate, 0);
    assert.deepEqual([row('u2').overdue, row('u2').pending], [1, 1]);
  });
  it('người không có việc vẫn có dòng; số lần trả lại, thời gian xử lý', () => {
    assert.equal(row('u3').total, 0);
    assert.equal(row('u3').totalPoints, null);
    assert.equal(row('u1').returns, 2);
    assert.equal(row('u1').avgProcessingDays, 3.5);
    assert.deepEqual(row('u1').byLevel, { N1: 1, N2: 1, N3: 0, N4: 0, N5: 0 });
  });
  it('truy vết từng công việc; việc cũ không có điểm lấy điểm gợi ý của nhóm; Dễ/TB/Khó quy sang N1–N3', () => {
    assert.deepEqual(details.u1.map((x) => x.taskId), ['t2', 't1']);
    assert.equal(details.u1.find((x) => x.taskId === 't1').extended, true);
    const t3 = details.u2.find((x) => x.taskId === 't3');
    assert.deepEqual([t3.points, t3.coef], [110, 22]);
    const old = computeKpi({ tasks: [{ ...tasks[2], level: undefined, difficulty: 'kho' }], users: [b], now }).details.u2[0];
    assert.deepEqual([old.level, old.points], ['N3', 220]);
  });
});

describe('Chấm theo Hướng dẫn của UBND xã: a, b, c; lãnh đạo; hợp đồng; tổng điểm', () => {
  const now = new Date('2026-12-31T00:00:00Z');
  const dl = new Date('2026-12-10T16:59:59.999Z'); // hết ngày 10/12 giờ VN
  const after = (days) => new Date(dl.getTime() + days * 86400000 - 3600000);
  const an = { _id: 'an', name: 'An', role: 'chuyen_vien' };
  const binh = { _id: 'binh', name: 'Bình', role: 'chuyen_vien' };
  const cuong = { _id: 'cuong', name: 'Cường', role: 'chuyen_vien' };
  const hoa = { _id: 'hoa', name: 'Hoa', role: 'chuyen_vien', staffType: 'hop_dong' };
  const tp = { _id: 'tp', name: 'Trưởng', role: 'lanh_dao', position: 'Trưởng phòng' };
  const done = (extra) => ({ status: 'hoan_thanh', deadline: dl, completedAt: dl, ...extra });
  const tasks = [
    // An: báo cáo 110 điểm (hệ số 22), đúng hạn, trả lại 1 lần do sai sót lớn → CL 16,5
    { _id: 'a1', title: 'Báo cáo', assignee: an, level: 'N2', points: 110, ...done({ majorReturns: 1, returnCount: 2 }) },
    // 2 văn bản 50 điểm (hệ số 10), chậm hạn 2 ngày → tiến độ 15
    { _id: 'a2', title: 'Văn bản', assignee: an, level: 'N1', points: 50, quantity: 2, ...done({ completedAt: after(2) }) },
    // Kế hoạch 160 điểm (hệ số 32) quá hạn chưa xong
    { _id: 'a3', title: 'Kế hoạch', assignee: an, level: 'N2', points: 160, status: 'dang_lam', deadline: dl },
    // Việc đột xuất 80 điểm (hệ số 16): không cộng vào khối lượng giao, có cộng vào hoàn thành
    { _id: 'a4', title: 'Đột xuất', assignee: an, level: 'N1', points: 80, unplanned: true, ...done() },
    // Chưa đến hạn: chưa tính
    { _id: 'a5', title: 'Sắp tới', assignee: an, level: 'N2', points: 110, status: 'nhan', deadline: new Date('2027-01-05T00:00:00Z') },
    // Bình: chậm nhưng nguyên nhân khách quan đã xác nhận → không trừ tiến độ
    { _id: 'b1', title: 'Hồ sơ', assignee: binh, level: 'N2', ...done({ completedAt: after(3), objectiveDelay: { note: 'Chờ số liệu' } }) },
    // Cường: việc đã chuyển giao cho người khác → vẫn tính vào khối lượng giao, không tính hoàn thành
    { _id: 'c1', title: 'Chuyển giao', assignee: cuong, level: 'N1', points: 50, status: 'huy', transferredTo: 'x1', deadline: dl },
    // Hoa (hợp đồng): 20 điểm (hệ số 4), đúng hạn
    { _id: 'h1', title: 'Phục vụ', assignee: hoa, level: 'N1', points: 20, ...done() },
  ];
  const assessments = new Map([
    ['binh', { deductions: [{ rule: 'noi_quy', criterion: '1.2', times: 2, evidence: 'Biên bản' }] }],
    ['hoa', { contract: { quality: 80 } }],
    ['tp', { leadership: { dd: 100, e: 50 } }],
  ]);
  const { rows, details } = computeKpi({ tasks, users: [an, binh, cuong, hoa, tp], assessments, now });
  const row = (id) => rows.find((r) => r.userId === id);

  it('mức trừ từng sản phẩm', () => {
    assert.deepEqual([0, 1, 2, 4, 5].map(qualityFactor), [1, 0.75, 0.5, 0, 0]);
    assert.deepEqual([timelyFactor(false, false), timelyFactor(true, false), timelyFactor(true, true)], [1, 0.75, 1]);
    const t = Object.fromEntries(details.an.map((x) => [x.taskId, x]));
    assert.deepEqual([t.a1.klGiao, t.a1.klHT, t.a1.klCL, t.a1.klTD], [22, 22, 16.5, 22]);
    assert.deepEqual([t.a2.klGiao, t.a2.klTD, t.a2.lateDays], [20, 15, 2]);
    assert.deepEqual([t.a3.klGiao, t.a3.klHT], [32, 0]);
    assert.deepEqual([t.a4.klGiao, t.a4.klGiaoRaw, t.a4.klHT], [0, 16, 16]);
    assert.equal(t.a5.counted, false);
  });

  it('công chức: a, b, c, điểm kết quả = (a + b + c)/3 × 70, tổng = chung + kết quả', () => {
    const r = row('an');
    assert.deepEqual([r.klGiao, r.klHT, r.klCL, r.klTD, r.klExtra], [74, 58, 52.5, 53, 16]);
    assert.deepEqual([r.a, r.b, r.c], [78.38, 70.95, 71.62]);
    assert.equal(r.taskRate, 73.65);
    assert.equal(r.taskPoints, 51.55);
    assert.deepEqual([r.generalPoints, r.generalDefault], [30, true]);
    assert.equal(r.totalPoints, 81.55);
    assert.equal(r.rating, 'htt');
  });

  it('nguyên nhân khách quan; trừ điểm tiêu chí chung có minh chứng', () => {
    const r = row('binh');
    assert.deepEqual([r.a, r.b, r.c, r.taskPoints], [100, 100, 100, 70]);
    assert.equal(r.generalPoints, 29);
    assert.equal(r.generalScores['1.2'], 4);
    assert.equal(r.totalPoints, 99);
    assert.equal(r.rating, 'htxs');
  });

  it('việc đã chuyển giao: tính vào khối lượng giao của người cũ', () => {
    const r = row('cuong');
    assert.deepEqual([r.klGiao, r.klHT, r.a, r.taskPoints, r.totalPoints, r.rating], [10, 0, 0, 0, 30, 'kht']);
    assert.equal(details.cuong[0].outcome, 'chuyen_giao');
  });

  it('hợp đồng: (chất lượng + tuân thủ + hiệu quả)/3 × 70, chưa chấm thì gợi ý từ b, c, a', () => {
    const r = row('hoa');
    assert.equal(r.group, 'hop_dong');
    assert.deepEqual([r.contract.quality, r.contract.compliance, r.contract.efficiency], [80, 100, 100]);
    assert.deepEqual([r.taskRate, r.taskPoints, r.totalPoints], [93.33, 65.33, 95.33]);
  });

  it('lãnh đạo: gộp khối lượng phụ trách, d theo công chức dưới 50 điểm, đ và e', () => {
    const r = row('tp');
    assert.deepEqual([r.klGiao, r.klHT, r.klCL, r.klTD], [110, 84, 78.5, 79]);
    assert.deepEqual([r.a, r.b, r.c, r.d, r.dd, r.e], [76.36, 71.36, 71.82, 50, 100, 50]);
    assert.deepEqual(r.belowStandard, ['Cường']);
    assert.equal(r.taskRate, 69.92);
    assert.equal(r.taskPoints, 48.95);
    assert.equal(r.totalPoints, 78.95);
    assert.equal(rows[0].userId, 'tp'); // lãnh đạo xếp đầu bảng
  });

  it('kỳ không đánh giá: không có tổng điểm', () => {
    const r = computeKpi({ tasks: tasks.slice(0, 1), users: [an], assessments: new Map([['an', { skip: { reason: 'Đi học tập trung' } }]]), now }).rows[0];
    assert.deepEqual([r.skipped, r.totalPoints, r.skipReason], [true, null, 'Đi học tập trung']);
  });
});

describe('Tiêu chí chung, xếp loại, tỷ lệ', () => {
  it('mức trừ cộng dồn, không thấp hơn 0; kỷ luật', () => {
    assert.equal(computeGeneral([]).total, 30);
    assert.equal(computeGeneral([{ rule: 'khong_trung_thuc', criterion: '1.2', times: 3 }]).scores['1.2'], 0);
    const kt = computeGeneral([{ rule: 'ky_luat_khien_trach', criterion: '1.2' }]);
    assert.deepEqual([kt.scores['1.1'], kt.scores['1.2'], kt.discipline], [5, 0, true]);
    const cc = computeGeneral([{ rule: 'ky_luat_canh_cao', criterion: '1.1' }]);
    assert.deepEqual([cc.groups['1'], cc.total], [0, 20]);
    assert.equal(computeGeneral([{ rule: 'ne_tranh_dot_xuat', criterion: '3.2' }, { rule: 'day_trach_nhiem', criterion: '3.3', times: 1 }]).groups['3'], 6.25);
  });
  it('kiểm tra tiêu chí phù hợp hành vi; tự chấm', () => {
    assert.equal(validateDeduction({ rule: 'noi_quy', criterion: '1.2' }), null);
    assert.ok(validateDeduction({ rule: 'noi_quy', criterion: '2.1' }));
    assert.ok(validateDeduction({ rule: 'khong_co', criterion: '1.1' }));
    assert.equal(selfTotal({ '1.1': 5, '1.2': 4.5 }), 9.5);
    assert.equal(selfTotal({}), null);
  });
  it('ngưỡng xếp loại; tỷ lệ Hoàn thành xuất sắc chỉ lấy phần nguyên', () => {
    assert.deepEqual([90, 89.99, 70, 69.99, 50, 49.99].map(ratingOf), ['htxs', 'htt', 'htt', 'ht', 'ht', 'kht']);
    assert.deepEqual([excellentQuota(7), excellentQuota(10), excellentQuota(56), excellentQuota(4)], [1, 2, 11, 0]);
    assert.equal(excellentQuota(8, 25), 2);
  });
  it('quý chứa tháng', () => {
    assert.equal(quarterKeyOf('month', '2026-11'), '2026-Q4');
    assert.equal(quarterKeyOf('quarter', '2026-Q2'), '2026-Q2');
    assert.equal(quarterKeyOf('year', '2026'), null);
  });
});
