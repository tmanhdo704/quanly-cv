import mongoose from 'mongoose';
import { REVIEW_RESULT } from '../constants.js';

export { User } from './User.js';
export { Task } from './Task.js';

const { Schema } = mongoose;
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model });

// Cơ quan, đơn vị: mỗi tài khoản (trừ quản trị hệ thống) thuộc một đơn vị; dữ liệu công việc, danh mục, đánh giá tách theo đơn vị.
// kind: cong_chuc (đánh giá theo NĐ 335 – công thức theo quý) hoặc vien_chuc (NĐ 233 – phiếu năm theo Quy chế của đơn vị).
const unitSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, trim: true, lowercase: true, match: /^[a-z0-9_-]{2,30}$/ },
    name: { type: String, required: true, trim: true, maxlength: 200 }, // Phòng Văn hóa - Xã hội
    agency: { type: String, trim: true, maxlength: 200, default: 'UBND xã Lộc Quang' }, // cơ quan cấp trên (dòng đầu biểu mẫu)
    kind: { type: String, enum: ['cong_chuc', 'vien_chuc'], required: true },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
);
export const Unit = mongoose.model('Unit', unitSchema);

const submissionSchema = new Schema(
  {
    task: { ...ref('Task'), required: true, index: true },
    submittedBy: { ...ref('User'), required: true },
    content: { type: String, trim: true, maxlength: 20000, default: '' },
    files: [ref('StoredFile')],
    submittedAt: { type: Date, required: true },
    viewOnly: Boolean, // không phải báo cáo: người thực hiện bấm "Đã xem", xin không phải nộp sản phẩm
    // Lần trình ký trên DNIS mà tiện ích đã ghi thành báo cáo này (mã dòng lịch sử): để không ghi trùng.
    dnisActId: String,
    review: {
      result: { type: String, enum: Object.values(REVIEW_RESULT) },
      comment: { type: String, maxlength: 5000 },
      // Khi trả lại: sai sót lớn về nội dung (trừ 25% điểm chất lượng) hay chỉ chỉnh sửa nhỏ (không trừ).
      majorError: Boolean,
      by: ref('User'),
      at: Date,
      dnisActId: String, // bước trả/duyệt trên DNIS tương ứng
    },
  },
  { timestamps: true },
);
export const Submission = mongoose.model('Submission', submissionSchema);

const commentSchema = new Schema(
  {
    task: { ...ref('Task'), required: true, index: true },
    author: { ...ref('User'), required: true },
    content: { type: String, required: true, trim: true, maxlength: 5000 },
  },
  { timestamps: true },
);
commentSchema.index({ createdAt: -1 });
export const Comment = mongoose.model('Comment', commentSchema);

const storedFileSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    kind: { type: String, enum: ['van_ban_goc', 'bai_nop', 'van_ban_den'], required: true },
    // File thuộc một công việc, hoặc thuộc một văn bản đến.
    task: { ...ref('Task'), index: true },
    document: { ...ref('Document'), index: true },
    uploadedBy: { ...ref('User'), required: true },
  },
  { timestamps: true },
);
storedFileSchema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.key; // không lộ đường dẫn lưu trữ nội bộ
    return ret;
  },
});
export const StoredFile = mongoose.model('StoredFile', storedFileSchema);

