import { Router } from 'express';
import { z } from 'zod';
import { can, isAdmin } from '../services/permissions.js';
import { CatalogItem } from '../models/index.js';
import { coefOf, LEVEL_MAX_POINTS } from '../constants.js';
import {
  buildSearchText,
  foldVietnamese,
  TIME_RANGE_MINUTES,
  TIME_RANGES,
} from '../services/catalog.js';
import { badRequest, escapeRegex, forbidden, notFound, objectId, parse } from '../utils.js';
import { inUnit, unitFilter, unitIdOf } from '../services/units.js';

// Danh mục sản phẩm/công việc. Mọi người đã đăng nhập đều xem được; admin hoặc nhóm được bật quyền thì thêm/sửa/xoá.
// Danh mục được quản lý trong ứng dụng; file Excel ban đầu chỉ dùng để nhập lần đầu và lưu trữ.
const router = Router();
// Quản lý danh mục: admin, hoặc nhóm được bật quyền "quan_ly_danh_muc".
const canManageCatalog = (req, _res, next) => {
  if (!isAdmin(req.user) && !can(req.user, 'quan_ly_danh_muc')) throw forbidden('Nhóm quyền của bạn chưa được bật chức năng quản lý danh mục.');
  next();
};

const withSuggestion = (item) => {
  const { searchText, ...json } = item.toJSON();
  return { ...json, suggestedLevel: json.complexity ?? null, coef: json.points != null ? coefOf(json.points) : null };
};

