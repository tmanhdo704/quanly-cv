/**
 * Đọc danh mục sản phẩm/công việc từ các dòng Excel đã chuẩn hoá.
 * Hàm thuần (không đụng DB, không đọc file) để kiểm thử được.
 */

// Lỗi gõ rõ ràng trong file gốc. Chỉ sửa đúng các trường hợp này, không đoán tên khác.
export const PERFORMER_ALIASES = {
  'Phạm Quôc Chiến': 'Phạm Quốc Chiến',
  'Lăm Và': 'Lâm Và',
};

// Gợi ý độ khó khi giao việc từ danh mục. Người giao luôn sửa được.
export const SUGGESTED_DIFFICULTY = { N1: 'de', N2: 'trung_binh', N3: 'kho', N4: 'kho', N5: 'kho' };

const ROMAN = /^[IVXLC]+$/;

// Các mức "Định lượng thời gian" chuẩn và thời gian trung bình (phút),
// theo sheet "Tiêu chí phân tích CV(CT)" của file danh mục.
export const TIME_RANGES = [
  ['Dưới 5ph', 5],
  ['Từ 5 ph đến dưới 15ph', 10],
  ['Từ 15ph đến dưới 25 ph', 20],
  ['Từ 25ph đến dưới 45 ph', 35],
  ['Từ 45 ph đến dưới 75 ph ( 0,75 - 1,25 giờ)', 60],
  ['Từ 75ph đến dưới 105 ph ( 1,25 - 1,75 giờ)', 90],
  ['Từ 105ph đến dưới 135 ph ( 1,75 - 2,25 giờ)', 120],
  ['Từ 135ph đến dưới 240 ph ( 2,25 - 4 giờ)', 187.5],
  ['Từ 240ph đến dưới 480ph ( 4 - 8 giờ)', 360],
  ['Từ 480ph đến dưới 960ph ( 1 - 2 ngày)', 720],
  ['Từ 960ph đến dưới 1440ph ( 2 - 3 ngày)', 1200],
  ['Từ 1440 ph đến dưới 1920 ph ( 3 - 4 ngày)', 1680],
  ['Từ 1920 ph đến dưới 2400 ph ( 4 - 5 ngày)', 2160],
  ['Từ 2400 ph trở lên ( từ 5 ngày trở lên)', 2400],
];
export const TIME_RANGE_MINUTES = new Map(TIME_RANGES);

export const buildSearchText = (it) =>
  foldVietnamese([it.section, it.task, it.detail, it.output, it.performer].filter(Boolean).join(' '));

/** Chữ thường, bỏ dấu tiếng Việt, gộp khoảng trắng: để tìm "bao cao" ra "Báo cáo". */
export function foldVietnamese(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitPerformers(raw) {
  return String(raw ?? '')
    .split(/[,;]/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s && !/\d/.test(s)) // bỏ các ghi chú kiểu "08 CC, 02 HĐNĐ173"
    .map((s) => PERFORMER_ALIASES[s] ?? s);
}

/**
 * @param rows [{ row, stt, task, detail, output, frequency, performer, complexity, timeRange, minutes }]
 *             (chuỗi đã trim; minutes là số hoặc null)
 * @param timeTable Map "định lượng thời gian" -> số phút trung bình (từ sheet tiêu chí)
 * @returns { items, skipped: [{ row, reason }], sections: [tên lĩnh vực] }
 */
export function parseCatalogRows(rows, timeTable = new Map()) {
  let section = '';
  let task = '';
  const items = [];
  const skipped = [];
  const sections = [];

  for (const r of rows) {
    const hasContent = Boolean(r.detail || r.output);
    if (!r.stt && !r.task && !hasContent) continue;

    // Dòng tiêu đề: STT là số La Mã (lĩnh vực) hoặc một chữ cái (nhóm lớn), không có nội dung công việc.
    if (!hasContent && r.stt && (ROMAN.test(r.stt) || /^[A-Z]$/.test(r.stt))) {
      section = r.task;
      task = '';
      continue;
    }

    // Ô "Nhiệm vụ" bị gộp cho nhiều dòng: dòng trống dùng lại nhiệm vụ phía trên.
    if (r.task) task = r.task;
    if (!hasContent) {
      skipped.push({
        row: r.row,
        reason: r.task ? `tiêu đề nhiệm vụ "${r.task}" (dùng cho các dòng bên dưới)` : 'dòng trống, chỉ có STT',
      });
      continue;
    }

    const complexity = /^N[1-5]$/.test(r.complexity ?? '') ? r.complexity : null;
    items.push({
      section,
      task,
      detail: r.detail,
      output: r.output,
      frequency: r.frequency,
      performer: r.performer,
      performerNames: splitPerformers(r.performer),
      complexity,
      timeRange: r.timeRange,
      minutes: timeTable.get(r.timeRange) ?? r.minutes ?? null,
      searchText: buildSearchText({ section, task, detail: r.detail, output: r.output, performer: r.performer }),
      source: { row: r.row, stt: r.stt },
    });
    if (section && !sections.includes(section)) sections.push(section);
  }
  return { items, skipped, sections };
}