// Văn bản đến (ví dụ công văn của Thành uỷ): trưởng phòng nhập rồi chia thành nhiều công việc cho từng người.
const documentSchema = new Schema(
  {
    number: { type: String, trim: true, maxlength: 100, default: '' }, // Số, ký hiệu: 125-CV/TU
    issuedDate: Date, // Ngày ban hành
    issuer: { type: String, trim: true, maxlength: 300, default: '' }, // Cơ quan ban hành
    summary: { type: String, required: true, trim: true, maxlength: 1000 }, // Trích yếu nội dung
    direction: { type: String, trim: true, maxlength: 20000, default: '' }, // Ý kiến chỉ đạo của lãnh đạo
    deadline: Date, // Hạn xử lý chung
    // Thông tin sổ văn bản đến (dán từ DNIS – VNPT iOffice của tỉnh).
    arrivalNumber: { type: String, trim: true, maxlength: 50, default: '' }, // Số đến
    receivedDate: Date, // Ngày đến
    handler: { type: String, trim: true, maxlength: 300, default: '' }, // XLC (người xử lý chính) ghi trên DNIS
    source: { type: String, enum: ['dnis', null], default: undefined },
    // Mã văn bản đến trên DNIS (dòng <tr id="vb_<mã>">, ô #txt_id ở màn hình Chuyển xử lý): để nút "Điền theo Rõ Việc" tìm đúng văn bản.
    dnisId: { type: String, trim: true, maxlength: 30 },
    // Lần tiện ích DNIS đọc lịch sử xử lý gần nhất; ghi chú khi chưa tự tạo được việc (vd chưa rõ ai xử lý chính).
    dnisFrom: { type: String, maxlength: 100 }, // tài khoản DNIS đã gửi văn bản này sang
    // Bảng chia việc lãnh đạo đã xem, sửa trong cửa sổ Chuyển xử lý trên DNIS: { rows: [{ title, user, role, deadline, level, catalogItem }], by, at }.
    dnisDraft: { type: Schema.Types.Mixed, select: false },
    // Ô đã tích trên DNIS lúc chuyển (lịch sử DNIS không ghi ai xử lý chính): { xlc: [tên đăng nhập], ph: [...], by, at }.
    dnisRoles: { type: Schema.Types.Mixed, select: false },
    // File đính kèm trên DNIS: chỉ ghi tên, KHÔNG lưu file (xem trên DNIS). text: đã đọc được chữ.
    dnisFiles: [new Schema({ name: { type: String, maxlength: 300 }, size: Number, text: Boolean }, { _id: false })],
    dnisFileTries: { type: Number, min: 0 }, // số lần lấy file từ DNIS chưa đủ (còn file lỗi thì lượt sau lấy tiếp); 0/không có = đủ
    dnisCheckedAt: Date,
    dnisNote: { type: String, maxlength: 500 },
    // Dự thảo soạn bằng nút "Văn bản trả lời" của văn bản này trên DNIS (mã dự thảo): gắn dự thảo với việc chắc chắn hơn.
    dnisReplies: { type: [String], default: undefined },
    // Lãnh đạo chọn "Chỉ để biết" ở cửa sổ Chuyển xử lý: chuyển trên DNIS không tạo việc, không tính KPI.
    forInfo: { type: new Schema({ by: ref('User'), at: Date }, { _id: false }), default: undefined },
    // Văn bản "Chỉ để biết" không lưu nội dung: chỉ còn mã DNIS để tiện ích không nhập lại. Lúc xoá nội dung.
    purgedAt: Date,
    dnisLeftAt: Date, // lúc thấy văn bản đã rời hộp "chờ xử lý" của lãnh đạo trên DNIS (lãnh đạo đã xử lý)
    // Chữ đọc được từ file PDF của văn bản (đọc ngay trên trình duyệt), dùng để đề xuất chia việc và tìm hạn.
    content: { type: String, maxlength: 100000, default: '' },
    files: [ref('StoredFile')],
    createdBy: { ...ref('User'), required: true },
    unit: ref('Unit'),
  },
  { timestamps: true },
);
documentSchema.index({ unit: 1, createdAt: -1 });
documentSchema.index({ dnisId: 1 }, { partialFilterExpression: { dnisId: { $type: 'string' } } });
documentSchema.index({ unit: 1, updatedAt: -1 });
export const Document = mongoose.model('Document', documentSchema);

