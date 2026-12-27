/**
 * Tiêu chí đánh giá chung đối với công chức (tối đa 30 điểm) và bảng mức trừ điểm:
 * Phụ lục I kèm theo Quyết định phê duyệt tiêu chí của Chủ tịch UBND xã Lộc Quang (khung theo QĐ 2935/QĐ-UBND của UBND TP Đồng Nai).
 *
 * Nguyên tắc: mỗi tiêu chí được chấm từ điểm tối đa và chỉ trừ điểm khi có minh chứng (văn bản nhắc nhở, biên bản,
 * kết luận, phản ánh đã được xác minh). Điểm mỗi tiêu chí không thấp hơn 0. Nhiều hành vi cùng tiêu chí thì cộng dồn,
 * tối đa bằng điểm của tiêu chí. Không trừ điểm tiêu chí chung đối với sai sót đã bị trừ ở tiêu chí kết quả nhiệm vụ.
 */

export const GENERAL_CRITERIA = [
  {
    code: '1',
    title: 'Phẩm chất chính trị, phẩm chất đạo đức, văn hóa thực thi công vụ và ý thức kỷ luật, kỷ cương trong thực thi công vụ',
    max: 10,
    children: [
      {
        code: '1.1',
        title: 'Phẩm chất chính trị, phẩm chất đạo đức, văn hóa thực thi công vụ',
        max: 5,
        hint: 'Chấp hành đường lối, chủ trương của Đảng, pháp luật của Nhà nước; giữ gìn đạo đức, lối sống; không tham nhũng, tiêu cực; đoàn kết; văn hóa công vụ; tự phê bình, tự sửa.',
      },
      {
        code: '1.2',
        title: 'Ý thức kỷ luật, kỷ cương trong thực thi công vụ',
        max: 5,
        hint: 'Chấp hành phân công; thực hiện quy định, quy chế, nội quy; kê khai tài sản, thu nhập; báo cáo trung thực, chính xác.',
      },
    ],
  },
  {
    code: '2',
    title:
      'Năng lực chuyên môn, nghiệp vụ; khả năng đáp ứng yêu cầu nhiệm vụ; tinh thần trách nhiệm; thái độ phục vụ Nhân dân, doanh nghiệp và khả năng phối hợp',
    max: 10,
    children: [
      {
        code: '2.1',
        title: 'Năng lực chuyên môn, nghiệp vụ theo yêu cầu của vị trí việc làm',
        max: 2.5,
        hint: 'Nắm vững pháp luật, quy trình nghiệp vụ của lĩnh vực; thường xuyên cập nhật kiến thức; sử dụng thành thạo công nghệ thông tin.',
      },
      {
        code: '2.2',
        title: 'Khả năng đáp ứng yêu cầu thực hiện nhiệm vụ thường xuyên, đột xuất',
        max: 2.5,
        hint: 'Duy trì ổn định chất lượng nhiệm vụ thường xuyên; chủ động xử lý kịp thời nhiệm vụ đột xuất, phát sinh.',
      },
      {
        code: '2.3',
        title: 'Tinh thần trách nhiệm trong thực thi công vụ',
        max: 2.5,
        hint: 'Chủ động nghiên cứu, đề xuất, tham mưu; cầu thị, kịp thời điều chỉnh cách làm phù hợp yêu cầu mới.',
      },
      {
        code: '2.4',
        title: 'Thái độ phục vụ Nhân dân, doanh nghiệp và khả năng phối hợp với đồng nghiệp',
        max: 2.5,
        hint: 'Chuyên nghiệp, rõ ràng, minh bạch khi giải quyết công việc của người dân, doanh nghiệp; phối hợp hiệu quả.',
      },
    ],
  },
  {
    code: '3',
    title: 'Năng lực đổi mới, sáng tạo, dám nghĩ, dám làm, dám chịu trách nhiệm vì lợi ích chung',
    max: 10,
    children: [
      {
        code: '3.1',
        title: 'Có sản phẩm, giải pháp sáng tạo đem lại giá trị, hiệu quả thiết thực đối với kết quả thực hiện nhiệm vụ của cơ quan, đơn vị',
        max: 2.5,
      },
      {
        code: '3.2',
        title: 'Sẵn sàng tham gia nhiệm vụ chính trị quan trọng, nhiệm vụ đột xuất, phức tạp hoặc trong điều kiện khó khăn',
        max: 2.5,
      },
      {
        code: '3.3',
        title: 'Có tinh thần chịu trách nhiệm trước kết quả công việc; chủ động nhận trách nhiệm khi có sai sót và có biện pháp khắc phục cụ thể',
        max: 2.5,
      },
      {
        code: '3.4',
        title: 'Chủ động đưa ra quyết định trong phạm vi thẩm quyền, không né tránh; tiên phong trong thực hiện nhiệm vụ mới',
        max: 2.5,
      },
    ],
  },
];

