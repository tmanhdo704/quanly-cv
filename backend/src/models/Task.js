import mongoose from 'mongoose';
import { DIFFICULTY_VALUES, PRIORITY_VALUES, STATUS, STATUS_VALUES } from '../constants.js';

const { Schema } = mongoose;
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model });

const statusChangeSchema = new Schema(
  {
    from: { type: String, enum: [...STATUS_VALUES, null] },
    to: { type: String, enum: STATUS_VALUES, required: true },
    by: ref('User'),
    at: { type: Date, required: true },
    note: { type: String, maxlength: 2000 },
  },
  { _id: false },
);

const deadlineChangeSchema = new Schema(
  {
    from: Date,
    to: { type: Date, required: true },
    by: ref('User'),
    at: { type: Date, required: true },
    reason: { type: String, maxlength: 2000 },
    extension: ref('Extension'),
  },
  { _id: false },
);

const taskSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 300 },
    description: { type: String, trim: true, maxlength: 20000, default: '' },
    createdBy: { ...ref('User'), required: true },
    assignee: ref('User'),
    // Hạn hiện hành (đã cộng gia hạn được duyệt). Đây là hạn dùng để tính KPI.
    deadline: { type: Date, required: true },
    // Hạn lúc giao việc, giữ lại để đối chiếu.
    originalDeadline: Date,
    priority: { type: String, enum: PRIORITY_VALUES, default: 'trung_binh' },
    difficulty: { type: String, enum: DIFFICULTY_VALUES, default: 'trung_binh' },
    status: { type: String, enum: STATUS_VALUES, default: STATUS.TAO },
    statusHistory: [statusChangeSchema],
    deadlineHistory: [deadlineChangeSchema],
    sourceFiles: [ref('StoredFile')],
    // Văn bản đến mà công việc này được chia ra (nếu có), giống "việc cha" trong OpenProject.
    document: { ...ref('Document'), index: true },
    // Bản sao thông tin mục danh mục lúc giao việc; nhập lại file Excel không làm đổi công việc đã giao.
    catalog: {
      type: new Schema(
        {
          item: ref('CatalogItem'),
          section: String,
          task: String,
          detail: String,
          output: String,
          frequency: String,
          complexity: String,
          timeRange: String,
          minutes: Number,
        },
        { _id: false },
      ),
      default: undefined,
    },
    assignedAt: Date,
    // Thời điểm chuyên viên nộp bản được duyệt đạt (dùng để xét đúng hạn).
    completedAt: Date,
    approvedAt: Date,
    approvedBy: ref('User'),
    returnCount: { type: Number, default: 0 },
    cancelReason: { type: String, maxlength: 2000 },
    declineReason: { type: String, maxlength: 2000 },
    overdueNotifiedAt: Date,
    // Đánh dấu dữ liệu sinh tự động để chạy thử (ví dụ "mo-phong"); xoá được bằng scripts/simulate-year.js --remove.
    seedTag: { type: String, index: true },
  },
  { timestamps: true },
);

taskSchema.index({ assignee: 1, status: 1 });
taskSchema.index({ deadline: 1 });
taskSchema.index({ createdBy: 1 });
taskSchema.index({ updatedAt: -1 });

export const Task = mongoose.model('Task', taskSchema);