// Dự thảo văn bản đi trên DNIS (tiện ích ở máy lãnh đạo đọc): các bước trình, trả, chuyển văn thư, ban hành → mốc của công việc đã gắn.
const draftStepSchema = new Schema(
  {
    actId: { type: String, required: true }, // mã dòng lịch sử trên DNIS: mỗi dòng chỉ ghi một lần
    action: { type: String, maxlength: 100 },
    kind: { type: String, enum: ['trinh', 'tra', 'duyet', 'ban_hanh', 'khac'] },
    byU: { type: String, maxlength: 100 },
    byName: { type: String, maxlength: 120 },
    toU: { type: [String], default: undefined }, // người nhận (Chuyển tới) trên DNIS
    toNames: { type: [String], default: undefined },
    at: Date, // giờ trên DNIS
    done: Boolean, // đã ghi vào công việc (hoặc đã xét và bỏ qua)
  },
  { _id: false },
);
const dnisDraftSchema = new Schema(
  {
    unit: { ...ref('Unit'), index: true },
    dnisId: { type: String, required: true, maxlength: 30 },
    number: { type: String, maxlength: 100, default: '' },
    summary: { type: String, maxlength: 1000, default: '' },
    authorU: { type: String, maxlength: 100 },
    authorName: { type: String, maxlength: 120 },
    author: ref('User'),
    task: ref('Task'),
    // none: chưa gắn; auto: phần mềm tự gắn (chắc chắn); confirmed: lãnh đạo gắn; ignored: không theo dõi.
    link: { type: String, enum: ['none', 'auto', 'confirmed', 'ignored'], default: 'none' },
    linkNote: { type: String, maxlength: 300 },
    steps: [draftStepSchema],
    from: ref('User'),
    firstSeenAt: Date,
    lastSeenAt: Date,
    readAt: Date,
    issuedAt: Date,
    lockedAt: Date, // đang có một lượt đồng bộ ghi dự thảo này
    goneAt: Date, // lịch sử cho thấy dự thảo đã bị xoá trên DNIS
  },
  { timestamps: true },
);
dnisDraftSchema.index({ unit: 1, dnisId: 1 }, { unique: true });
dnisDraftSchema.index({ task: 1 });
export const DnisDraft = mongoose.model('DnisDraft', dnisDraftSchema);

// Mảnh của file lớn tiện ích DNIS đang gửi lên (Vercel chỉ nhận ~4,5 MB mỗi lần gọi). Ghép xong thì xoá; gửi dở thì tự hết hạn sau 2 giờ.
const uploadPartSchema = new Schema({
  upload: { type: String, required: true },
  i: { type: Number, required: true },
  user: { ...ref('User'), required: true },
  document: { ...ref('Document'), required: true },
  data: { type: Buffer, required: true },
  createdAt: { type: Date, default: Date.now, expires: 7200 },
});
uploadPartSchema.index({ upload: 1, i: 1 }, { unique: true });
export const UploadPart = mongoose.model('UploadPart', uploadPartSchema);

// Tải file lớn từ giao diện web theo từng mảnh (Vercel chỉ nhận ~4,5 MB mỗi lần gọi). Gửi dở thì tự hết hạn sau 2 giờ.
const pendingUploadSchema = new Schema({
  user: { ...ref('User'), required: true },
  name: { type: String, required: true },
  mime: { type: String, default: 'application/octet-stream' },
  size: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now, expires: 7200 },
});
export const PendingUpload = mongoose.model('PendingUpload', pendingUploadSchema);

const uploadChunkSchema = new Schema({
  upload: { ...ref('PendingUpload'), required: true },
  i: { type: Number, required: true },
  data: { type: Buffer, required: true },
  createdAt: { type: Date, default: Date.now, expires: 7200 },
});
uploadChunkSchema.index({ upload: 1, i: 1 }, { unique: true });
export const UploadChunk = mongoose.model('UploadChunk', uploadChunkSchema);

const notificationSchema = new Schema(
  {
    user: { ...ref('User'), required: true },
    type: { type: String, required: true },
    task: ref('Task'),
    message: { type: String, required: true, maxlength: 1000 },
    read: { type: Boolean, default: false },
    // Chống gửi trùng (ví dụ cron nhắc hạn chạy lại trong cùng ngày).
    dedupeKey: { type: String },
  },
  { timestamps: true },
);
notificationSchema.index({ user: 1, read: 1, createdAt: -1 });
notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
export const Notification = mongoose.model('Notification', notificationSchema);

