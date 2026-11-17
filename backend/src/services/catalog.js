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

/** Chữ thường, bỏ dấu tiếng Việt, gộp khoảng trắng: để tìm "bao cao" ra "Báo cáo". */
export function foldVietnamese(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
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
      searchText: foldVietnamese([section, task, r.detail, r.output, r.performer].join(' ')),
      source: { row: r.row, stt: r.stt },
    });
    if (section && !sections.includes(section)) sections.push(section);
  }
  return { items, skipped, sections };
}
