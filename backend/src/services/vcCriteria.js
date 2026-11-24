/**
 * Tiêu chí đánh giá, xếp loại chất lượng viên chức và tập thể đơn vị sự nghiệp, theo Quy chế đánh giá của
 * Trung tâm Dịch vụ tổng hợp xã Lộc Quang (căn cứ NĐ 233/2026/NĐ-CP): Phụ lục I (tập thể), II (viên chức quản lý),
 * III (viên chức không giữ chức vụ quản lý và người làm việc theo hợp đồng lao động).
 *
 * Mỗi tiêu chí lá: { code, title, max, hint?, auto? }. `auto` là mã công thức tự tính từ dữ liệu công việc trong năm
 * (xem vienchuc.js); tiêu chí không có `auto` do người được đánh giá tự chấm và cấp có thẩm quyền chấm lại.
 */

const leaf = (code, title, max, extra = {}) => ({ code, title, max, ...extra });
const group = (code, title, children) => ({ code, title, max: children.reduce((s, c) => s + c.max, 0), children });

// Phần I – Tiêu chí chung (30 điểm), giống nhau ở Phụ lục II và III.
const GENERAL = group('I', 'TIÊU CHÍ CHUNG', [
  group('I.1', 'Về phẩm chất chính trị, phẩm chất đạo đức và ý thức kỷ luật, kỷ cương trong thực thi nhiệm vụ', [
    leaf('I.1.a', 'Chấp hành đường lối, chủ trương của Đảng, chính sách, pháp luật của Nhà nước và quy định của cơ quan, tổ chức, đơn vị', 1),
    leaf('I.1.b', 'Có lập trường chính trị vững vàng; giữ gìn phẩm chất đạo đức, lối sống lành mạnh; không có biểu hiện suy thoái', 1),
    leaf('I.1.c', 'Thực hiện đúng chuẩn mực đạo đức nghề nghiệp; trung thực, khách quan, công bằng trong thực hiện nhiệm vụ chuyên môn', 1),
    leaf('I.1.d', 'Không tham nhũng, tiêu cực, lãng phí; không lợi dụng vị trí công tác để vụ lợi', 1),
    leaf('I.1.đ', 'Có tinh thần đoàn kết, hợp tác; tích cực tham gia hoạt động tập thể, xây dựng môi trường làm việc chuyên nghiệp', 1),
    leaf('I.1.e', 'Có tinh thần tự phê bình và phê bình; chủ động nhận diện hạn chế, khuyết điểm và có biện pháp khắc phục', 1),
    leaf('I.1.g', 'Chấp hành sự phân công của tổ chức; thực hiện đầy đủ chức trách, nhiệm vụ được giao', 1),
    leaf('I.1.h', 'Thực hiện các quy định, quy chế, nội quy của cơ quan, đơn vị; phát huy trách nhiệm cá nhân trong xây dựng tập thể', 1),
    leaf('I.1.i', 'Thực hiện việc kê khai và công khai tài sản, thu nhập theo quy định', 1),
    leaf('I.1.k', 'Báo cáo đầy đủ, trung thực, cung cấp thông tin chính xác, khách quan với cấp trên khi được yêu cầu', 1),
  ]),
  group('I.2', 'Năng lực chuyên môn, nghiệp vụ; tinh thần trách nhiệm; thái độ phục vụ Nhân dân, doanh nghiệp; khả năng phối hợp', [
    group('I.2.1', 'Năng lực chuyên môn, nghiệp vụ theo yêu cầu của vị trí việc làm', [
      leaf('I.2.1.a', 'Có kiến thức chuyên sâu, toàn diện về lĩnh vực được phân công; hiểu biết đầy đủ quy định pháp luật, quy trình nghiệp vụ', 2),
      leaf('I.2.1.b', 'Thường xuyên cập nhật kiến thức mới; có khả năng nghiên cứu, phân tích, tổng hợp và vận dụng sáng tạo vào công việc', 2),
      leaf('I.2.1.c', 'Có kỹ năng xử lý công việc độc lập, làm việc nhóm hiệu quả; sử dụng thành thạo công nghệ thông tin', 2),
    ]),
    group('I.2.2', 'Khả năng đáp ứng yêu cầu thực thi nhiệm vụ được giao thường xuyên, đột xuất', [
      leaf('I.2.2.a', 'Nhiệm vụ thường xuyên: vận dụng thành thạo chuyên môn, xử lý công việc theo kế hoạch định kỳ; duy trì ổn định chất lượng', 2),
      leaf('I.2.2.b', 'Nhiệm vụ đột xuất: chủ động đề xuất giải pháp, thực hiện hiệu quả công việc phát sinh; phản ứng nhanh, chính xác', 2),
    ]),
    group('I.2.3', 'Tinh thần trách nhiệm trong thực hiện nhiệm vụ', [
      leaf('I.2.3.a', 'Có trách nhiệm trong nghiên cứu, đề xuất, tham mưu; chủ động tiếp cận thông tin, kịp thời điều chỉnh cách làm', 2),
      leaf('I.2.3.b', 'Tích cực cập nhật, ứng dụng kiến thức, công nghệ mới; cầu thị, phối hợp tốt trong hoạt động chuyên môn', 2),
    ]),
    group('I.2.4', 'Thái độ phục vụ, khả năng phối hợp với đồng nghiệp', [
      leaf('I.2.4.a', 'Thái độ chuẩn mực, chuyên nghiệp trong cung cấp dịch vụ sự nghiệp công; công bằng, minh bạch, đúng quy định', 1),
      leaf('I.2.4.b', 'Có tinh thần hợp tác, phối hợp với đồng nghiệp và các đơn vị có liên quan', 1),
    ]),
  ]),
  group('I.3', 'Năng lực đổi mới, sáng tạo; dám nghĩ, dám làm, dám chịu trách nhiệm vì lợi ích chung', [
    leaf('I.3.a', 'Có sản phẩm, giải pháp đột phá, sáng tạo đem lại giá trị, hiệu quả thiết thực cho đơn vị', 1),
    leaf('I.3.b', 'Có tinh thần chịu trách nhiệm trước kết quả công việc; chủ động nhận trách nhiệm và khắc phục khi có sai sót', 2),
    leaf('I.3.c', 'Chủ động đưa ra quyết định trong phạm vi thẩm quyền, không né tránh; tiên phong trong nhiệm vụ mới', 1),
  ]),
]);