const kpiSnapshotSchema = new Schema(
  {
    periodType: { type: String, enum: ['month', 'quarter', 'year'], required: true },
    periodKey: { type: String, required: true },
    unit: ref('Unit'),
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    weights: { type: Schema.Types.Mixed },
    formulaVersion: Number,
    rows: { type: Schema.Types.Mixed, required: true },
    details: { type: Schema.Types.Mixed, required: true },
    quarters: { type: Schema.Types.Mixed }, // chỉ bản chốt năm: các quý đã lấy điểm
    closedBy: ref('User'),
    auto: { type: Boolean, default: false },
  },
  { timestamps: true },
);
kpiSnapshotSchema.index({ unit: 1, periodKey: 1 }, { unique: true });
export const KpiSnapshot = mongoose.model('KpiSnapshot', kpiSnapshotSchema);

// Danh mục sản phẩm/công việc nhập từ file Excel của đơn vị (sheet "2.Lập danh mục SP-CV").
const catalogItemSchema = new Schema(
  {
    section: { type: String, default: '' }, // lĩnh vực, ví dụ "CÔNG TÁC VĂN HÓA"
    task: { type: String, default: '' }, // nhiệm vụ
    detail: { type: String, default: '' }, // công việc chi tiết
    output: { type: String, default: '' }, // sản phẩm đầu ra
    frequency: { type: String, default: '' }, // tần suất, giữ nguyên chữ trong file
    performer: { type: String, default: '' }, // người thực hiện, giữ nguyên chữ trong file
    performerNames: [{ type: String }], // tách theo dấu phẩy, đã sửa lỗi gõ rõ ràng
    complexity: { type: String, enum: ['N1', 'N2', 'N3', 'N4', 'N5', null], default: null }, // nhóm sản phẩm
    points: { type: Number, default: null }, // điểm chấm theo Phụ lục III; hệ số quy đổi = điểm ÷ 5
    ref2935: { type: String, default: '' }, // STT tương ứng trong QĐ 2935/QĐ-UBND của UBND thành phố
    note: { type: String, default: '' },
    timeRange: { type: String, default: '' }, // định lượng thời gian
    minutes: { type: Number, default: null }, // thời gian tác nghiệp trung bình (phút)
    searchText: { type: String, default: '', select: false }, // chữ thường, bỏ dấu, để tìm kiếm
    // Nguồn gốc: nhập từ file Excel ban đầu (file/sheet/row) hoặc thêm trong ứng dụng (inApp).
    source: {
      file: String,
      sheet: String,
      row: Number,
      stt: String,
      inApp: Boolean,
    },
    // Thứ tự hiển thị: mục từ file giữ thứ tự dòng Excel; mục thêm mới xếp cuối lĩnh vực.
    order: { type: Number, default: 0 },
    unit: { ...ref('Unit'), index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
catalogItemSchema.index({ 'source.file': 1, 'source.row': 1 });
catalogItemSchema.index({ section: 1 });
export const CatalogItem = mongoose.model('CatalogItem', catalogItemSchema);

const settingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed },
    updatedBy: ref('User'),
  },
  { timestamps: true },
);
export const Setting = mongoose.model('Setting', settingSchema);

// Khung vị trí việc làm theo Bộ tiêu chí KPI (chỉ để tham khảo, không dùng khi chấm điểm).
const positionSchema = new Schema(
  {
    code: { type: String, required: true, unique: true }, // UBNDLD38
    name: { type: String, required: true },
    short: { type: String, default: '' },
    group: { type: String, enum: ['lanh_dao', 'chuyen_vien'], required: true },
    // Dựng tạm từ mẫu chung vì chưa có file gốc của vị trí.
    templated: { type: Boolean, default: false },
    note: String,
    axes: [
      new Schema(
        { no: Number, name: String, prefix: String, range: String, maxPoints: Number },
        { _id: false },
      ),
    ],
    jobs: [
      new Schema(
        { code: String, axis: Number, name: String, output: String, unit: String, frequency: String, level: String },
        { _id: false },
      ),
    ],
  },
  { timestamps: true },
);
export const Position = mongoose.model('Position', positionSchema);


