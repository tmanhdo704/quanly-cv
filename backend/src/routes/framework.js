import { Router } from 'express';
import { listPositions } from '../services/positions.js';

// Tài liệu tham chiếu chung (không phải dữ liệu cá nhân): khung vị trí việc làm theo Bộ tiêu chí KPI.
// Mọi tài khoản đã đăng nhập đều xem được, kể cả quản trị hệ thống.

export const positionsRouter = Router();

positionsRouter.get('/', async (_req, res) => {
  const items = await listPositions();
  res.json({ items: items.map(({ _id, __v, createdAt, updatedAt, ...p }) => p) });
});
