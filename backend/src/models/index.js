import mongoose from 'mongoose';
import { EXTENSION_STATUS, REVIEW_RESULT } from '../constants.js';

export { User } from './User.js';
export { Task } from './Task.js';

const { Schema } = mongoose;
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model });

const submissionSchema = new Schema(
  {
    task: { ...ref('Task'), required: true, index: true },
    submittedBy: { ...ref('User'), required: true },
    content: { type: String, trim: true, maxlength: 20000, default: '' },
    files: [ref('StoredFile')],
    submittedAt: { type: Date, required: true },
    review: {
      result: { type: String, enum: Object.values(REVIEW_RESULT) },
      comment: { type: String, maxlength: 5000 },
      by: ref('User'),
      at: Date,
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
export const Comment = mongoose.model('Comment', commentSchema);

const extensionSchema = new Schema(
  {
    task: { ...ref('Task'), required: true, index: true },
    requestedBy: { ...ref('User'), required: true },
    reason: { type: String, required: true, trim: true, maxlength: 5000 },
    oldDeadline: { type: Date, required: true },
    newDeadline: { type: Date, required: true },
    status: { type: String, enum: Object.values(EXTENSION_STATUS), default: EXTENSION_STATUS.CHO_DUYET, index: true },
    decidedBy: ref('User'),
    decidedAt: Date,
    note: { type: String, maxlength: 5000 },
  },
  { timestamps: true },
);
export const Extension = mongoose.model('Extension', extensionSchema);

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
    files: [ref('StoredFile')],
    createdBy: { ...ref('User'), required: true },
  },
  { timestamps: true },
);
documentSchema.index({ createdAt: -1 });
documentSchema.index({ updatedAt: -1 });
export const Document = mongoose.model('Document', documentSchema);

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
notificationSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
export const Notification = mongoose.model('Notification', notificationSchema);

const kpiSnapshotSchema = new Schema(
  {
    periodType: { type: String, enum: ['month', 'quarter', 'year'], required: true },
    periodKey: { type: String, required: true, unique: true },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    weights: { type: Schema.Types.Mixed, required: true },
    rows: { type: Schema.Types.Mixed, required: true },
    details: { type: Schema.Types.Mixed, required: true },
    closedBy: ref('User'),
    auto: { type: Boolean, default: false },
  },
  { timestamps: true },
);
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
    complexity: { type: String, enum: ['N1', 'N2', 'N3', 'N4', 'N5', null], default: null },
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
    // Ghép với khung KPI: mã công việc (Mẫu số 01) và vị trí việc làm phụ trách. Gợi ý tự động cho tới khi lãnh đạo xác nhận.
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

