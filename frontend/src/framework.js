// Khung vị trí việc làm (chỉ để tham khảo); tải một lần rồi giữ lại.
import { useEffect, useState } from 'react';
import { api } from './api/client.js';

let cache = null;
let pending = null;

export function loadPositions() {
  if (cache) return Promise.resolve(cache);
  pending ??= api.get('/positions').then((r) => {
    cache = r.items;
    return cache;
  });
  return pending;
}

export function usePositions() {
  const [items, setItems] = useState(cache);
  useEffect(() => {
    if (!cache) loadPositions().then(setItems).catch(() => setItems([]));
  }, []);
  const map = new Map((items ?? []).map((p) => [p.code, p]));
  return { items: items ?? [], map, loading: !items };
}