// ───────────── Đánh giá theo quý: tiêu chí chung (30 điểm) và các tiêu chí nhập tay ─────────────
// Một bản ghi cho mỗi người mỗi quý. Điểm chính thức của mỗi tiêu chí chung = điểm tối đa − các mức trừ có minh chứng.
const deductionSchema = new Schema(
  {
    criterion: { type: String, required: true }, // '1.1', '2.4', '3.2'…
    rule: { type: String, required: true }, // mã hành vi trong bảng mức trừ (Phụ lục I, mục B)
    times: { type: Number, min: 1, max: 50, default: 1 },
    evidence: { type: String, required: true, trim: true, maxlength: 2000 }, // văn bản nhắc nhở, biên bản, kết luận…
    by: ref('User'),
    at: Date,
  },
  { _id: true },
);
const assessmentSchema = new Schema(
  {
    user: { ...ref('User'), required: true },
    periodKey: { type: String, required: true }, // '2026-Q4'
    // Công chức tự chấm (Mẫu 01, cột "Điểm do cá nhân tự chấm") và tự nhận xét.
    self: {
      type: new Schema(
        { scores: { type: Schema.Types.Mixed, default: {} }, strengths: String, weaknesses: String, at: Date },
        { _id: false },
      ),
      default: undefined,
    },
    deductions: [deductionSchema],
    // Ý kiến nhận xét của cấp có thẩm quyền theo dõi, đánh giá.
    comment: { type: String, maxlength: 5000 },
    confirmedBy: ref('User'),
    confirmedAt: Date,
    // Lãnh đạo, quản lý: đ – khả năng tổ chức triển khai; e – năng lực tập hợp, đoàn kết (100% hoặc 50%).
    leadership: {
      type: new Schema({ dd: { type: Number, enum: [100, 50] }, e: { type: Number, enum: [100, 50] }, note: String }, { _id: false }),
      default: undefined,
    },
    // Hợp đồng NĐ 173 / người lao động: chất lượng, tuân thủ quy định quy trình, hiệu quả (%).
    contract: {
      type: new Schema({ quality: Number, compliance: Number, efficiency: Number, note: String }, { _id: false }),
      default: undefined,
    },
    // Không theo dõi, đánh giá kỳ này (đào tạo tập trung, nghỉ ốm, thai sản… từ 2/3 thời gian của kỳ trở lên).
    skip: {
      type: new Schema({ reason: { type: String, maxlength: 1000 }, by: ref('User'), at: Date }, { _id: false }),
      default: undefined,
    },
    updatedBy: ref('User'),
    seedTag: String, // dữ liệu mô phỏng
  },
  { timestamps: true },
);
assessmentSchema.index({ user: 1, periodKey: 1 }, { unique: true });
assessmentSchema.index({ periodKey: 1 });
export const Assessment = mongoose.model('Assessment', assessmentSchema);

// ───────────── Xếp loại chất lượng năm (Mẫu số 02) ─────────────
const yearRatingSchema = new Schema(
  {
    user: { ...ref('User'), required: true },
    year: { type: Number, required: true },
    selfRating: { type: String, enum: ['htxs', 'htt', 'ht', 'kht', null], default: null },
    selfAt: Date,
    finalRating: { type: String, enum: ['htxs', 'htt', 'ht', 'kht', null], default: null },
    reason: { type: String, maxlength: 2000 }, // lý do khi khác mức theo điểm (vượt tỷ lệ, kỷ luật…)
    proposal: { type: String, maxlength: 2000 }, // đề xuất phương án xử lý nếu không hoàn thành nhiệm vụ
    decidedBy: ref('User'),
    decidedAt: Date,
    // Bảng điểm các quý lúc chốt xếp loại, để về sau không đổi.
    quarters: { type: Schema.Types.Mixed },
    average: Number,
  },
  { timestamps: true },
);
yearRatingSchema.index({ user: 1, year: 1 }, { unique: true });
export const YearRating = mongoose.model('YearRating', yearRatingSchema);

