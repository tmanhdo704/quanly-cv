/**
 * Xuất Excel theo các biểu mẫu kèm Hướng dẫn đánh giá, xếp loại của UBND xã Lộc Quang:
 * Phụ biểu 01A (giao nhiệm vụ), 01B (theo dõi kết quả), 01C (khối lượng chỉ đạo của trưởng, phó phòng), Mẫu 01 (phiếu theo dõi,
 * đánh giá quý), Mẫu 02 (phiếu xếp loại năm), bảng tổng hợp của phòng và phiếu tự đánh giá của tập thể.
 * Số liệu ghi sẵn giá trị (không dùng công thức) để in, ký ngay.
 */
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { LEVEL_LABELS, RATING_LABELS, ratingOf, STAFF_TYPE_LABELS, TASK_ROLES } from '../constants.js';
import { formatDateVN } from '../utils.js';
import { DEDUCTION_RULE_MAP, GENERAL_CRITERIA, selfTotal } from './criteria.js';

// Cơ quan, đơn vị in ở đầu biểu. Các hàm dựng biểu chạy đồng bộ nên đặt đơn vị ngay đầu mỗi hàm là an toàn.
let CUR = { agency: 'UBND XÃ LỘC QUANG', name: 'Phòng Văn hóa - Xã hội' };
export function useUnit(unit) {
  CUR = { agency: (unit?.agency || 'UBND xã Lộc Quang').toUpperCase(), name: unit?.name || 'Phòng Văn hóa - Xã hội' };
}
const UNIT_LINE = () => `Đơn vị công tác: ${CUR.name}`;
const PLACE = 'Lộc Quang';

const thin = { style: 'thin' };
const BORDER = { top: thin, bottom: thin, left: thin, right: thin };
const FONT = { name: 'Times New Roman', size: 12 };
const n2 = (v) => (v == null ? '' : Math.round(v * 100) / 100);
const pctText = (v) => (v == null ? '' : `${String(Math.round(v * 100) / 100).replace('.', ',')}%`);

export function fileSafe(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function newBook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Rõ Việc';
  wb.created = new Date();
  return wb;
}

