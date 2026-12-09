import mongoose from 'mongoose';
import { ROLE_VALUES, STAFF_TYPES } from '../constants.js';

const { Schema } = mongoose;

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Tên đăng nhập: chữ thường không dấu, số, dấu chấm, gạch dưới, gạch ngang.
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9._-]{2,50}$/,
    },
    email: { type: String, lowercase: true, trim: true, maxlength: 200 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLE_VALUES, required: true },
    position: { type: String, trim: true, maxlength: 200 },
    // Cơ quan, đơn vị. Quản trị hệ thống không thuộc đơn vị nào (chọn đơn vị để hỗ trợ ở thanh đầu trang).
    unit: { type: Schema.Types.ObjectId, ref: 'Unit', index: true },
    // Công chức hay hợp đồng NĐ 173/người lao động: cách tính điểm kết quả công việc khác nhau.
    staffType: { type: String, enum: STAFF_TYPES, default: 'cong_chuc' },
    active: { type: Boolean, default: true },
    // Tài khoản mới hoặc vừa được cấp lại mật khẩu phải đổi mật khẩu trước khi dùng.
    mustChangePassword: { type: Boolean, default: true },
    // Tăng lên mỗi khi đổi mật khẩu/khoá tài khoản để vô hiệu các phiên đăng nhập cũ.
    tokenVersion: { type: Number, default: 0 },
    // Chỉ dùng cho phó phòng: nhóm chuyên viên được uỷ quyền giao việc và duyệt.
    scopeMembers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    // Tên đăng nhập trên DNIS (vd "nguyenvana.donvi"): để điền đúng người ở màn hình Chuyển xử lý. Tự ghép theo họ tên lần đầu.
    dnisUsername: { type: String, trim: true, lowercase: true, maxlength: 100 },
    // Mã kết nối của tiện ích Chrome "Quản lý công việc – DNIS" (chỉ lưu bản băm SHA-256; mã gốc hiện một lần khi tạo).
    dnisSync: {
      // dnisUser: tài khoản DNIS duy nhất được gửi dữ liệu bằng mã này. boundAt: lúc kết nối lần đầu; chỉ lần chuyển sau lúc này mới tự giao việc.
      type: new Schema({ hash: String, createdAt: Date, boundAt: Date, lastUsedAt: Date, dnisUser: String }, { _id: false }),
      default: undefined,
      select: false,
    },
    // Nhận tin Zalo qua Zalo Bot: chatId do bot ghi lại khi người dùng gửi mã kết nối cho bot.
    zalo: {
      type: new Schema({ chatId: String, displayName: String, linkedAt: Date }, { _id: false }),
      default: undefined,
      select: false,
    },
    // Mã 6 số đang chờ gửi cho bot (hết hạn sau 15 phút).
    zaloLink: {
      type: new Schema({ code: String, expiresAt: Date }, { _id: false }),
      default: undefined,
      select: false,
    },
  },
  { timestamps: true },
);

userSchema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.passwordHash;
    delete ret.tokenVersion;
    delete ret.dnisSync;
    delete ret.zalo;
    delete ret.zaloLink;
    return ret;
  },
});

userSchema.index({ 'dnisSync.hash': 1 }, { partialFilterExpression: { 'dnisSync.hash': { $type: 'string' } } });

userSchema.index({ 'zaloLink.code': 1 }, { partialFilterExpression: { 'zaloLink.code': { $type: 'string' } } });

export const User =mongoose.model('User', userSchema);