// Phụ lục III – Phần II: viên chức không giữ chức vụ quản lý, người làm việc theo hợp đồng lao động (70 điểm).
const STAFF_RESULT = group('II', 'TIÊU CHÍ VỀ KẾT QUẢ THỰC HIỆN NHIỆM VỤ', [
  group('II.1', 'Nhóm tiêu chí về số lượng nhiệm vụ được giao', [
    leaf('II.1.a', 'Mức độ hoàn thành số lượng nhiệm vụ thường xuyên theo chức năng, nhiệm vụ và vị trí việc làm được giao', 10, { auto: 'plannedDone' }),
    leaf('II.1.b', 'Mức độ hoàn thành nhiệm vụ phát sinh/bổ sung, nhiệm vụ đột xuất hoặc nhiệm vụ kiêm nhiệm', 5, { auto: 'urgentDone' }),
    leaf('II.1.c', 'Mức độ hoàn thành đầy đủ, đúng yêu cầu các sản phẩm, hồ sơ, báo cáo, tài liệu được giao', 5, { auto: 'quantityDone' }),
    leaf('II.1.d', 'Mức độ thực hiện đầy đủ các phần việc thuộc trách nhiệm cá nhân trong nhiệm vụ phối hợp', 3, { auto: 'coordDone' }),
    leaf('II.1.đ', 'Mức độ tham gia các phong trào tập thể và hoạt động ngoài giờ do cơ quan, đơn vị và cấp trên phát động', 2),
  ]),
  group('II.2', 'Nhóm tiêu chí về chất lượng, hiệu quả thực hiện nhiệm vụ', [
    leaf('II.2.a', 'Mức độ chính xác, đầy đủ về nội dung kết quả công việc; chấp hành quy định, quy trình chuyên môn', 8, { auto: 'quality' }),
    leaf('II.2.b', 'Mức độ đáp ứng mục đích, yêu cầu và khả năng sử dụng thực tế của sản phẩm (có phải chỉnh sửa nhiều lần không)', 8, { auto: 'noRework' }),
    leaf('II.2.c', 'Hiệu quả giải quyết công việc, khả năng xử lý vấn đề phát sinh, kết quả công việc kiêm nhiệm', 6),
    leaf('II.2.d', 'Mức độ đóng góp vào kết quả thực hiện nhiệm vụ của đơn vị', 3),
    leaf('II.2.đ', 'Mức độ đóng góp vào kết quả các phong trào tập thể và hoạt động ngoài giờ', 2),
    leaf('II.2.e', 'Việc lập, quản lý, cập nhật và lưu trữ hồ sơ, dữ liệu, tài liệu minh chứng kết quả thực hiện nhiệm vụ', 3),
  ]),
  group('II.3', 'Nhóm tiêu chí về tiến độ thực hiện nhiệm vụ', [
    leaf('II.3.a', 'Hoàn thành nhiệm vụ, sản phẩm đúng thời hạn được giao', 8, { auto: 'plannedOnTime' }),
    leaf('II.3.b', 'Chủ động trong quá trình thực hiện; kịp thời báo cáo khó khăn, vướng mắc và đề xuất biện pháp xử lý', 3),
    leaf('II.3.c', 'Kịp thời thực hiện nhiệm vụ đột xuất, nhiệm vụ cần xử lý khẩn cấp', 4, { auto: 'urgentOnTime' }),
  ]),
]);

