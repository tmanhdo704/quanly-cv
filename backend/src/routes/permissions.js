import { Router } from 'express';
import { z } from 'zod';
import { PERMISSION_GROUPS, PERMISSIONS, ROLE_LABELS, ROLES } from '../constants.js';
import { requireRole } from '../middleware/auth.js';
import { getPermissionMatrix, setPermissionMatrix } from '../services/permissions.js';
import { parse } from '../utils.js';

// Bảng phân quyền theo nhóm: admin xem và bật/tắt; người khác chỉ nhận quyền của mình qua /auth/me.
const router = Router();

router.get('/', requireRole(ROLES.ADMIN), async (_req, res) => {
  res.json({
    groups: PERMISSION_GROUPS.map((g) => ({ key: g, label: ROLE_LABELS[g] })),
    permissions: PERMISSIONS.map(({ key, label, defaults }) => ({ key, label, defaults })),
    matrix: await getPermissionMatrix(),
  });
});

const groupSchema = z.record(z.string(), z.boolean());

router.put('/', requireRole(ROLES.ADMIN), async (req, res) => {
  const data = parse(z.object(Object.fromEntries(PERMISSION_GROUPS.map((g) => [g, groupSchema]))), req.body);
  res.json({ matrix: await setPermissionMatrix(data, req.user) });
});

export default router;