router.get('/meta', async (req, res) => {
  const scope = unitFilter(unitIdOf(req.user));
  const [sections, performers, complexities, total, lastChange] = await Promise.all([
    CatalogItem.aggregate([
      { $match: scope },
      { $group: { _id: '$section', count: { $sum: 1 }, first: { $min: '$order' }, firstRow: { $min: '$source.row' } } },
      { $sort: { first: 1, firstRow: 1 } },
    ]),
    CatalogItem.aggregate([
      { $match: scope },
      { $unwind: '$performerNames' },
      { $group: { _id: '$performerNames', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    CatalogItem.aggregate([{ $match: scope }, { $group: { _id: '$complexity', count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    CatalogItem.countDocuments(scope),
    CatalogItem.findOne(scope).sort({ updatedAt: -1 }).select('updatedAt').populate('updatedBy', 'name'),
  ]);
  res.json({
    total,
    sections: sections.map((s) => ({ name: s._id, count: s.count })),
    performers: performers.map((p) => ({ name: p._id, count: p.count })),
    complexities: complexities.map((c) => ({ level: c._id, count: c.count })),
    timeRanges: TIME_RANGES.map(([label, minutes]) => ({ label, minutes })),
    levelMax: LEVEL_MAX_POINTS,
    updatedAt: lastChange?.updatedAt ?? null,
  });
});

const listSchema = z.object({
  q: z.string().trim().max(200).optional(),
  section: z.string().max(300).optional(),
  // Nhóm lĩnh vực: "Nội vụ" khớp mọi lĩnh vực "Nội vụ: …" (và lĩnh vực tên đúng "Nội vụ").
  group: z.string().max(300).optional(),
  performer: z.string().max(200).optional(),
  complexity: z.enum(['N1', 'N2', 'N3', 'N4', 'N5', 'none']).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  skip: z.coerce.number().int().min(0).optional(),
});

router.get('/', async (req, res) => {
  const q = parse(listSchema, req.query);
  const filter = { ...unitFilter(unitIdOf(req.user)) };
  if (q.section) filter.section = q.section;
  else if (q.group) filter.section = { $regex: `^${escapeRegex(q.group)}(:|$)` };
  if (q.performer) filter.performerNames = q.performer;
  if (q.complexity) filter.complexity = q.complexity === 'none' ? null : q.complexity;
  if (q.q) {
    // Mỗi từ phải xuất hiện (không phân biệt dấu): "bao cao attp" tìm ra "Báo cáo về công tác ATTP".
    const words = foldVietnamese(q.q).split(' ').filter(Boolean);
    filter.$and = words.map((w) => ({ searchText: { $regex: escapeRegex(w) } }));
  }
  const [items, total] = await Promise.all([
    CatalogItem.find(filter)
      .sort({ order: 1, _id: 1 })
      .skip(q.skip ?? 0)
      .limit(q.limit ?? 1000),
    CatalogItem.countDocuments(filter),
  ]);
  res.json({ items: items.map(withSuggestion), total });
});

router.get('/:id', async (req, res) => {
  const item = await CatalogItem.findById(parse(objectId, req.params.id));
  if (!item || !inUnit(item, unitIdOf(req.user))) throw notFound('Không tìm thấy mục trong danh mục.');
  res.json({ item: withSuggestion(item) });
});

// ───────────────────────── Thêm / sửa / xoá (trưởng phòng) ─────────────────────────

const text = (max, msg) => z.string().trim().max(max, msg);
const itemSchema = z.object({
  section: text(300).min(1, 'Chọn hoặc nhập lĩnh vực'),
  task: text(500).optional().default(''),
  detail: text(1000).optional().default(''),
  output: text(1000).optional().default(''),
  frequency: text(300).optional().default(''),
  performerNames: z.array(text(120).min(1)).max(20).optional().default([]),
  complexity: z.enum(['N1', 'N2', 'N3', 'N4', 'N5']).nullable().optional().default(null),
  points: z.number().positive('Điểm chấm phải lớn hơn 0').max(500).nullable().optional().default(null),
  ref2935: text(50).optional().default(''),
  note: text(1000).optional().default(''),
  timeRange: text(200).optional().default(''),
}).refine((d) => d.detail || d.task, { message: 'Nhập công việc chi tiết (hoặc nhiệm vụ)', path: ['detail'] });

function applyFields(item, data) {
  const names = [...new Set(data.performerNames)];
  Object.assign(item, {
    section: data.section,
    task: data.task,
    detail: data.detail,
    output: data.output,
    frequency: data.frequency,
    performerNames: names,
    performer: names.join(', '),
    complexity: data.complexity,
    points: data.points,
    ref2935: data.ref2935,
    note: data.note,
    timeRange: data.timeRange,
  });
  // Mức thời gian chuẩn thì lấy số phút theo bảng; nhãn khác (từ file cũ) giữ số phút đang có.
  if (TIME_RANGE_MINUTES.has(data.timeRange)) item.minutes = TIME_RANGE_MINUTES.get(data.timeRange);
  else if (!data.timeRange) item.minutes = null;
  item.searchText = buildSearchText(item);
}

function checkPoints(data) {
  if (data.points != null && !data.complexity) throw badRequest('Chọn nhóm sản phẩm (N1–N5) khi nhập điểm chấm.');
}

router.post('/', canManageCatalog, async (req, res) => {
  const data = parse(itemSchema, req.body);
  checkPoints(data);
  // Mục mới xếp cuối lĩnh vực của nó.
  const scope = unitFilter(unitIdOf(req.user));
  const last = await CatalogItem.findOne({ ...scope, section: data.section }).sort({ order: -1 }).select('order');
  const max = last ? last.order : ((await CatalogItem.findOne(scope).sort({ order: -1 }).select('order'))?.order ?? 0);
  const item = new CatalogItem({ unit: unitIdOf(req.user), order: max + 0.01, source: { inApp: true }, createdBy: req.user._id, updatedBy: req.user._id });
  applyFields(item, data);
  await item.save();
  res.status(201).json({ item: withSuggestion(item) });
});

router.patch('/:id', canManageCatalog, async (req, res) => {
  const item = await CatalogItem.findById(parse(objectId, req.params.id)).select('+searchText');
  if (!item || !inUnit(item, unitIdOf(req.user))) throw notFound('Không tìm thấy mục trong danh mục.');
  const data = parse(itemSchema, req.body);
  checkPoints(data);
  applyFields(item, data);
  item.updatedBy = req.user._id;
  await item.save();
  res.json({ item: withSuggestion(item) });
});

// Xoá mục khỏi danh mục. Công việc đã giao từ mục này vẫn giữ bản sao thông tin nên không bị ảnh hưởng.
router.delete('/:id', canManageCatalog, async (req, res) => {
  const item = await CatalogItem.findById(parse(objectId, req.params.id));
  if (!item || !inUnit(item, unitIdOf(req.user))) throw notFound('Không tìm thấy mục trong danh mục.');
  await item.deleteOne();
  res.json({ ok: true });
});

export default router;