function addSheet(wb, name, widths, { landscape = true } = {}) {
  const ws = wb.addWorksheet(name, {
    pageSetup: { paperSize: 9, orientation: landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
  });
  ws.columns = widths.map((w) => ({ width: w, style: { font: FONT, alignment: { vertical: 'middle', wrapText: true } } }));
  return ws;
}

const colLetter = (n) => {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

function merge(ws, row, from, to, value, style = {}) {
  if (to > from) ws.mergeCells(`${colLetter(from)}${row}:${colLetter(to)}${row}`);
  const c = ws.getCell(`${colLetter(from)}${row}`);
  c.value = value;
  c.font = { ...FONT, ...(style.font ?? {}) };
  c.alignment = { vertical: 'middle', horizontal: style.align ?? 'left', wrapText: true };
  if (style.height) ws.getRow(row).height = style.height;
  return c;
}

/** Tiêu đề hai bên (cơ quan – quốc hiệu) và tên biểu. Trả về số dòng tiếp theo. */
function header(ws, cols, { title, subtitle, form }) {
  const left = Math.max(2, Math.floor(cols * 0.4));
  merge(ws, 1, 1, left, CUR.agency, { align: 'center' });
  merge(ws, 1, left + 1, cols, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { align: 'center', font: { bold: true } });
  merge(ws, 2, 1, left, CUR.name.toUpperCase(), { align: 'center', font: { bold: true, underline: true } });
  merge(ws, 2, left + 1, cols, 'Độc lập - Tự do - Hạnh phúc', { align: 'center', font: { bold: true, underline: true } });
  let r = 3;
  if (form) {
    merge(ws, r, 1, cols, form, { align: 'right', font: { italic: true } });
    r++;
  }
  r++;
  merge(ws, r, 1, cols, title, { align: 'center', font: { bold: true, size: 13 }, height: 22 });
  r++;
  if (subtitle) {
    merge(ws, r, 1, cols, subtitle, { align: 'center', font: { italic: true } });
    r++;
  }
  return r + 1;
}

function infoLines(ws, cols, r, lines) {
  for (const l of lines) {
    merge(ws, r, 1, cols, l);
    r++;
  }
  return r;
}

/** Bảng có khung: head là mảng tiêu đề cột; rows là mảng mảng giá trị (hoặc { values, bold, fill }). */
function table(ws, r, head, rows, { headHeight = 32 } = {}) {
  const h = ws.getRow(r);
  head.forEach((v, i) => {
    const c = h.getCell(i + 1);
    c.value = v;
    c.font = { ...FONT, bold: true };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = BORDER;
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF5' } };
  });
  h.height = headHeight;
  r++;
  for (const row of rows) {
    const spec = Array.isArray(row) ? { values: row } : row;
    const x = ws.getRow(r);
    for (let i = 0; i < head.length; i++) {
      const c = x.getCell(i + 1);
      c.value = spec.values[i] ?? '';
      c.border = BORDER;
      c.font = { ...FONT, bold: Boolean(spec.bold), italic: Boolean(spec.italic) };
      c.alignment = { vertical: 'middle', wrapText: true, horizontal: typeof spec.values[i] === 'number' ? 'center' : 'left' };
      if (spec.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: spec.fill } };
    }
    if (spec.span) {
      ws.mergeCells(`A${r}:${colLetter(head.length)}${r}`);
      ws.getCell(`A${r}`).font = { ...FONT, bold: true };
    }
    r++;
  }
  return r;
}

function signatures(ws, cols, r, left, right, { date = true } = {}) {
  r++;
  const mid = Math.floor(cols / 2);
  if (date) {
    merge(ws, r, mid + 1, cols, `${PLACE}, ngày ...... tháng ...... năm ........`, { align: 'center', font: { italic: true } });
    r++;
  }
  merge(ws, r, 1, mid, left, { align: 'center', font: { bold: true } });
  merge(ws, r, mid + 1, cols, right, { align: 'center', font: { bold: true } });
  r++;
  merge(ws, r, 1, mid, '(Ký, ghi rõ họ tên)', { align: 'center', font: { italic: true } });
  merge(ws, r, mid + 1, cols, '(Ký, ghi rõ họ tên)', { align: 'center', font: { italic: true } });
  return r + 5;
}

const quarterLabel = (key) => {
  const m = String(key).match(/^(\d{4})-Q([1-4])$/);
  return m ? `Quý ${m[2]} năm ${m[1]}` : key;
};

// ───────────────────────── Phiếu của một người trong một kỳ ─────────────────────────

/**
 * @param ctx { period, row, tasks (chi tiết từng việc), assessment, managedRows }
 */
export function personQuarterBook({ period, row, tasks, assessment, unit }) {
  useUnit(unit);
  const wb = newBook();
  const label = period.type === 'quarter' ? quarterLabel(period.key) : period.label;
  const who = [`Họ và tên: ${row.name}      Chức vụ, chức danh: ${row.position || ''}`, UNIT_LINE()];

  // ── Phụ biểu 01A ──
  {
    const head = ['TT', 'Nhiệm vụ / công việc', 'Sản phẩm đầu ra', 'Số lượng giao', 'Hạn hoàn thành', 'Nhóm', 'Điểm chấm', 'Hệ số', 'Tỷ lệ tham gia', 'Khối lượng giao quy đổi', 'Ghi chú'];
    const ws = addSheet(wb, 'Phụ biểu 01A', [5, 46, 22, 9, 12, 7, 8, 8, 9, 11, 22]);
    let r = header(ws, head.length, { title: 'PHIẾU GIAO NHIỆM VỤ', subtitle: label, form: 'Phụ biểu 01A' });
    r = infoLines(ws, head.length, r, who);
    const planned = tasks.filter((t) => !t.unplanned);
    const extra = tasks.filter((t) => t.unplanned);
    const line = (t, i) => [
      i + 1,
      t.title,
      t.output ?? '',
      t.quantity,
      formatDateVN(t.deadline),
      t.level,
      t.points,
      t.coef,
      `${t.share}%`,
      n2(t.klGiaoRaw),
      [t.role === 'phoi_hop' ? TASK_ROLES.phoi_hop : '', t.transferred ? 'Đã chuyển giao cho người khác' : '', t.transferredFrom ? 'Nhận chuyển giao' : '', !t.counted ? 'Chưa đến hạn' : '']
        .filter(Boolean)
        .join('; '),
    ];
    const rows = [
      { values: ['A. Nhiệm vụ được giao trong kỳ'], span: true },
      ...planned.map(line),
      { values: ['B. Nhiệm vụ nhận thêm, đột xuất (không cộng vào khối lượng giao)'], span: true },
      ...extra.map(line),
      { values: ['', 'Tổng khối lượng giao quy đổi (phần A)', '', '', '', '', '', '', '', n2(planned.reduce((s, t) => s + t.klGiaoRaw, 0)), ''], bold: true },
    ];
    r = table(ws, r + 1, head, rows);
    signatures(ws, head.length, r, 'CÔNG CHỨC NHẬN NHIỆM VỤ', 'NGƯỜI GIAO NHIỆM VỤ');
  }

  // ── Phụ biểu 01B ──
  {
    const head = [
      'TT',
      'Nhiệm vụ',
      'Hệ số',
      'SL giao',
      'KL giao QĐ (1)',
      'SL HT',
      'KL HT QĐ (2)',
      'Thời hạn',
      'Ngày HT',
      'Số ngày chậm',
      'KL đạt tiến độ (3)',
      'Số lần làm lại (sai sót lớn)',
      'KL đạt CL (4)',
      'Khách quan đã xác nhận (x)',
      'Minh chứng, ghi chú',
    ];
    const ws = addSheet(wb, 'Phụ biểu 01B', [5, 42, 7, 7, 9, 7, 9, 11, 11, 7, 9, 9, 9, 9, 24]);
    let r = header(ws, head.length, { title: 'BẢNG THEO DÕI KẾT QUẢ THỰC HIỆN NHIỆM VỤ', subtitle: label, form: 'Phụ biểu 01B' });
    r = infoLines(ws, head.length, r, who);
    const counted = tasks.filter((t) => t.counted);
    const planned = counted.filter((t) => !t.unplanned);
    const extra = counted.filter((t) => t.unplanned);
    const line = (t, i) => [
      i + 1,
      t.title,
      t.coef,
      t.quantity,
      n2(t.klGiao),
      t.quantityDone ?? 0,
      n2(t.klHT),
      formatDateVN(t.deadline),
      t.completedAt ? formatDateVN(t.completedAt) : '',
      t.late || t.outcome === 'qua_han' ? t.lateDays ?? '' : '',
      n2(t.klTD),
      t.majorReturns || '',
      n2(t.klCL),
      t.objectiveDelay != null ? 'x' : '',
      [t.outcomeLabel, t.returns ? `Bị trả ${t.returns} lần${t.continuous ? ' (việc cập nhật liên tục, không trừ)' : ''}` : '', t.objectiveDelay ? `Khách quan: ${t.objectiveDelay}` : '', t.extended ? `Gia hạn từ ${formatDateVN(t.originalDeadline)}` : ''].filter(Boolean).join('; '),
    ];
    const sum = (k) => n2(counted.reduce((s, t) => s + (t[k] ?? 0), 0));
    const rows = [
      { values: ['A. Nhiệm vụ được giao (kể cả nhiệm vụ đã chuyển giao)'], span: true },
      ...planned.map(line),
      { values: ['B. Nhiệm vụ nhận thêm, đột xuất (không tính vào cột 1)'], span: true },
      ...extra.map(line),
      { values: ['', 'Tổng cộng', '', '', sum('klGiao'), '', sum('klHT'), '', '', '', sum('klTD'), '', sum('klCL'), '', ''], bold: true },
    ];
    r = table(ws, r + 1, head, rows, { headHeight: 44 });
    const res = [
      ['a = (2)/(1) – số lượng', pctText(row.group === 'lanh_dao' ? row.ownA : row.a)],
      ['b = (4)/(1) – chất lượng', pctText(row.group === 'lanh_dao' ? row.ownB : row.b)],
      ['c = (3)/(1) – tiến độ', pctText(row.group === 'lanh_dao' ? row.ownC : row.c)],
    ];
    if (row.group === 'cong_chuc') res.push(['Điểm tiêu chí kết quả = (a + b + c)/3', pctText(row.taskRate)], ['Điểm kết quả thực hiện nhiệm vụ (thang 70)', n2(row.taskPoints)]);
    if (row.group === 'lanh_dao') res.push(['(a, b, c của riêng nhiệm vụ trực tiếp; điểm lãnh đạo tính ở Phụ biểu 01C)', '']);
    r++;
    for (const [k, v] of res) {
      merge(ws, r, 1, 10, k, { font: { bold: true } });
      merge(ws, r, 11, 13, v, { font: { bold: true } });
      r++;
    }
    signatures(ws, head.length, r, 'NGƯỜI LẬP', 'NGƯỜI CÓ THẨM QUYỀN XÁC NHẬN');
  }

  // ── Phụ biểu 01C (lãnh đạo) ──
  if (row.group === 'lanh_dao') {
    const head = ['TT', 'Họ và tên công chức', 'KL giao QĐ (1)', 'KL HT QĐ (2)', 'KL đạt tiến độ (3)', 'KL đạt CL (4)', 'Điểm quý', 'Ghi chú'];
    const ws = addSheet(wb, 'Phụ biểu 01C', [5, 32, 12, 12, 12, 12, 10, 26], { landscape: false });
    let r = header(ws, head.length, { title: 'KHỐI LƯỢNG CHỈ ĐẠO, KIỂM TRA CỦA TRƯỞNG, PHÓ PHÒNG', subtitle: label, form: 'Phụ biểu 01C' });
    r = infoLines(ws, head.length, r, [`Họ và tên: ${row.name}      Chức vụ: ${row.position || ''}`]);
    const m = row.managed ?? [];
    const own = row.ownKl ?? {};
    const rows = [
      ...m.map((s, i) => [i + 1, s.name, n2(s.klGiao), n2(s.klHT), n2(s.klTD), n2(s.klCL), s.totalPoints ?? '', s.totalPoints != null && s.totalPoints < 50 ? 'Dưới 50 điểm' : '']),
      [m.length + 1, `${row.name} (nhiệm vụ trực tiếp)`, n2(own.klGiao), n2(own.klHT), n2(own.klTD), n2(own.klCL), '', ''],
      { values: ['', 'Tổng khối lượng', n2(row.klGiao), n2(row.klHT), n2(row.klTD), n2(row.klCL), '', ''], bold: true },
    ];
    r = table(ws, r + 1, head, rows, { headHeight: 40 });
    r++;
    const res = [
      ['a – số lượng = (2)/(1)', pctText(row.a)],
      ['b – chất lượng = (4)/(1)', pctText(row.b)],
      ['c – tiến độ = (3)/(1)', pctText(row.c)],
      ['d – kết quả hoạt động của lĩnh vực phụ trách', pctText(row.d)],
      ['đ – khả năng tổ chức triển khai thực hiện nhiệm vụ', pctText(row.dd)],
      ['e – năng lực tập hợp, đoàn kết công chức', pctText(row.e)],
      ['Tỷ lệ kết quả = (a + b + c + d + đ + e)/6', pctText(row.taskRate)],
      ['Điểm kết quả thực hiện nhiệm vụ (thang 70)', n2(row.taskPoints)],
    ];
    for (const [k, v] of res) {
      merge(ws, r, 1, 5, k, { font: { bold: true } });
      merge(ws, r, 6, 8, v, { font: { bold: true } });
      r++;
    }
    signatures(ws, head.length, r, 'NGƯỜI LẬP', 'CẤP CÓ THẨM QUYỀN');
  }

  // ── Mẫu 01 ──
  personForm01(wb, { label, row, assessment });
  return wb;
}

function personForm01(wb, { label, row, assessment }) {
  const head = ['TT', 'Tiêu chí chấm điểm', 'Điểm tối đa', 'Điểm cá nhân tự chấm', 'Điểm đánh giá', 'Căn cứ trừ điểm (minh chứng)'];
  const ws = addSheet(wb, 'Mẫu 01', [6, 58, 9, 11, 10, 40], { landscape: false });
  let r = header(ws, head.length, { title: 'PHIẾU THEO DÕI, ĐÁNH GIÁ CÔNG CHỨC', subtitle: label, form: 'Mẫu 01' });
  r = infoLines(ws, head.length, r, [`Họ và tên: ${row.name}`, `Chức vụ, chức danh: ${row.position || ''}`, UNIT_LINE()]);
  merge(ws, r, 1, head.length, 'I. KẾT QUẢ THEO DÕI, ĐÁNH GIÁ THEO TIÊU CHÍ CHUNG', { font: { bold: true } });
  r++;
  const selfScores = assessment?.self?.scores ?? {};
  const deds = assessment?.deductions ?? [];
  const evidence = (code) =>
    deds
      .filter((d) => d.criterion === code || (DEDUCTION_RULE_MAP[d.rule]?.zeroGroup && code.startsWith('1.')))
      .map((d) => `${DEDUCTION_RULE_MAP[d.rule]?.label ?? d.rule}${d.times > 1 ? ` (${d.times} lần)` : ''}: ${d.evidence}`)
      .join('\n');
  const roman = ['I', 'II', 'III'];
  const rows = [];
  GENERAL_CRITERIA.forEach((g, gi) => {
    const selfG = g.children.reduce((s, c) => (selfScores[c.code] == null || selfScores[c.code] === '' ? s : s + Number(selfScores[c.code])), 0);
    const anySelf = g.children.some((c) => selfScores[c.code] != null && selfScores[c.code] !== '');
    rows.push({ values: [roman[gi], g.title, g.max, anySelf ? n2(selfG) : '', row.skipped ? '' : n2(g.children.reduce((s, c) => s + (row.generalScores?.[c.code] ?? c.max), 0)), ''], bold: true });
    g.children.forEach((c, ci) =>
      rows.push([ci + 1, c.title, c.max, selfScores[c.code] ?? '', row.skipped ? '' : (row.generalScores?.[c.code] ?? c.max), evidence(c.code)]),
    );
  });
  rows.push({ values: ['', 'Tổng cộng', 30, selfTotal(selfScores) ?? '', row.skipped ? '' : n2(row.generalPoints), ''], bold: true });
  r = table(ws, r, head, rows, { headHeight: 36 });
  r++;
  merge(ws, r, 1, head.length, 'II. TỔNG HỢP KẾT QUẢ THEO DÕI, ĐÁNH GIÁ CÔNG CHỨC', { font: { bold: true } });
  r++;
  const resultLabel =
    row.group === 'lanh_dao'
      ? '2. Điểm tiêu chí kết quả thực hiện nhiệm vụ = (a + b + c + d + đ + e)/6 × 70:'
      : row.group === 'hop_dong'
        ? '2. Điểm tiêu chí kết quả công việc = (chất lượng + tuân thủ + hiệu quả)/3 × 70:'
        : '2. Điểm tiêu chí kết quả thực hiện nhiệm vụ = (a + b + c)/3 × 70:';
  const lines = row.skipped
    ? [['Không theo dõi, đánh giá kỳ này', row.skipReason ?? '']]
    : [
        ['1. Điểm tiêu chí chung:', n2(row.generalPoints)],
        [resultLabel, n2(row.taskPoints)],
        ['3. Tổng điểm theo dõi, đánh giá công chức:', n2(row.totalPoints)],
        ['   Mức tương ứng theo điểm (tham khảo):', row.rating ? RATING_LABELS[row.rating] : ''],
      ];
  if (row.group === 'hop_dong' && row.contract && !row.skipped) {
    lines.splice(2, 0, ['   Chất lượng / tuân thủ quy định, quy trình / hiệu quả:', `${pctText(row.contract.quality)} / ${pctText(row.contract.compliance)} / ${pctText(row.contract.efficiency)}`]);
  }
  for (const [k, v] of lines) {
    merge(ws, r, 1, 4, k);
    merge(ws, r, 5, 6, v, { font: { bold: true } });
    r++;
  }
  const text = (t) => (t && t.trim() ? t : '.......................................................................................................');
  r = infoLines(ws, head.length, r, [
    `4. Ưu điểm: ${text(assessment?.self?.strengths)}`,
    `5. Hạn chế, khuyết điểm: ${text(assessment?.self?.weaknesses)}`,
    `6. Ý kiến nhận xét của cấp có thẩm quyền theo dõi, đánh giá: ${text(assessment?.comment)}`,
  ]);
  for (let i = r - 3; i < r; i++) ws.getRow(i).height = 34;
  signatures(ws, head.length, r, 'CÔNG CHỨC TỰ ĐÁNH GIÁ', 'CẤP CÓ THẨM QUYỀN THEO DÕI, ĐÁNH GIÁ');
}

// ───────────────────────── Bảng tổng hợp của phòng ─────────────────────────

const GROUP_TITLES = { lanh_dao: 'Lãnh đạo phòng', cong_chuc: 'Công chức chuyên môn, nghiệp vụ', hop_dong: STAFF_TYPE_LABELS.hop_dong };

export function departmentBook(kpi, unit) {
  useUnit(unit);
  const wb = newBook();
  const head = ['TT', 'Họ và tên', 'Chức vụ', 'Tiêu chí chung (/30)', 'a – Số lượng', 'b – Chất lượng', 'c – Tiến độ', 'd / đ / e (lãnh đạo)', 'Tỷ lệ kết quả', 'Điểm kết quả (/70)', 'Tổng điểm (/100)', 'Mức tương ứng', 'Ghi chú'];
  const ws = addSheet(wb, 'Tổng hợp', [5, 26, 16, 10, 9, 9, 9, 12, 9, 10, 10, 22, 26]);
  const label = kpi.period.type === 'quarter' ? quarterLabel(kpi.period.key) : kpi.period.label;
  let r = header(ws, head.length, {
    title: 'BẢNG TỔNG HỢP KẾT QUẢ THEO DÕI, ĐÁNH GIÁ CÔNG CHỨC, NGƯỜI LAO ĐỘNG',
    subtitle: `${label}${kpi.closed ? '' : ' (số liệu tạm tính, chưa chốt)'}`,
  });
  const rows = [];
  let i = 0;
  for (const g of ['lanh_dao', 'cong_chuc', 'hop_dong']) {
    const list = kpi.rows.filter((x) => x.group === g);
    if (!list.length) continue;
    rows.push({ values: [GROUP_TITLES[g]], span: true });
    for (const x of list) {
      i++;
      rows.push([
        i,
        x.name,
        x.position || '',
        x.skipped ? '' : n2(x.generalPoints),
        pctText(x.a),
        pctText(x.b),
        pctText(x.c),
        g === 'lanh_dao' ? `${x.d ?? ''} / ${x.dd ?? ''} / ${x.e ?? ''}` : '',
        pctText(x.taskRate),
        n2(x.taskPoints),
        n2(x.totalPoints),
        x.rating ? RATING_LABELS[x.rating] : '',
        [x.skipped ? `Không đánh giá kỳ này: ${x.skipReason ?? ''}` : '', x.discipline ? 'Bị kỷ luật trong kỳ' : '', x.generalDefault && !x.skipped ? 'Tiêu chí chung chưa chấm (tạm tính 30)' : '', x.counted ? '' : 'Chưa có việc được tính']
          .filter(Boolean)
          .join('; '),
      ]);
    }
  }
  r = table(ws, r, head, rows, { headHeight: 40 });
  signatures(ws, head.length, r, 'NGƯỜI LẬP BIỂU', 'TRƯỞNG PHÒNG');
  return wb;
}

// ───────────────────────── Xếp loại năm ─────────────────────────

const box = (on) => (on ? '☒' : '☐');

export function yearPersonBook(data, r0, unit) {
  useUnit(unit);
  const wb = newBook();
  const head = ['Kỳ (quý)', 'Tổng điểm theo dõi, đánh giá', 'Ghi chú (kỳ không đánh giá và lý do)'];
  const ws = addSheet(wb, 'Mẫu 02', [22, 26, 48], { landscape: false });
  let r = header(ws, 3, { title: 'PHIẾU XẾP LOẠI CHẤT LƯỢNG CÔNG CHỨC', subtitle: `Năm ${data.year}`, form: 'Mẫu số 02' });
  r = infoLines(ws, 3, r, [`Họ và tên: ${r0.name}`, `Chức vụ, chức danh: ${r0.position || ''}`, UNIT_LINE()]);
  merge(ws, r, 1, 3, 'I. TỔNG HỢP KẾT QUẢ THEO DÕI, ĐÁNH GIÁ (theo quý)', { font: { bold: true } });
  r++;
  const rows = (r0.quarterScores ?? []).map((q, i) => [
    `Quý ${i + 1}`,
    q.skipped ? '' : n2(q.totalPoints),
    q.skipped ? 'Không theo dõi, đánh giá kỳ này' : q.future ? 'Chưa đến kỳ' : q.totalPoints == null ? 'Chưa có số liệu' : '',
  ]);
  rows.push({ values: ['Tổng điểm trung bình cả năm', n2(r0.average), r0.byScore ? RATING_LABELS[r0.byScore] : ''], bold: true });
  r = table(ws, r, head, rows);
  r++;
  const self = r0.selfRating ?? r0.byScore;
  merge(ws, r, 1, 3, 'II. CÔNG CHỨC TỰ ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG', { font: { bold: true } });
  r++;
  for (const k of ['htxs', 'htt', 'ht', 'kht']) {
    merge(ws, r, 1, 3, `${box(self === k)} ${RATING_LABELS[k]}`);
    r++;
  }
  merge(ws, r, 1, 3, 'III. KẾT QUẢ XẾP LOẠI CHẤT LƯỢNG CỦA CẤP CÓ THẨM QUYỀN', { font: { bold: true } });
  r++;
  for (const k of ['htxs', 'htt', 'ht', 'kht']) {
    merge(ws, r, 1, 3, `${box(r0.finalRating === k)} ${RATING_LABELS[k]}`);
    r++;
  }
  if (r0.reason) {
    merge(ws, r, 1, 3, `Ghi chú: ${r0.reason}`, { font: { italic: true } });
    r++;
  }
  merge(ws, r, 1, 3, 'IV. ĐỀ XUẤT PHƯƠNG ÁN XỬ LÝ (đối với công chức xếp loại không hoàn thành nhiệm vụ)', { font: { bold: true } });
  r++;
  merge(ws, r, 1, 3, r0.proposal || '.......................................................................................................', { height: 40 });
  r++;
  signatures(ws, 3, r, 'CÔNG CHỨC TỰ XẾP LOẠI', 'CẤP CÓ THẨM QUYỀN XẾP LOẠI');
  return wb;
}

export function yearSummaryBook(data, unit) {
  useUnit(unit);
  const wb = newBook();
  const head = ['TT', 'Họ và tên', 'Chức vụ', 'Quý 1', 'Quý 2', 'Quý 3', 'Quý 4', 'Trung bình năm', 'Mức theo điểm', 'Đề xuất (sau tỷ lệ)', 'Mức xếp loại chính thức', 'Ghi chú'];
  const ws = addSheet(wb, 'Xếp loại năm', [5, 26, 16, 8, 8, 8, 8, 10, 20, 20, 22, 32]);
  let r = header(ws, head.length, { title: 'BẢNG TỔNG HỢP ĐỀ XUẤT XẾP LOẠI CHẤT LƯỢNG CÔNG CHỨC, NGƯỜI LAO ĐỘNG', subtitle: `Năm ${data.year}` });
  const rows = [];
  let i = 0;
  for (const g of ['lanh_dao', 'cong_chuc', 'hop_dong']) {
    const list = data.rows.filter((x) => x.group === g);
    if (!list.length) continue;
    const q = data.quotas[g];
    rows.push({ values: [`${GROUP_TITLES[g]} – tối đa ${q?.max ?? 0} người Hoàn thành xuất sắc (${q?.percent ?? 20}% của ${q?.eligible ?? 0} người đạt từ Hoàn thành tốt)`], span: true });
    for (const x of list) {
      i++;
      rows.push([
        i,
        x.name,
        x.position || '',
        ...(x.quarterScores ?? []).map((s) => (s.skipped ? 'K.Đ.G' : n2(s.totalPoints))),
        n2(x.average),
        x.byScore ? RATING_LABELS[x.byScore] : '',
        x.suggested ? RATING_LABELS[x.suggested] : '',
        x.finalRating ? RATING_LABELS[x.finalRating] : '',
        [x.suggestNote, x.reason].filter(Boolean).join('; '),
      ]);
    }
  }
  r = table(ws, r, head, rows, { headHeight: 40 });
  merge(ws, r, 1, head.length, 'K.Đ.G: không theo dõi, đánh giá kỳ đó (không tính vào điểm trung bình năm).', { font: { italic: true } });
  signatures(ws, head.length, r + 1, 'NGƯỜI LẬP BIỂU', 'TRƯỞNG PHÒNG');
  return wb;
}

// ───────────────────────── Tập thể phòng ─────────────────────────

export function orgBook({ year, criteria, totals, doc, unit }) {
  useUnit(unit);
  const wb = newBook();
  const head = ['STT', 'Tiêu chí', 'Điểm tối đa', 'Điểm tự đánh giá', 'Tài liệu kiểm chứng'];
  const ws = addSheet(wb, 'Phiếu tự đánh giá', [9, 70, 9, 10, 40], { landscape: false });
  let r = header(ws, head.length, { title: 'BÁO CÁO TỔNG HỢP KẾT QUẢ TỰ ĐÁNH GIÁ, CHẤM ĐIỂM', subtitle: `${doc.unitName} – năm ${year}` });
  const rows = criteria.map((c) => {
    const code = c.depth === 0 ? c.code : c.code.slice(2);
    const item = doc.items?.[c.code] ?? {};
    const score = c.leaf ? (item.score ?? '') : n2(totals[c.code]);
    const title = c.rules?.length ? `${c.title}\n${c.rules.join('\n')}` : c.title;
    return { values: [code, title, c.max, score, c.leaf ? (item.evidence ?? '') : ''], bold: !c.leaf };
  });
  rows.push({ values: ['', 'TỔNG CỘNG', 100, n2(totals.total), ''], bold: true });
  r = table(ws, r, head, rows);
  r++;
  merge(ws, r, 1, head.length, `Mức xếp loại tương ứng theo điểm: ${RATING_LABELS[ratingOf(totals.total)] ?? ''}${doc.proposedRating ? ` · Đơn vị đề xuất: ${RATING_LABELS[doc.proposedRating]}` : ''}`, { font: { bold: true } });
  r++;
  signatures(ws, head.length, r, '', 'THỦ TRƯỞNG');

  const rep = addSheet(wb, 'Báo cáo giải thích', [110], { landscape: false });
  let k = 1;
  rep.getCell(`A${k++}`).value = `Báo cáo kết quả tự đánh giá, chấm điểm phần đánh giá chất lượng của ${doc.unitName} năm ${year}`;
  rep.getCell(`A1`).font = { ...FONT, bold: true, size: 13 };
  k++;
  for (const line of String(doc.report || '(Chưa nhập nội dung giải thích.)').split('\n')) {
    rep.getCell(`A${k}`).value = line;
    rep.getCell(`A${k}`).alignment = { wrapText: true, vertical: 'top' };
    k++;
  }
  return wb;
}

/** Giá trị hiển thị của một ô (công thức lấy kết quả, chữ định dạng nhiều kiểu ghép lại, ngày theo dd/mm/yyyy). */
function cellText(v) {
  if (v == null) return '';
  if (v instanceof Date) {
    const d = new Date(v.getTime() + 7 * 3600 * 1000);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  }
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('result' in v || 'formula' in v || 'sharedFormula' in v) return cellText(v.result);
    if ('text' in v) return String(v.text);
    if ('error' in v) return String(v.error);
    return '';
  }
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100).replace('.', ',');
  return String(v);
}