// ───────────── Tự đánh giá, chấm điểm của tập thể phòng (theo QĐ 73/2026/QĐ-UBND của UBND thành phố) ─────────────
const orgAssessmentSchema = new Schema(
  {
    year: { type: Number, required: true },
    unit: ref('Unit'),
    unitName: { type: String, default: 'Phòng Văn hóa - Xã hội' },
    // { '1.1': { score: 2, evidence: '…' }, … } chỉ ghi các tiêu chí lá.
    items: { type: Schema.Types.Mixed, default: {} },
    report: { type: String, maxlength: 20000, default: '' }, // phần giải thích trong báo cáo tự đánh giá
    proposedRating: { type: String, enum: ['htxs', 'htt', 'ht', 'kht', null], default: null },
    // Đơn vị viên chức (Phụ lục I Quy chế): điều kiện xếp loại theo Điều 6, có/không nhiệm vụ đột xuất, mức được công nhận.
    conditions: { type: Schema.Types.Mixed, default: undefined },
    noUrgent: { type: Boolean, default: false },
    recognizedRating: { type: String, enum: ['htxs', 'htt', 'ht', 'kht', null], default: null },
    updatedBy: ref('User'),
  },
  { timestamps: true },
);
orgAssessmentSchema.index({ unit: 1, year: 1 }, { unique: true });
export const OrgAssessment = mongoose.model('OrgAssessment', orgAssessmentSchema);

// ───────────── Viên chức: phiếu đánh giá, xếp loại năm (Phụ lục II, III Quy chế của đơn vị sự nghiệp) ─────────────
// items: { 'I.1.a': { self, official, note }, … }. Tiêu chí tự tính từ dữ liệu công việc không lưu điểm (tính lại khi xem),
// trừ khi cấp có thẩm quyền chấm khác (official).
const vcEvaluationSchema = new Schema(
  {
    unit: { ...ref('Unit'), required: true },
    user: { ...ref('User'), required: true },
    year: { type: Number, required: true },
    items: { type: Schema.Types.Mixed, default: {} },
    strengths: { type: String, maxlength: 5000 },
    weaknesses: { type: String, maxlength: 5000 },
    comment: { type: String, maxlength: 5000 }, // nhận xét của cấp có thẩm quyền
    months: { type: Number, min: 0, max: 12, default: 12 }, // số tháng công tác trong năm (dưới 6: không xếp loại)
    discipline: { type: Boolean, default: false }, // thuộc điểm b, c khoản 4 Điều 11 (suy thoái, kỷ luật…)
    selfRating: { type: String, enum: ['htxs', 'htt', 'ht', 'kht', null], default: null },
    finalRating: { type: String, enum: ['htxs', 'htt', 'ht', 'kht', null], default: null },
    reason: { type: String, maxlength: 2000 },
    proposal: { type: String, maxlength: 2000 },
    decidedBy: ref('User'),
    decidedAt: Date,
    updatedBy: ref('User'),
  },
  { timestamps: true },
);
vcEvaluationSchema.index({ user: 1, year: 1 }, { unique: true });
vcEvaluationSchema.index({ unit: 1, year: 1 });
export const VcEvaluation = mongoose.model('VcEvaluation', vcEvaluationSchema);

// Phiếu theo dõi, đánh giá viên chức HẰNG QUÝ (Điều 12 Quy chế của đơn vị sự nghiệp): cùng tiêu chí Phụ lục II/III,
// tiêu chí đo được tự tính từ công việc trong quý, còn lại tự chấm (self) và cấp có thẩm quyền chấm (official).
// Điểm năm = trung bình các quý; phần cuối năm (ưu điểm, hạn chế, tự nhận mức, mức chính thức) vẫn ở VcEvaluation.
const vcQuarterSchema = new Schema(
  {
    unit: { ...ref('Unit'), required: true },
    user: { ...ref('User'), required: true },
    periodKey: { type: String, required: true }, // 2026-Q3
    year: { type: Number, required: true },
    items: { type: Schema.Types.Mixed, default: {} },
    updatedBy: ref('User'),
  },
  { timestamps: true },
);
vcQuarterSchema.index({ user: 1, periodKey: 1 }, { unique: true });
vcQuarterSchema.index({ unit: 1, year: 1 });
export const VcQuarter = mongoose.model('VcQuarter', vcQuarterSchema);
