import mongoose from 'mongoose';
import { Unit } from '../models/index.js';
import { sameId } from '../utils.js';

/**
 * Cơ quan, đơn vị. Mỗi tài khoản (trừ quản trị hệ thống) thuộc một đơn vị; mọi dữ liệu công việc, văn bản, danh mục,
 * đánh giá được lọc theo đơn vị của người đăng nhập. Quản trị hệ thống chọn đơn vị đang hỗ trợ (header `x-unit`).
 *
 * Đơn vị mặc định (đơn vị đầu tiên theo thứ tự) nhận luôn dữ liệu cũ chưa gắn đơn vị (unit = null), nên hệ thống đang chạy
 * không cần chuyển dữ liệu ngay; lệnh `npm run migrate:units` gắn đơn vị cho dữ liệu cũ cho gọn.
 */
export const DEFAULT_UNITS = [
  { code: 'vhxh', name: 'Phòng Văn hóa - Xã hội', kind: 'cong_chuc', active: true, order: 1 },
  { code: 'ttdvth', name: 'Trung tâm Dịch vụ tổng hợp', kind: 'vien_chuc', active: false, order: 2 },
];

let cache = null; // { at, units, defaultId }
const TTL = 30_000;

export function clearUnitCache() {
  cache = null;
}

/** Danh sách đơn vị (có cache ngắn). Lần đầu chưa có đơn vị nào thì tạo hai đơn vị mặc định. */
export async function loadUnits() {
  if (cache && Date.now() - cache.at < TTL) return cache;
  let units = await Unit.find().sort({ order: 1, createdAt: 1 }).lean();
  if (!units.length) {
    try {
      await Unit.insertMany(DEFAULT_UNITS, { ordered: false });
    } catch (err) {
      if (err?.code !== 11000) throw err; // tạo đồng thời: bỏ qua trùng
    }
    units = await Unit.find().sort({ order: 1, createdAt: 1 }).lean();
  }
  cache = { at: Date.now(), units, defaultId: String(units[0]._id) };
  return cache;
}

export async function getUnit(id) {
  const { units } = await loadUnits();
  return units.find((u) => sameId(u._id, id)) ?? null;
}

/**
 * Đơn vị của yêu cầu: tài khoản thường dùng đơn vị của mình (chưa gắn thì đơn vị mặc định);
 * quản trị hệ thống dùng đơn vị chọn ở header `x-unit` (không hợp lệ thì đơn vị mặc định).
 */
export async function resolveUnit(user, requested) {
  const { units, defaultId } = await loadUnits();
  const pick = (id) => units.find((u) => sameId(u._id, id));
  if (user.role === 'admin') return pick(requested) ?? pick(defaultId);
  return pick(user.unit) ?? pick(defaultId);
}

export const unitIdOf = (user) => user?.$locals?.unit?._id ?? user?.unit ?? null;
export const unitOfUser = (user) => user?.$locals?.unit ?? null;

/** Bộ lọc MongoDB theo đơn vị. Đơn vị mặc định nhận cả dữ liệu cũ chưa gắn đơn vị. */
export function unitFilter(unitId, field = 'unit') {
  const id = new mongoose.Types.ObjectId(String(unitId));
  const isDefault = cache && cache.defaultId === String(unitId);
  return { [field]: isDefault ? { $in: [id, null] } : id };
}

/** Bản ghi (công việc, văn bản, người dùng…) có thuộc đơn vị này không (chưa gắn đơn vị = đơn vị mặc định). */
export function inUnit(doc, unitId, field = 'unit') {
  const v = doc?.[field]?._id ?? doc?.[field];
  if (v == null) return cache?.defaultId === String(unitId);
  return sameId(v, unitId);
}