const argbColor = (c) => (c?.argb && /^[0-9A-F]{8}$/i.test(c.argb) ? `#${c.argb.slice(2)}` : null);

/**
 * Nội dung bảng tính để xem trước trên trình duyệt: từng trang, độ rộng cột, ô gộp, chữ và kiểu chữ cơ bản.
 * Dựng từ chính workbook sẽ xuất nên bản xem trước luôn khớp file Excel.
 * File do người dùng gửi lên có thể rất dài: `max` giới hạn số dòng, số cột mỗi trang (trang bị cắt có `cut`).
 */
export function bookPreview(wb, max = { rows: Infinity, cols: Infinity }) {
  const sheets = [];
  wb.eachSheet((ws) => {
    const colCount = Math.min(Math.max(ws.columnCount, 1), max.cols);
    const rowCount = Math.min(ws.rowCount, max.rows);
    const cut = ws.rowCount > rowCount || ws.columnCount > colCount;
    const cols = Array.from({ length: colCount }, (_, i) => ws.getColumn(i + 1).width ?? 9);
    const rows = [];
    for (let r = 1; r <= rowCount; r++) {
      const row = ws.getRow(r);
      const cells = [];
      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        // Ô con của vùng gộp: ExcelJS trả lại giá trị ô chính, bản xem trước chỉ cần ô chính.
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) {
          cells.push({ t: '' });
          continue;
        }
        const s = cell.style ?? {};
        const st = {};
        if (s.font?.bold) st.b = 1;
        if (s.font?.italic) st.i = 1;
        if (s.font?.size && s.font.size !== 11 && s.font.size !== 12) st.sz = s.font.size;
        if (s.alignment?.horizontal) st.h = s.alignment.horizontal;
        if (s.alignment?.vertical) st.v = s.alignment.vertical;
        const fill = s.fill?.type === 'pattern' ? argbColor(s.fill.fgColor) : null;
        if (fill && fill !== '#FFFFFF') st.bg = fill;
        if (s.border && ['top', 'left', 'bottom', 'right'].some((k) => s.border[k]?.style)) st.bd = 1;
        cells.push({ t: cellText(cell.value), ...(Object.keys(st).length ? { s: st } : {}) });
      }
      rows.push({ h: row.height ?? null, c: cells });
    }
    const merges = (ws.model.merges ?? []).filter(Boolean);
    sheets.push({ name: ws.name, cols, rows, merges, ...(cut ? { cut } : {}) });
  });
  return { sheets };
}