export const LEAF_CRITERIA = GENERAL_CRITERIA.flatMap((g) => g.children.map((c) => ({ ...c, group: g.code })));
export const LEAF_CODES = LEAF_CRITERIA.map((c) => c.code);
const LEAF_MAX = Object.fromEntries(LEAF_CRITERIA.map((c) => [c.code, c.max]));

/**
 * Bảng mức trừ (Phụ lục I, mục B.2). `criteria`: các tiêu chí được chọn để trừ; `perTime`: điểm trừ mỗi lần;
 * `zeroCriterion`: đưa tiêu chí được chọn về 0; `zeroGroup`: đưa cả nhóm tiêu chí 1 về 0.
 * `discipline`: bị kỷ luật trong kỳ, kéo theo xếp loại năm "Không hoàn thành nhiệm vụ".
 */
export const DEDUCTION_RULES = [
  {
    key: 'vi_pham_dao_duc',
    criteria: ['1.1'],
    perTime: 1,
    label: 'Vi phạm phẩm chất, đạo đức, văn hóa công vụ bị nhắc nhở bằng văn bản hoặc phê bình có ghi biên bản; phản ánh về thái độ, ứng xử đã được xác minh đúng',
  },
  {
    key: 'ky_luat_khien_trach',
    criteria: ['1.1', '1.2'],
    zeroCriterion: true,
    discipline: true,
    label: 'Bị kỷ luật khiển trách trong kỳ đánh giá (trừ hết điểm tiêu chí có liên quan)',
  },
  {
    key: 'ky_luat_canh_cao',
    criteria: ['1.1'],
    zeroGroup: true,
    discipline: true,
    label: 'Bị kỷ luật cảnh cáo trở lên trong kỳ đánh giá (0 điểm nhóm tiêu chí 1)',
  },
  {
    key: 'noi_quy',
    criteria: ['1.2'],
    perTime: 0.5,
    label: 'Không chấp hành sự phân công; vi phạm nội quy, quy chế cơ quan (thời gian làm việc, hội họp…) có biên bản hoặc văn bản nhắc nhở',
  },
  {
    key: 'khong_trung_thuc',
    criteria: ['1.2'],
    perTime: 2,
    label: 'Báo cáo, cung cấp thông tin không trung thực, không chính xác đã được xác minh; không kê khai tài sản, thu nhập đúng hạn',
  },
  {
    key: 'nhac_nho_nang_luc',
    criteria: ['2.1', '2.2', '2.3'],
    perTime: 0.5,
    label: 'Bị nhắc nhở bằng văn bản về năng lực, tinh thần trách nhiệm (không trùng sai sót đã trừ ở tiêu chí kết quả)',
  },
  {
    key: 'phan_anh_phuc_vu',
    criteria: ['2.4'],
    perTime: 0.5,
    label: 'Phản ánh của người dân, doanh nghiệp về thái độ phục vụ hoặc của cơ quan, đơn vị về phối hợp đã được xác minh đúng',
  },
  {
    key: 'khong_de_xuat',
    criteria: ['3.1'],
    perTime: 1.25,
    label: 'Được giao nghiên cứu, đề xuất giải pháp, cải tiến nhưng không thực hiện hoặc không đạt yêu cầu, có văn bản nhắc nhở',
  },
  {
    key: 'ne_tranh_dot_xuat',
    criteria: ['3.2'],
    perTime: 2.5,
    label: 'Từ chối hoặc né tránh nhiệm vụ đột xuất, phức tạp được phân công không có lý do chính đáng',
  },
  {
    key: 'day_trach_nhiem',
    criteria: ['3.3', '3.4'],
    perTime: 1.25,
    label: 'Né tránh, đùn đẩy trách nhiệm; không nhận trách nhiệm hoặc không khắc phục sai sót sau khi được chỉ ra',
  },
];
export const DEDUCTION_RULE_MAP = Object.fromEntries(DEDUCTION_RULES.map((r) => [r.key, r]));

