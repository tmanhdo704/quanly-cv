import { Router } from 'express';
import { z } from 'zod';
import { CatalogItem } from '../models/index.js';
import { foldVietnamese, SUGGESTED_DIFFICULTY } from '../services/catalog.js';
import { escapeRegex, notFound, objectId, parse } from '../utils.js';

// Danh mục sản phẩm/công việc: mọi người đã đăng nhập đều xem được (chỉ đọc).
const router = Router();

const withSuggestion = (item) => {
  const json = item.toJSON();
  return { ...json, suggestedDifficulty: SUGGESTED_DIFFICULTY[json.complexity] ?? null };
};

router.get('/meta', async (_req, res) => {
  const [sections, performers, complexities, last] = await Promise.all([
    CatalogItem.aggregate([
      { $group: { _id: '$section', count: { $sum: 1 }, firstRow: { $min: '$source.row' } } },
      { $sort: { firstRow: 1 } },
    ]),
    CatalogItem.aggregate([
      { $unwind: '$performerNames' },
      { $group: { _id: '$performerNames', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    CatalogItem.aggregate([{ $group: { _id: '$complexity', count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    CatalogItem.findOne().sort({ createdAt: -1 }).select('source.file createdAt'),
  ]);
  res.json({
    total: sections.reduce((s, x) => s + x.count, 0),
    sections: sections.map((s) => ({ name: s._id, count: s.count })),
    performers: performers.map((p) => ({ name: p._id, count: p.count })),
    complexities: complexities.map((c) => ({ level: c._id, count: c.count })),
    sourceFile: last?.source?.file ?? null,
    importedAt: last?.createdAt ?? null,
  });
});

const listSchema = z.object({
  q: z.string().trim().max(200).optional(),
  section: z.string().max(300).optional(),
  performer: z.string().max(200).optional(),
  complexity: z.enum(['N1', 'N2', 'N3', 'N4', 'N5', 'none']).optional(),
  limit: z.coerce.number().int().min(1).max(600).optional(),
  skip: z.coerce.number().int().min(0).optional(),
});

router.get('/', async (req, res) => {
  const q = parse(listSchema, req.query);
  const filter = {};
  if (q.section) filter.section = q.section;
  if (q.performer) filter.performerNames = q.performer;
  if (q.complexity) filter.complexity = q.complexity === 'none' ? null : q.complexity;
  if (q.q) {
    // Mỗi từ phải xuất hiện (không phân biệt dấu): "bao cao attp" tìm ra "Báo cáo về công tác ATTP".
    const words = foldVietnamese(q.q).split(' ').filter(Boolean);
    filter.$and = words.map((w) => ({ searchText: { $regex: escapeRegex(w) } }));
  }
  const [items, total] = await Promise.all([
    CatalogItem.find(filter)
      .sort({ 'source.row': 1 })
      .skip(q.skip ?? 0)
      .limit(q.limit ?? 600),
    CatalogItem.countDocuments(filter),
  ]);
  res.json({ items: items.map(withSuggestion), total });
});

router.get('/:id', async (req, res) => {
  const item = await CatalogItem.findById(parse(objectId, req.params.id));
  if (!item) throw notFound('Không tìm thấy mục trong danh mục.');
  res.json({ item: withSuggestion(item) });
});

export default router;