/** Đọc file .xlsx người dùng gửi lên thành nội dung xem trước (tối đa 10 trang tính, 500 dòng, 40 cột mỗi trang). */
export async function filePreview(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const { sheets } = bookPreview(wb, { rows: 500, cols: 40 });
  return { sheets: sheets.slice(0, 10) };
}

export async function sendBook(res, wb, fileName) {
  // Cùng một đường dẫn: ?preview=1 trả nội dung để xem trước, không thì tải file Excel.
  if (res.req?.query?.preview === '1') {
    res.json({ fileName: `${fileSafe(fileName)}.xlsx`, ...bookPreview(wb) });
    return;
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileSafe(fileName)}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

export { LEVEL_LABELS };

// ───────────────────────── Viên chức (đơn vị sự nghiệp) ─────────────────────────
// Bố cục theo Quy chế đánh giá viên chức của Trung tâm (Quyết định ngày 20/11/2026 của Giám đốc): Phụ lục I, II, III
// (khổ ngang) và Mẫu phiếu xếp loại (khổ dọc). Nội dung tiêu chí in NGUYÊN VĂN Quy chế (src/data/vc-criteria-full.json);
// trên màn hình ứng dụng dùng tên rút gọn trong vcCriteria.js.

const VC_FULL = JSON.parse(readFileSync(new URL('../data/vc-criteria-full.json', import.meta.url), 'utf8'));
const VC_ISSUED = '(Ban hành kèm theo Quyết định số ….../QĐ-TTDVTH ngày 20/11/2026 của Giám đốc Trung tâm Dịch vụ Tổng hợp)';

/** Đầu Phụ lục/Mẫu phiếu theo Quy chế: cơ quan – quốc hiệu, tên phụ lục, tên biểu (nhiều dòng), dòng "Ban hành kèm theo…". */
function vcHeader(ws, cols, { form, titles, year, periodText, motto = 'Độc lập – Tự do – Hạnh phúc' }) {
  const left = Math.max(2, Math.floor(cols * 0.4));
  merge(ws, 1, 1, left, CUR.agency, { align: 'center' });
  merge(ws, 1, left + 1, cols, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { align: 'center', font: { bold: true } });
  merge(ws, 2, 1, left, CUR.name.toUpperCase(), { align: 'center', font: { bold: true, underline: true } });
  merge(ws, 2, left + 1, cols, motto, { align: 'center', font: { bold: true, underline: true } });
  let r = 4;
  merge(ws, r++, 1, cols, form, { align: 'center', font: { bold: true } });
  for (const t of titles) merge(ws, r++, 1, cols, t, { align: 'center', font: { bold: true, size: 13 } });
  merge(ws, r++, 1, cols, VC_ISSUED, { align: 'center', font: { italic: true } });
  if (periodText || year) merge(ws, r++, 1, cols, periodText ?? `Năm ${year}`, { align: 'center', font: { bold: true } });
  return r + 1;
}

/** Bảng tiêu chí (cây) dạng Phụ lục I/II/III: Stt, nội dung (nguyên văn Quy chế), tối đa, tự chấm, thuyết minh, điểm đánh giá, ghi chú. */
function criteriaRows(tree, by, groups, { orgMax, full = {} } = {}) {
  const rows = [];
  const label = (code) => code.split('.').at(-1);
  const text = (n) => full[n.code] ?? n.title;
  const walk = (n, depth) => {
    if (n.children) {
      const g = groups[n.code] ?? {};
      rows.push({ values: [label(n.code), text(n), n.max, n2(g.self), '', n2(g.used), ''], bold: true, fill: depth === 0 ? 'FFF1F5F9' : undefined });
      n.children.forEach((c) => walk(c, depth + 1));
    } else {
      const r = by[n.code] ?? {};
      rows.push([label(n.code), text(n), orgMax?.(n) ?? n.max, r.self ?? '', r.note || r.evidence || '', r.official ?? (r.auto ? (r.autoScore ?? r.used ?? '') : ''), r.basis ?? '']);
    }
  };
  tree.forEach((n) => walk(n, 0));
  return rows;
}

/** Hai chữ ký cuối Phụ lục (Quy chế không có dòng ngày tháng ở phần này). */
function vcSignatures(ws, cols, r, left, right) {
  return signatures(ws, cols, r, left, right, { date: false });
}

/**
 * Phiếu một người: Phụ lục II/III (+ Mẫu phiếu xếp loại khi là phiếu năm). periodText: "Quý 3/2026" cho phiếu quý;
 * phiếu năm có điểm từng tiêu chí là trung bình các quý (nếu đã có phiếu quý).
 */
export function vcPersonBook({ year, user, criteria, sheet, evaluation, row, unit, leader, periodText, withForm = true }) {
  useUnit(unit);
  const wb = newBook();
  // Tên cột điểm đánh giá ghi đúng như Quy chế: Phụ lục II "Điểm do đơn vị đánh giá", Phụ lục III "Điểm do cơ quan, đơn vị đánh giá".
  const head = ['Stt', 'Nội dung đánh giá', 'Điểm tối đa', 'Điểm tự chấm', 'Thuyết minh, giải trình, số liệu chứng minh', leader ? 'Điểm do đơn vị đánh giá' : 'Điểm do cơ quan, đơn vị đánh giá', 'Ghi chú'];
  const ws = addSheet(wb, leader ? 'Phụ lục II' : 'Phụ lục III', [6, 62, 8, 9, 34, 11, 30], { landscape: true });
  let r = vcHeader(ws, head.length, {
    form: leader ? 'Phụ lục II' : 'Phụ lục III',
    titles: ['TIÊU CHÍ ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG', leader ? 'ĐỐI VỚI VIÊN CHỨC GIỮ CHỨC VỤ LÃNH ĐẠO, QUẢN LÝ' : 'ĐỐI VỚI VIÊN CHỨC KHÔNG GIỮ CHỨC VỤ LÃNH ĐẠO, QUẢN LÝ'],
    year,
    periodText,
  });
  r = infoLines(ws, head.length, r, [`Họ và tên: ${user.name}`, leader ? `Chức vụ công tác: ${user.position || ''}` : `Đơn vị: ${CUR.name}`]);
  const by = Object.fromEntries(sheet.items.map((x) => [x.code, x]));
  const rows = criteriaRows(criteria, by, sheet.groups, { full: VC_FULL[leader ? 'leader' : 'staff'] });
  rows.push({ values: ['III', 'TỔNG CỘNG (III = I + II)', 100, n2(sheet.selfTotal), '', n2(sheet.total), sheet.missing ? `Còn ${sheet.missing} tiêu chí chưa chấm` : ''], bold: true });
  r = table(ws, r, head, rows, { headHeight: 40 });
  r++;
  merge(ws, r, 1, head.length, `Tự đề xuất xếp loại mức chất lượng: ${evaluation?.selfRating ? RATING_LABELS[evaluation.selfRating] : row?.byScore ? RATING_LABELS[row.byScore] : '……………………….'}`, { font: { bold: true } });
  vcSignatures(ws, head.length, r, 'XÁC NHẬN CỦA THỦ TRƯỞNG ĐƠN VỊ', 'NGƯỜI TỰ CHẤM ĐIỂM');
  if (!withForm) return wb;

  // Mẫu phiếu xếp loại chất lượng viên chức (khổ dọc, như Quy chế).
  const m = addSheet(wb, 'Mẫu phiếu', [32, 32, 32], { landscape: false });
  let k = vcHeader(m, 3, { form: 'Mẫu phiếu', titles: [`PHIẾU XẾP LOẠI CHẤT LƯỢNG VIÊN CHỨC NĂM ${year}`], motto: 'Độc lập - Tự do - Hạnh phúc' });
  const dots = '.....................................................................................................................................';
  const box = (on) => (on ? '☒' : '☐');
  const self = evaluation?.selfRating ?? row?.byScore;
  const lines = [
    `Họ và tên: ${user.name}`,
    `Chức vụ, chức danh: ${user.position || ''}`,
    `Đơn vị công tác: ${CUR.name}`,
    ['I. TỔNG HỢP KẾT QUẢ THEO DÕI, ĐÁNH GIÁ', true],
    `1. Kết quả theo dõi, đánh giá theo tiêu chí chung (tối đa 30 điểm): ${n2(sheet.groups.I?.used)}`,
    `2. Kết quả theo dõi, đánh giá theo tiêu chí kết quả thực hiện nhiệm vụ (tối đa 70 điểm): ${n2(sheet.groups.II?.used)}`,
    `3. Tổng điểm theo dõi, đánh giá trong năm: ${n2(sheet.total)}`,
    '4. Ưu điểm:',
    evaluation?.strengths || dots,
    '5. Hạn chế:',
    evaluation?.weaknesses || dots,
    ['II. VIÊN CHỨC TỰ ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG', true],
    ...['htxs', 'htt', 'ht', 'kht'].map((x) => `${box(self === x)} ${RATING_LABELS[x]}`),
    ['III. KẾT QUẢ XẾP LOẠI CHẤT LƯỢNG VIÊN CHỨC CỦA CẤP CÓ THẨM QUYỀN', true],
    ...['htxs', 'htt', 'ht', 'kht'].map((x) => `${box(evaluation?.finalRating === x)} ${RATING_LABELS[x]}`),
    ['IV. Ý KIẾN NHẬN XÉT CỦA CẤP CÓ THẨM QUYỀN VÀ ĐỀ XUẤT PHƯƠNG ÁN XỬ LÝ¹', true],
    evaluation?.comment || dots,
    ...(evaluation?.proposal ? [`Đề xuất phương án xử lý: ${evaluation.proposal}`] : [dots]),
  ];
  for (const l of lines) {
    const [text, bold] = Array.isArray(l) ? l : [l, false];
    merge(m, k, 1, 3, text, { font: { bold } });
    k++;
  }
  // Chữ ký: mỗi bên có dòng ngày tháng riêng, "(Ký tên, ghi rõ họ tên)" như Mẫu phiếu của Quy chế.
  k++;
  merge(m, k, 1, 1, '...., ngày ....tháng....năm.....', { align: 'center', font: { italic: true } });
  merge(m, k, 2, 3, '...., ngày ....tháng....năm.....', { align: 'center', font: { italic: true } });
  k++;
  merge(m, k, 1, 1, 'VIÊN CHỨC TỰ XẾP LOẠI', { align: 'center', font: { bold: true } });
  merge(m, k, 2, 3, 'CẤP CÓ THẨM QUYỀN XẾP LOẠI', { align: 'center', font: { bold: true } });
  k++;
  merge(m, k, 1, 1, '(Ký tên, ghi rõ họ tên)', { align: 'center', font: { italic: true } });
  merge(m, k, 2, 3, '(Ký tên, ghi rõ họ tên)', { align: 'center', font: { italic: true } });
  k += 5;
  merge(m, k, 1, 3, '__________________________');
  merge(m, k + 1, 1, 3, '¹ Việc đề xuất phương án xử lý căn cứ quy định tại Điều 15 Quy chế này.', { font: { size: 10 } });
  return wb;
}

const VC_GROUP_TITLES = { head: 'Người đứng đầu (Giám đốc)', lanh_dao: 'Viên chức quản lý', vien_chuc: 'Viên chức không giữ chức vụ quản lý', hop_dong: 'Người làm việc theo hợp đồng lao động' };

export function vcSummaryBook(data, unit) {
  useUnit(unit);
  const wb = newBook();
  const head = [
    'TT',
    'Họ và tên',
    'Chức vụ/vị trí',
    'Số tháng công tác',
    'Tiêu chí chung (/30)',
    'Kết quả (/70)',
    'Điểm năm',
    'Thuộc điểm b, c khoản 4 Điều 11',
    'Mức theo điểm',
    'Đề xuất (sau tỷ lệ)',
    'Mức xếp loại chính thức',
    'Ghi chú',
  ];
  const ws = addSheet(wb, 'Tổng hợp xếp loại', [5, 24, 18, 8, 9, 9, 9, 10, 18, 18, 20, 32]);
  let r = header(ws, head.length, { title: 'TỔNG HỢP KẾT QUẢ XẾP LOẠI CHẤT LƯỢNG VIÊN CHỨC, NGƯỜI LAO ĐỘNG', subtitle: `Năm ${data.year} · Tập thể đơn vị: ${data.org.rating ? RATING_LABELS[data.org.rating] : 'chưa xếp loại'}` });
  const rows = [];
  let i = 0;
  const line = (x) => {
    i++;
    rows.push([
      i,
      x.name,
      x.position,
      x.months,
      n2(x.generalPoints),
      n2(x.resultPoints),
      n2(x.total),
      x.discipline ? 'Có' : 'Không',
      x.byScore ? RATING_LABELS[x.byScore] : '',
      x.suggested ? RATING_LABELS[x.suggested] : '',
      x.finalRating ? RATING_LABELS[x.finalRating] : '',
      [x.suggestNote, x.reason].filter(Boolean).join('; '),
    ]);
  };
  // Người làm việc chưa đủ 06 tháng trong năm không xếp loại nên không ghi vào bảng tổng hợp.
  const rated = data.rows.filter((x) => !x.notRated);
  // Giám đốc do Chủ tịch UBND xã đánh giá, xếp loại (Điều 12 Quy chế): ghi riêng, không tính tỷ lệ của Trung tâm.
  const heads = rated.filter((x) => x.head);
  if (heads.length) {
    rows.push({ values: [`${VC_GROUP_TITLES.head} – do Chủ tịch UBND xã đánh giá, xếp loại; không tính tỷ lệ của đơn vị`], span: true });
    heads.forEach(line);
  }
  for (const g of ['lanh_dao', 'vien_chuc', 'hop_dong']) {
    const list = rated.filter((x) => x.group === g && !x.head);
    if (!list.length) continue;
    const q = data.quotas[g];
    rows.push({ values: [`${VC_GROUP_TITLES[g]}${q ? ` – tối đa ${q.max} người Hoàn thành xuất sắc (${q.percent}% của ${q.eligible} người đạt từ Hoàn thành tốt, lấy phần nguyên)` : ''}`], span: true });
    list.forEach(line);
  }
  r = table(ws, r, head, rows, { headHeight: 40 });
  signatures(ws, head.length, r, 'NGƯỜI LẬP BIỂU', 'GIÁM ĐỐC');
  return wb;
}

/** Bảng tổng hợp điểm theo dõi, đánh giá một quý của đơn vị viên chức. */
export function vcQuarterBook(data, unit) {
  useUnit(unit);
  const wb = newBook();
  const head = ['TT', 'Họ và tên', 'Chức vụ/vị trí', 'Số việc trong quý', 'Tiêu chí chung (/30)', 'Kết quả (/70)', 'Tổng điểm', 'Mức tương ứng', 'Ghi chú'];
  const ws = addSheet(wb, 'Tổng hợp quý', [5, 24, 26, 9, 10, 10, 10, 24, 26]);
  let r = header(ws, head.length, {
    title: 'TỔNG HỢP KẾT QUẢ THEO DÕI, ĐÁNH GIÁ VIÊN CHỨC, NGƯỜI LAO ĐỘNG',
    subtitle: `${data.period.label}${data.closed ? ' · số liệu đã chốt' : ''}`,
  });
  const rows = [];
  let i = 0;
  for (const g of ['lanh_dao', 'vien_chuc', 'hop_dong']) {
    const list = data.rows.filter((x) => x.group === g);
    if (!list.length) continue;
    rows.push({ values: [VC_GROUP_TITLES[g]], span: true });
    for (const x of list) {
      i++;
      rows.push([
        i,
        x.name,
        x.position,
        x.tasks,
        // Chưa lập phiếu thì để trống: điểm tự tính một phần dễ bị đọc nhầm là điểm quý.
        x.hasSheet ? n2(x.generalPoints) : '',
        x.hasSheet ? n2(x.resultPoints) : '',
        x.hasSheet && !x.missing ? n2(x.total) : '',
        x.hasSheet && x.rating ? RATING_LABELS[x.rating] : '',
        !x.hasSheet ? 'Chưa lập phiếu quý' : x.missing ? `Còn ${x.missing} tiêu chí chưa chấm` : '',
      ]);
    }
  }
  r = table(ws, r, head, rows, { headHeight: 40 });
  signatures(ws, head.length, r, 'NGƯỜI LẬP BIỂU', 'GIÁM ĐỐC');
  return wb;
}

export function vcOrgBook({ year, criteria, sheet, doc, unit, hints }) {
  useUnit(unit);
  const wb = newBook();
  const head = ['Stt', 'Nội dung đánh giá', 'Điểm tối đa', 'Điểm tự chấm', 'Thuyết minh, giải trình, số liệu chứng minh', 'Điểm do cơ quan, đơn vị đánh giá', 'Ghi chú'];
  const ws = addSheet(wb, 'Phụ lục I', [6, 62, 8, 9, 38, 11, 18], { landscape: true });
  let r = vcHeader(ws, head.length, { form: 'Phụ lục I', titles: ['TIÊU CHÍ ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG', `ĐỐI VỚI TẬP THỂ ${CUR.name.toUpperCase()}`], year });
  const by = Object.fromEntries(sheet.items.map((x) => [x.code, x]));
  const rows = criteriaRows(criteria, by, sheet.groups, { orgMax: (n) => by[n.code]?.max ?? n.max, full: VC_FULL.org });
  rows.push({ values: ['III', 'TỔNG CỘNG (III = I + II)', 100, n2(sheet.selfTotal), '', n2(sheet.total), ''], bold: true });
  r = table(ws, r, head, rows, { headHeight: 40 });
  r++;
  // Hai dòng cuối và chữ ký đúng như Phụ lục I của Quy chế (điều kiện xếp loại xem trên ứng dụng).
  const lines = [
    `${CUR.name} đạt tổng số điểm: ${n2(sheet.total)}`,
    `Tự đề xuất xếp loại mức chất lượng: ${doc?.proposedRating ? RATING_LABELS[doc.proposedRating] : '……………………….'}`,
  ];
  for (const l of lines) {
    merge(ws, r, 1, head.length, l, { font: { bold: true } });
    r++;
  }
  vcSignatures(ws, head.length, r, 'XÁC NHẬN CỦA THỦ TRƯỞNG ĐƠN VỊ', 'GIÁM ĐỐC');
  return wb;
}
