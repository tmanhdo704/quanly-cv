import { Router } from 'express';
import { z } from 'zod';
import { can } from '../services/permissions.js';
import { linkDraft, pendingDrafts } from '../services/dnisDrafts.js';
import { unitIdOf } from '../services/units.js';
import { badRequest, forbidden, notFound, objectId, parse } from '../utils.js';

/** Dự thảo DNIS chờ lãnh đạo gắn với công việc (khi phần mềm chưa chắc là của việc nào). */
const router = Router();
const leaderOnly = (req, _res, next) => {
  if (!can(req.user, 'nhap_van_ban') && !can(req.user, 'phe_duyet')) throw forbidden();
  next();
};

router.get('/', leaderOnly, async (req, res) => {
  res.json({ items: await pendingDrafts(unitIdOf(req.user)) });
});

router.post('/:id/link', leaderOnly, async (req, res) => {
  const id = parse(objectId, req.params.id);
  const body = parse(z.object({ task: objectId.nullish(), ignore: z.boolean().optional(), advice: z.boolean().optional() }), req.body);
  const r = await linkDraft(req.user, unitIdOf(req.user), id, body);
  if (!r) throw notFound('Không tìm thấy dự thảo.');
  if (r.error) throw badRequest(r.error);
  res.json(r);
});

export default router;
