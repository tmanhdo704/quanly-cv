import mongoose from 'mongoose';

mongoose.set('strictQuery', true);

// Trả về dạng JSON gọn: dùng `id` thay cho `_id`, bỏ `__v` và mật khẩu băm.
mongoose.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.passwordHash;
    return ret;
  },
});

export async function connectDb(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
