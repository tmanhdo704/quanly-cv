/**
 * Xuất Excel theo các biểu mẫu kèm Hướng dẫn đánh giá, xếp loại của UBND xã Lộc Quang:
 * Phụ biểu 01A (giao nhiệm vụ), 01B (theo dõi kết quả), 01C (khối lượng chỉ đạo của trưởng, phó phòng), Mẫu 01 (phiếu theo dõi,
 * đánh giá quý), Mẫu 02 (phiếu xếp loại năm), bảng tổng hợp của phòng và phiếu tự đánh giá của tập thể.
 * Số liệu ghi sẵn giá trị (không dùng công thức) để in, ký ngay.
 */
import ExcelJS from 'exceljs';
import { LEVEL_LABELS, RATING_LABELS, ratingOf, STAFF_TYPE_LABELS, TASK_ROLES } from '../constants.js';
import { formatDateVN } from '../utils.js';
import { DEDUCTION_RULE_MAP, GENERAL_CRITERIA, selfTotal } from './criteria.js';

export const AGENCY = 'UBND XÃ LỘC QUANG';
export const UNIT = 'PHÒNG VĂN HÓA - XÃ HỘI';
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
  wb.creator = 'Quản lý công việc – Phòng Văn hóa – Xã hội';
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
  ws.mergeCells(`${colLetter(from)}${row}:${colLetter(to)}${row}`);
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
  merge(ws, 1, 1, left, AGENCY, { align: 'center' });
  merge(ws, 1, left + 1, cols, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { align: 'center', font: { bold: true } });
  merge(ws, 2, 1, left, UNIT, { align: 'center', font: { bold: true, underline: true } });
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
export function personQuarterBook({ period, row, tasks, assessment }) {
  const wb = newBook();
  const label = period.type === 'quarter' ? quarterLabel(period.key) : period.label;
  const who = [`Họ và tên: ${row.name}      Chức vụ, chức danh: ${row.position || ''}`, `Đơn vị công tác: Phòng Văn hóa - Xã hội`];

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
      [t.outcomeLabel, t.objectiveDelay ? `Khách quan: ${t.objectiveDelay}` : '', t.extended ? `Gia hạn từ ${formatDateVN(t.originalDeadline)}` : ''].filter(Boolean).join('; '),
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
  r = infoLines(ws, head.length, r, [`Họ và tên: ${row.name}`, `Chức vụ, chức danh: ${row.position || ''}`, 'Đơn vị công tác: Phòng Văn hóa - Xã hội']);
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

export function departmentBook(kpi) {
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

export function yearPersonBook(data, r0) {
  const wb = newBook();
  const head = ['Kỳ (quý)', 'Tổng điểm theo dõi, đánh giá', 'Ghi chú (kỳ không đánh giá và lý do)'];
  const ws = addSheet(wb, 'Mẫu 02', [22, 26, 48], { landscape: false });
  let r = header(ws, 3, { title: 'PHIẾU XẾP LOẠI CHẤT LƯỢNG CÔNG CHỨC', subtitle: `Năm ${data.year}`, form: 'Mẫu số 02' });
  r = infoLines(ws, 3, r, [`Họ và tên: ${r0.name}`, `Chức vụ, chức danh: ${r0.position || ''}`, 'Đơn vị công tác: Phòng Văn hóa - Xã hội']);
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

export function yearSummaryBook(data) {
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

export function orgBook({ year, criteria, totals, doc }) {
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

export async function sendBook(res, wb, fileName) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileSafe(fileName)}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

export { LEVEL_LABELS };