const round2 = (n) => Math.round(n * 100) / 100;

/** Điểm mức trừ của một dòng (chưa giới hạn theo điểm tiêu chí). */
export function deductionPoints(d) {
  const rule = DEDUCTION_RULE_MAP[d.rule];
  if (!rule) return 0;
  if (rule.zeroGroup) return LEAF_MAX['1.1'] + LEAF_MAX['1.2'];
  if (rule.zeroCriterion) return LEAF_MAX[d.criterion] ?? 0;
  return rule.perTime * (d.times ?? 1);
}

/**
 * Điểm tiêu chí chung chính thức từ danh sách mức trừ.
 * @returns { scores: { '1.1': 5, … }, groups: { '1': 10, … }, total, discipline }
 */
export function computeGeneral(deductions = []) {
  const minus = Object.fromEntries(LEAF_CODES.map((c) => [c, 0]));
  let discipline = false;
  for (const d of deductions) {
    const rule = DEDUCTION_RULE_MAP[d.rule];
    if (!rule) continue;
    if (rule.discipline) discipline = true;
    if (rule.zeroGroup) {
      minus['1.1'] = LEAF_MAX['1.1'];
      minus['1.2'] = LEAF_MAX['1.2'];
    } else if (LEAF_MAX[d.criterion] != null) {
      minus[d.criterion] += rule.zeroCriterion ? LEAF_MAX[d.criterion] : rule.perTime * (d.times ?? 1);
    }
  }
  const scores = Object.fromEntries(LEAF_CODES.map((c) => [c, round2(Math.max(0, LEAF_MAX[c] - minus[c]))]));
  const groups = Object.fromEntries(
    GENERAL_CRITERIA.map((g) => [g.code, round2(g.children.reduce((s, c) => s + scores[c.code], 0))]),
  );
  const total = round2(Object.values(groups).reduce((s, v) => s + v, 0));
  return { scores, groups, total, discipline };
}

/** Kiểm tra một dòng mức trừ: hành vi có trong bảng và tiêu chí được chọn phù hợp với hành vi. */
export function validateDeduction(d) {
  const rule = Object.hasOwn(DEDUCTION_RULE_MAP, d.rule) ? DEDUCTION_RULE_MAP[d.rule] : null;
  if (!rule) return 'Hành vi trừ điểm không có trong bảng mức trừ.';
  if (!rule.criteria.includes(d.criterion)) return `Hành vi này chỉ trừ ở tiêu chí ${rule.criteria.join(', ')}.`;
  return null;
}

/** Tổng điểm tự chấm (bỏ qua ô trống; mỗi tiêu chí không vượt điểm tối đa). */
export function selfTotal(scores = {}) {
  let any = false;
  let sum = 0;
  for (const c of LEAF_CODES) {
    const v = Number(scores[c]);
    if (scores[c] == null || scores[c] === '' || !Number.isFinite(v)) continue;
    any = true;
    sum += Math.min(LEAF_MAX[c], Math.max(0, v));
  }
  return any ? round2(sum) : null;
}
