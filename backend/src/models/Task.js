import mongoose from 'mongoose';
import { DIFFICULTY_VALUES, LEVELS, OUTPUT_KINDS, PRIORITY_VALUES, STATUS, STATUS_VALUES, VIEW_STATE } from '../constants.js';

const { Schema } = mongoose;
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model });

const statusChangeSchema = new Schema(
  {
    from: { type: String, enum: [...STATUS_VALUES, null] },
    to: { type: String, enum: STATUS_VALUES, required: true },
    by: ref('User'),
    byName: { type: String, maxlength: 120 }, // người thao tác trên DNIS chưa có tài khoản trong phần mềm (văn thư…)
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
  },
  { _id: false },
);

const taskSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 300 },
    description: { type: String, trim: true, maxlength: 20000, default: '' },
    createdBy: { ...ref('User'), required: true },
    assignee: ref('User'),
    // Người đã cất việc này vào Lưu trữ: chỉ ẩn khỏi danh sách đang làm của riêng họ, không đổi trạng thái, không ảnh hưởng đánh giá.
    archivedBy: [ref('User')],
    // "Đã xem": cho_duyet = người thực hiện báo chỉ cần xem, chờ lãnh đạo duyệt; da_duyet = chắc chắn không phải nộp (không tính KPI).
    viewState: { type: String, enum: Object.values(VIEW_STATE) },
    // Lãnh đạo không duyệt "Đã xem": sản phẩm bắt buộc phải nộp.
    requiredOutput: {
      type: new Schema({ kind: { type: String, enum: OUTPUT_KINDS, required: true }, note: { type: String, maxlength: 2000 }, by: ref('User'), at: Date }, { _id: false }),
      default: undefined,
    },
    // Hạn hiện hành (đã cộng gia hạn được duyệt). Đây là hạn dùng để tính KPI.
    deadline: { type: Date, required: true },
    // Hạn phần mềm tạm đặt khi lãnh đạo chuyển trên DNIS mà không ghi hạn: chưa tính chậm tới khi lãnh đạo xác nhận hoặc đặt hạn.
    deadlineTentative: Boolean,
    // Hạn lúc giao việc, giữ lại để đối chiếu.
    originalDeadline: Date,
    priority: { type: String, enum: PRIORITY_VALUES, default: 'trung_binh' },
    // Nhóm sản phẩm/công việc N1–N5 (Phụ lục II).
    level: { type: String, enum: LEVELS, default: 'N2' },
    // Thang cũ, chỉ giữ để đọc dữ liệu cũ.
    difficulty: { type: String, enum: DIFFICULTY_VALUES },
    status: { type: String, enum: STATUS_VALUES, default: STATUS.TAO },
    statusHistory: [statusChangeSchema],
    deadlineHistory: [deadlineChangeSchema],
    sourceFiles: [ref('StoredFile')],
    // Văn bản đến mà công việc này được chia ra (nếu có), giống "việc cha" trong OpenProject.
    document: ref('Document'),
    // Đơn vị của công việc (theo người giao). Dữ liệu cũ chưa có thì thuộc đơn vị mặc định.
    unit: ref('Unit'),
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
          points: Number,
          ref2935: String,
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
    // Đánh dấu dữ liệu sinh tự động để chạy thử (ví dụ "mo-phong"); xoá được bằng scripts/simulate-year.js --remove.
    seedTag: { type: String, index: true },
    // Chuyên viên tự ghi nhận (việc được chuyển qua phần mềm khác); lãnh đạo phê duyệt kết quả mới tính KPI.
    selfReported: { type: Boolean, default: false },
    // Việc do tiện ích DNIS tự tạo khi lãnh đạo chuyển văn bản trên DNIS: "<mã văn bản đến>|<tên đăng nhập DNIS người nhận>".
    dnisRef: { type: String },
    formId: { type: String }, // mã của biểu mẫu đã gửi, để gửi lại không tạo trùng

    // ── Chấm kết quả thực hiện nhiệm vụ (Hướng dẫn của UBND xã Lộc Quang, mục V) ──
    // Điểm chấm của sản phẩm (theo Phụ lục III, hoặc lãnh đạo chấm theo nhóm N1–N5); hệ số quy đổi = điểm ÷ 5.
    points: { type: Number, min: 0.5, max: 1000 },
    quantity: { type: Number, min: 0.1, max: 1000, default: 1 }, // số lượng giao (hồ sơ/văn bản/sản phẩm)
    quantityDone: { type: Number, min: 0, max: 1000 }, // số lượng hoàn thành được chấp nhận (ghi khi phê duyệt)
    share: { type: Number, min: 1, max: 100, default: 100 }, // tỷ lệ tham gia (%)
    role: { type: String, enum: ['chu_tri', 'phoi_hop'], default: 'chu_tri' },
    coordinationOf: { ...ref('Task'), index: true }, // việc chủ trì mà việc phối hợp này thuộc về
    followedMain: { type: Boolean }, // việc phối hợp tự hoàn thành theo việc chủ trì (mở lại nếu chủ trì bị trả)
    // Nhiệm vụ nhận thêm, đột xuất, phát sinh ngoài kế hoạch: không cộng vào khối lượng giao, được cộng vào khối lượng hoàn thành.
    unplanned: { type: Boolean, default: false },
    // Chuyển giao: việc cũ (đã huỷ) vẫn tính vào khối lượng giao của người cũ; việc mới là việc "nhận thêm" của người mới.
    transferredTo: ref('Task'),
    transferredFrom: ref('Task'),
    // Số lần bị trả lại do sai sót lớn về nội dung (mỗi lần trừ 25% điểm chất lượng của sản phẩm).
    majorReturns: { type: Number, default: 0 },
    // Việc cập nhật liên tục (số liệu, hồ sơ phải chỉnh nhiều lần theo tính chất): vẫn ghi mọi lần bị trả nhưng không trừ điểm.
    continuous: { type: Boolean, default: false },
    // Lần bị trả trên DNIS (văn thư, cấp ký…): lãnh đạo ghi tay, hoặc tiện ích tự ghi theo lịch sử dự thảo. Cũng cộng vào returnCount, majorReturns.
    dnisReturns: [
      new Schema({
        at: { type: Date, required: true },
        source: { type: String, enum: ['van_thu', 'trinh_ky', 'lanh_dao', 'khac'], required: true },
        note: { type: String, trim: true, maxlength: 2000, default: '' },
        major: { type: Boolean, required: true },
        recordedBy: ref('User'),
        recordedAt: Date,
        auto: Boolean, // tiện ích tự ghi theo lịch sử DNIS (chưa phân loại mức độ)
        actId: String, // mã dòng lịch sử DNIS: không ghi trùng
      }),
    ],
    // Chậm tiến độ do nguyên nhân khách quan đã được người giao việc xác nhận: không trừ điểm tiến độ.
    objectiveDelay: {
      type: new Schema({ note: { type: String, maxlength: 2000 }, by: ref('User'), at: Date }, { _id: false }),
      default: undefined,
    },
    // Cách chấm cũ (A/B/C/D, phiên bản 4): chỉ giữ để đọc dữ liệu cũ.
    scores: {
      type: new Schema(
        {
          d: Number,
          b: Number,
          c: Number,
          note: { type: String, maxlength: 2000 },
          by: ref('User'),
          at: Date,
        },
        { _id: false },
      ),
      default: undefined,
    },
  },
  // Hai người (hoặc hai lần bấm) cùng sửa một việc: người lưu sau nhận báo 409, không ghi đè lẫn nhau.
  { timestamps: true, optimisticConcurrency: true },
);

taskSchema.index({ assignee: 1, status: 1 });
// Danh sách, số đếm theo đơn vị + trạng thái; bảng đánh giá, thống kê theo đơn vị + hạn.
taskSchema.index({ unit: 1, status: 1, deadline: 1 });
taskSchema.index({ unit: 1, deadline: 1 });
taskSchema.index({ document: 1, status: 1 });
taskSchema.index({ deadline: 1 });
// Mỗi lần chuyển trên DNIS chỉ thành một việc, kể cả khi nhiều máy cùng gửi.
taskSchema.index({ dnisRef: 1 }, { unique: true, partialFilterExpression: { dnisRef: { $type: 'string' } } });
// Mốc thay đổi gần nhất cho /api/sync (của đơn vị, của người thực hiện, của người giao).
taskSchema.index({ unit: 1, updatedAt: -1 });
taskSchema.index({ assignee: 1, updatedAt: -1 });
taskSchema.index({ createdBy: 1, updatedAt: -1 });

export const Task = mongoose.model('Task', taskSchema);