// Phụ lục II – Phần II: viên chức giữ chức vụ lãnh đạo, quản lý (70 điểm).
const LEADER_RESULT = group('II', 'TIÊU CHÍ VỀ KẾT QUẢ THỰC HIỆN NHIỆM VỤ', [
  group('II.1', 'Tiêu chí về số lượng kết quả, sản phẩm, công việc được giao', [
    leaf('II.1.a', 'Mức độ hoàn thành số lượng nhiệm vụ, công việc thường xuyên được giao trực tiếp', 5, { auto: 'plannedDone' }),
    leaf('II.1.b', 'Mức độ hoàn thành số lượng nhiệm vụ theo chương trình, kế hoạch công tác thuộc trách nhiệm cá nhân', 5, { auto: 'plannedDone' }),
    leaf('II.1.c', 'Mức độ hoàn thành số lượng nhiệm vụ phát sinh, nhiệm vụ đột xuất', 3, { auto: 'urgentDone' }),
    leaf('II.1.d', 'Mức độ hoàn thành đầy đủ, đúng yêu cầu các sản phẩm, hồ sơ, báo cáo, tài liệu được giao', 2, { auto: 'quantityDone' }),
  ]),
  group('II.2', 'Tiêu chí về chất lượng kết quả, sản phẩm, công việc được giao', [
    leaf('II.2.a', 'Mức độ chính xác, đầy đủ về nội dung và đáp ứng yêu cầu chuyên môn của sản phẩm do cá nhân thực hiện', 4, { auto: 'quality' }),
    leaf('II.2.b', 'Mức độ đáp ứng mục tiêu, yêu cầu và khả năng sử dụng thực tế của sản phẩm', 4),
    leaf('II.2.c', 'Hiệu quả thực tế của kết quả công việc được giao', 3),
    leaf('II.2.d', 'Mức độ tuân thủ quy định pháp luật, quy trình chuyên môn, quy chế và yêu cầu nghiệp vụ', 2),
    leaf('II.2.đ', 'Việc lập, quản lý, cập nhật và lưu trữ hồ sơ, dữ liệu, tài liệu minh chứng', 2),
  ]),
  group('II.3', 'Tiêu chí về tiến độ thực hiện nhiệm vụ', [
    leaf('II.3.a', 'Mức độ bảo đảm thời hạn hoàn thành nhiệm vụ thường xuyên và theo kế hoạch được giao trực tiếp', 6, { auto: 'plannedOnTime' }),
    leaf('II.3.b', 'Mức độ bảo đảm thời hạn đối với nhiệm vụ phát sinh, đột xuất được giao trực tiếp', 3, { auto: 'urgentOnTime' }),
    leaf('II.3.c', 'Chủ động theo dõi tiến độ, kịp thời báo cáo khó khăn, vướng mắc và đề xuất giải pháp', 1),
  ]),
  group('II.4', 'Tiêu chí về kết quả hoạt động của đơn vị thuộc phạm vi quản lý hoặc lĩnh vực được giao phụ trách', [
    leaf('II.4.a', 'Mức độ hoàn thành mục tiêu, chỉ tiêu, nhiệm vụ của đơn vị hoặc lĩnh vực được giao quản lý, phụ trách', 5, { auto: 'unitDone' }),
    leaf('II.4.b', 'Chất lượng, hiệu quả hoạt động và kết quả giải quyết công việc thuộc phạm vi quản lý, phụ trách', 5, { auto: 'unitQuality' }),
    leaf('II.4.c', 'Kết quả thực hiện nhiệm vụ đột xuất, xử lý vấn đề phát sinh thuộc lĩnh vực phụ trách', 2, { auto: 'unitUrgentDone' }),
  ]),
  group('II.5', 'Tiêu chí về khả năng tổ chức, triển khai thực hiện nhiệm vụ', [
    leaf('II.5.a', 'Xây dựng kế hoạch, xác định nhiệm vụ trọng tâm, phân công rõ người, rõ việc, rõ thời hạn và trách nhiệm', 3),
    leaf('II.5.b', 'Theo dõi, kiểm tra, đôn đốc và phối hợp; kịp thời phát hiện, tháo gỡ khó khăn, vướng mắc', 3),
    leaf('II.5.c', 'Xử lý tình huống, đề xuất giải pháp và tổ chức thực hiện trong phạm vi thẩm quyền', 2),
    leaf('II.5.d', 'Quản lý, sử dụng nhân lực, thời gian, kinh phí, tài sản và các nguồn lực được giao đúng quy định, hiệu quả', 2),
  ]),
  group('II.6', 'Tiêu chí về năng lực tập hợp, đoàn kết viên chức, người lao động thuộc thẩm quyền quản lý', [
    leaf('II.6.a', 'Phối hợp, phát huy trách nhiệm và tạo sự đồng thuận trong thực hiện nhiệm vụ của tập thể', 3),
    leaf('II.6.b', 'Lắng nghe, trao đổi, xử lý bất đồng và giải quyết vướng mắc trong quan hệ công tác', 3),
    leaf('II.6.c', 'Đối xử công bằng, hỗ trợ và tạo điều kiện để viên chức, người lao động hoàn thành nhiệm vụ', 2),
  ]),
]);

