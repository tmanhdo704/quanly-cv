import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * pdf.js cần thêm bộ giải mã ảnh scan (JBIG2, JPEG 2000) và phông chuẩn: đưa ra /pdfjs/…, trình duyệt chỉ tải khi file PDF cần.
 */
function pdfjsAssets() {
  const root = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist');
  const files = ['wasm', 'standard_fonts'].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => !f.startsWith('quickjs')).map((f) => `${d}/${f}`));
  return {
    name: 'pdfjs-assets',
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `pdfjs/${f}`, source: fs.readFileSync(path.join(root, f)) });
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const f = req.url.split('?')[0].slice(1);
        if (!files.includes(f)) return next();
        res.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        res.end(fs.readFileSync(path.join(root, f)));
      });
    },
  };
}

// Khi chạy local, Vite chuyển /api sang backend để giao diện và API cùng tên miền (giống rewrite trên Vercel).
export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.VITE_API_PROXY || 'http://localhost:4000',
    },
  },
});