// Phụ lục I – Tập thể đơn vị (100 điểm). Điểm cột "tự chấm" và "do cơ quan, đơn vị đánh giá".
export const VC_ORG_CRITERIA = [
  group('I', 'TIÊU CHÍ CHUNG', [
    group('I.1', 'Chấp hành chủ trương, chính sách, pháp luật và năng lực xây dựng, tổ chức thực hiện kế hoạch phát triển đơn vị', [
      leaf('I.1.a', 'Việc chấp hành đường lối, chủ trương của Đảng, chính sách, pháp luật của Nhà nước', 3),
      leaf('I.1.b', 'Thực hiện sự chỉ đạo, điều hành của cấp trên (tiếp nhận, phân công, thực hiện, báo cáo đúng thời hạn)', 2),
      leaf('I.1.c', 'Khả năng xây dựng và tổ chức thực hiện kế hoạch công tác, kế hoạch phát triển của đơn vị', 3),
      leaf('I.1.d', 'Năng lực nhận diện, dự báo, chủ động thích ứng với thay đổi và đề xuất biện pháp thích ứng', 2),
    ]),
    group('I.2', 'Hiệu quả quản lý tổ chức bộ máy, viên chức và xây dựng môi trường làm việc, đoàn kết nội bộ', [
      leaf('I.2.a', 'Hiệu quả quản lý tổ chức bộ máy và viên chức theo vị trí việc làm', 3),
      leaf('I.2.b', 'Xây dựng môi trường làm việc chuyên nghiệp, hiện đại, minh bạch, tạo điều kiện cho viên chức phát huy năng lực', 3),
      leaf('I.2.c', 'Hiệu quả phối hợp công tác và xây dựng đoàn kết nội bộ', 2),
      leaf('I.2.d', 'Mức độ chấp hành kỷ luật, kỷ cương', 2),
    ]),
    group('I.3', 'Hiệu quả cải cách hành chính, chuyển đổi số và cải tiến quy trình, khắc phục hạn chế', [
      leaf('I.3.a', 'Kết quả thực hiện giải pháp cải cách hành chính, ứng dụng công nghệ thông tin, chuyển đổi số', 4),
      leaf('I.3.b', 'Mức độ thường xuyên rà soát, cải tiến quy chế làm việc, quy trình nội bộ', 3),
      leaf('I.3.c', 'Xây dựng và thực hiện biện pháp khắc phục tồn tại, hạn chế đã được chỉ ra qua kiểm tra, thanh tra, kiểm toán', 3),
    ]),
  ]),
  group('II', 'TIÊU CHÍ VỀ KẾT QUẢ THỰC HIỆN NHIỆM VỤ', [
    group('II.1', 'Nhóm tiêu chí về kết quả thực hiện chức năng, nhiệm vụ được giao', [
      leaf('II.1.a', 'Mức độ hoàn thành mục tiêu, nhiệm vụ theo chương trình, kế hoạch công tác hằng năm', 18, { hint: 'Không có nhiệm vụ đột xuất thì mục này tối đa 25 điểm.' }),
      leaf('II.1.b', 'Mức độ tiếp nhận, tổ chức thực hiện và hoàn thành nhiệm vụ đột xuất, phát sinh ngoài kế hoạch', 7),
    ]),
    group('II.2', 'Nhóm tiêu chí về chất lượng sản phẩm, dịch vụ', [
      leaf('II.2.a', 'Mức độ đáp ứng yêu cầu về chất lượng sản phẩm, dịch vụ do đơn vị cung cấp', 7),
      leaf('II.2.b', 'Mức độ hài lòng của cơ quan, tổ chức, cá nhân thụ hưởng sản phẩm, dịch vụ', 7),
      leaf('II.2.c', 'Mức độ cải thiện chất lượng sản phẩm, dịch vụ', 6),
    ]),
    group('II.3', 'Nhóm tiêu chí về hiệu quả sử dụng nguồn lực', [
      leaf('II.3.a', 'Hiệu quả quản lý, sử dụng ngân sách nhà nước và nguồn lực hợp pháp khác', 5),
      leaf('II.3.b', 'Hiệu quả sử dụng cơ sở vật chất, trang thiết bị', 5),
      leaf('II.3.c', 'Hiệu quả sử dụng nguồn nhân lực', 5),
    ]),
    group('II.4', 'Nhóm tiêu chí về đổi mới và phát triển', [
      leaf('II.4.a', 'Kết quả cải cách thủ tục hành chính, đổi mới hoạt động, nâng cao chất lượng cung cấp sản phẩm, dịch vụ', 4),
      leaf('II.4.b', 'Ứng dụng công nghệ thông tin, chuyển đổi số, cải tiến quy trình chuyên môn, nghiệp vụ', 3),
      leaf('II.4.c', 'Sáng kiến, giải pháp đổi mới quản lý hoặc chuyên môn được áp dụng, mang lại hiệu quả', 3),
    ]),
  ]),
];

export const VC_STAFF_CRITERIA = [GENERAL, STAFF_RESULT];
export const VC_LEADER_CRITERIA = [GENERAL, LEADER_RESULT];

export function leaves(tree) {
  const out = [];
  const walk = (n) => (n.children ? n.children.forEach(walk) : out.push(n));
  tree.forEach(walk);
  return out;
}

/** Cây tiêu chí kèm danh sách mã các tiêu chí lá thuộc mỗi nhóm (để cộng điểm). */
export function groupsOf(tree) {
  const out = [];
  const walk = (n) => {
    if (!n.children) return [n.code];
    const codes = n.children.flatMap(walk);
    out.push({ code: n.code, codes });
    return codes;
  };
  tree.forEach(walk);
  return out;
}
