// Chạy trong trang DNIS (world MAIN để gọi được hàm của DNIS). CHỈ ĐỌC: không bấm nút, không gửi gì trên DNIS.
//  1. Đọc các dòng văn bản đến đang có trên màn hình (và các danh sách đã ghi nhớ, nạp lại trong khung ẩn) → gửi sang phần mềm.
//  2. Tải file đính kèm của văn bản mới (giống nút tải file của DNIS) → gửi sang phần mềm.
//  3. Đọc "Tổng hợp ý kiến xử lý" của các văn bản phần mềm đang theo dõi → phần mềm tự giao việc theo bước lãnh đạo chuyển.
(() => {
  if (window.top !== window || window.__qlcvSync) return;
  window.__qlcvSync = true;

  const EVERY = 5 * 60 * 1000; // mỗi 5 phút
  const RELOAD_LIST = 10 * 60 * 1000; // nạp lại danh sách đã ghi nhớ mỗi 10 phút
  const MAX_FILE = 4 * 1024 * 1024; // phần mềm nhận file tối đa ~4 MB mỗi lần gửi
  const TAB = Math.random().toString(36).slice(2);
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ───── gửi sang tiện ích (qua bridge.js) ─────
  const send = (type, data) =>
    new Promise((resolve) => {
      const id = TAB + Math.random().toString(36).slice(2);
      const timer = setTimeout(() => done({ ok: false, error: 'Tiện ích không phản hồi' }), 180000);
      function done(r) {
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        resolve(r || { ok: false, error: 'Không có phản hồi' });
      }
      function onReply(e) {
        if (e.source === window && e.data && e.data.__qlcvReply === id) done(e.data.result);
      }
      window.addEventListener('message', onReply);
      window.postMessage({ __qlcvToBg: id, type, data }, location.origin);
    });

  // ───── chỉ một tab DNIS chạy đồng bộ ─────
  const lock = () => {
    try {
      const cur = JSON.parse(localStorage.getItem('qlcv-sync-lock') || 'null');
      if (cur && cur.tab !== TAB && Date.now() - cur.ts < 2 * EVERY) return false;
      localStorage.setItem('qlcv-sync-lock', JSON.stringify({ tab: TAB, ts: Date.now() }));
      return true;
    } catch (e) {
      return true;
    }
  };
  window.addEventListener('beforeunload', () => {
    try {
      const cur = JSON.parse(localStorage.getItem('qlcv-sync-lock') || 'null');
      if (cur && cur.tab === TAB) localStorage.removeItem('qlcv-sync-lock');
    } catch (e) {
      /* bỏ qua */
    }
  });

  // ───── đọc dòng văn bản đến trong các khung (frame) cùng trang ─────
  const frames = (w, out = []) => {
    try {
      if (w.document && w.document.body) out.push(w);
    } catch (e) {
      return out;
    }
    for (let i = 0; i < w.frames.length; i++) frames(w.frames[i], out);
    return out;
  };

  function rowsIn(doc) {
    const rows = [];
    const g = (tr, n) => clean(tr.getAttribute(n));
    const cell = (tr, cls) => {
      const td = tr.querySelector(`td.${cls}`);
      return td ? clean(td.textContent) : '';
    };
    // Văn bản đến chờ xử lý / mới đến: <tr id="vb_<mã>" so_ky_hieu=…>
    for (const tr of doc.querySelectorAll('tr[id^="vb_"][so_ky_hieu], tr[id^="vb_"][trich_yeu]')) {
      const m = /^vb_(\d+)$/.exec(tr.id);
      if (!m) continue;
      rows.push({
        dnisId: m[1],
        kind: 'pending',
        summary: g(tr, 'trich_yeu'),
        number: g(tr, 'so_ky_hieu'),
        issuedDate: g(tr, 'ngay_van_ban'),
        receivedDate: g(tr, 'ngay_den'),
        issuer: g(tr, 'don_vi_ban_hanh'),
        arrivalNumber: cell(tr, 'sodendi') || cell(tr, 'hide_td_sodendi'),
        deadline: cell(tr, 'vanbanden_hienthi_han_xuly'),
        hasFiles: !!tr.querySelector('a[href*="allFileDownload"], td.files_class a, td.files_class img'),
      });
    }
    // Văn bản đến đã xử lý: <tr id="vanban_id_<mã>" flyid=…>, cột XLC là td.hien_nguoi_xlcc
    for (const tr of doc.querySelectorAll('tr[id^="vanban_id_"]')) {
      const id = g(tr, 'flyid') || tr.id.replace('vanban_id_', '');
      if (!/^\d+$/.test(id) || !(g(tr, 'so_ky_hieu') || g(tr, 'trich_yeu'))) continue;
      if (g(tr, 'congvandendi') && g(tr, 'congvandendi') !== '1') continue; // chỉ văn bản đến
      rows.push({
        dnisId: id,
        kind: 'done',
        summary: g(tr, 'trich_yeu'),
        number: g(tr, 'so_ky_hieu'),
        issuedDate: g(tr, 'ngay_van_ban'),
        receivedDate: g(tr, 'ngay_den'),
        issuer: g(tr, 'don_vi_ban_hanh'),
        arrivalNumber: cell(tr, 'sodendi'),
        xlc: cell(tr, 'hien_nguoi_xlcc'),
        deadline: cell(tr, 'vanbanden_hienthi_han_xuly'),
        hasFiles: !!tr.querySelector('td.files_class a, td.files_class img, a[href*="allFileDownload"]'),
      });
    }
    return rows;
  }

  const scanWindow = (w) => frames(w).flatMap((f) => rowsIn(f.document));

  // Ghi nhớ địa chỉ trang danh sách người dùng đã mở, để sau này tự nạp lại trong khung ẩn.
  function rememberLists() {
    try {
      const urls = JSON.parse(localStorage.getItem('qlcv-list-urls') || '{}');
      for (const f of frames(window)) {
        const r = rowsIn(f.document);
        if (!r.length) continue;
        urls[r[0].kind] = f.location.href;
      }
      localStorage.setItem('qlcv-list-urls', JSON.stringify(urls));
    } catch (e) {
      /* bỏ qua */
    }
  }

  function loadHidden(url) {
    return new Promise((resolve) => {
      const ifr = document.createElement('iframe');
      ifr.style.cssText = 'position:absolute;width:1200px;height:800px;left:-99999px;top:0;visibility:hidden';
      ifr.setAttribute('aria-hidden', 'true');
      ifr.src = url;
      let tries = 0;
      const finish = (rows) => {
        clearInterval(poll);
        setTimeout(() => ifr.remove(), 0);
        resolve(rows);
      };
      const poll = setInterval(() => {
        tries += 1;
        let rows = [];
        try {
          rows = scanWindow(ifr.contentWindow);
        } catch (e) {
          return finish([]);
        }
        if (rows.length || tries > 40) finish(rows); // tối đa ~60 giây
      }, 1500);
      document.body.appendChild(ifr);
    });
  }

  // ───── gọi hàm đọc dữ liệu của DNIS ─────
  const dnisWin = () => frames(window).find((w) => w.NEORemoting && w.DataRemoting) || window;
  const call = (kind, q) =>
    new Promise((resolve, reject) => {
      const w = dnisWin();
      const fn = kind === 'rset' ? w.NEORemoting && w.NEORemoting.getRSet : w.DataRemoting && w.DataRemoting.getDoc;
      if (!fn) return reject(new Error('Trang DNIS chưa sẵn sàng'));
      const timer = setTimeout(() => reject(new Error('DNIS không trả lời (có thể đã hết phiên đăng nhập)')), 30000);
      fn.call(kind === 'rset' ? w.NEORemoting : w.DataRemoting, q, (d) => {
        clearTimeout(timer);
        resolve(d);
      });
    });
  const parse = (d) => {
    if (typeof d !== 'string') return d;
    try {
      return JSON.parse(d);
    } catch (e) {
      try {
        return new (dnisWin().Function)(`return (${d})`)();
      } catch (e2) {
        return null;
      }
    }
  };

  async function logsOf(id) {
    const track = parse(await call('rset', `qlvb.van_ban_den.getDcmTrack("${id}","")`));
    const out = [];
    for (const t of Array.isArray(track) ? track.slice(0, 6) : []) {
      if (!/^\d+$/.test(String(t.doc_id).trim())) continue;
      const html = await call('doc', `qlvb.van_ban_den.getDcmTrackActivitiLog("${String(t.doc_id).trim()}","${t.schema_id}","","","")`);
      if (typeof html === 'string') out.push(html.slice(0, 390000));
    }
    return out;
  }

  // File đính kèm: đúng cách nút tải file của DNIS làm (getFileAttachLst → smartoffice/jbm/download.jsp).
  async function filesOf(id) {
    const w = dnisWin();
    const list = parse(await call('rset', `qlvb.van_ban_den.getFileAttachLst("${id}","${w.config_sort_file || ''}")`)) || [];
    const B = w.Base64_Coder;
    const out = [];
    for (const f of list.slice(0, 10)) {
      let path = String(f.hdd_file || '');
      if (path.indexOf('upload/') < 0) path = B.encode(path);
      const url = new URL(
        `smartoffice/jbm/download.jsp?5E1XCBS.=${encodeURIComponent(B.encode(f.name))}&5FpXTEW.=${path}&TFbm5O..=${B.encode('tailieudientu')}`,
        w.document.baseURI,
      ).href;
      const name = String(f.name || 'tai-lieu');
      try {
        const res = await fetch(url, { credentials: 'include' });
        const mime = (res.headers.get('content-type') || '').split(';')[0];
        if (!res.ok || /text\/html/i.test(mime)) throw new Error('DNIS không trả file');
        const blob = await res.blob();
        if (blob.size > MAX_FILE) {
          out.push({ name, error: 'file lớn hơn 4 MB, tải tay vào phần mềm' });
          continue;
        }
        const b64 = await new Promise((r) => {
          const fr = new FileReader();
          fr.onload = () => r(String(fr.result).split(',')[1] || '');
          fr.readAsDataURL(blob);
        });
        out.push({ name, mime, b64 });
      } catch (e) {
        out.push({ name, error: String(e.message || e) });
      }
    }
    return out;
  }

  // ───── một lượt đồng bộ ─────
  let running = false;
  async function cycle(force) {
    if (running || (!force && !lock())) return;
    running = true;
    const status = { rows: 0, created: 0, tasks: 0, files: 0, errors: [] };
    try {
      if (!dnisWin().NEORemoting) throw new Error('Chưa đăng nhập DNIS trên tab này');
      rememberLists();
      let rows = scanWindow(window);
      const urls = JSON.parse(localStorage.getItem('qlcv-list-urls') || '{}');
      const loaded = JSON.parse(localStorage.getItem('qlcv-list-loaded') || '{}');
      for (const kind of ['pending', 'done']) {
        if (!urls[kind] || rows.some((r) => r.kind === kind) || Date.now() - (loaded[kind] || 0) < RELOAD_LIST) continue;
        loaded[kind] = Date.now();
        localStorage.setItem('qlcv-list-loaded', JSON.stringify(loaded));
        rows = rows.concat(await loadHidden(urls[kind]));
      }
      const seen = new Set();
      rows = rows.filter((r) => !seen.has(r.kind + r.dnisId) && seen.add(r.kind + r.dnisId));
      status.rows = rows.length;
      const scan = await send('scan', { rows: rows.slice(0, 300) });
      if (!scan.ok) throw new Error(scan.error);
      status.created = scan.created || 0;
      for (const id of scan.needFiles || []) {
        for (const f of await filesOf(id)) {
          if (f.error) {
            status.errors.push(`${f.name}: ${f.error}`);
            continue;
          }
          const r = await send('file', { dnisId: id, name: f.name, mime: f.mime, b64: f.b64 });
          if (r.ok) status.files += r.saved || 0;
          else status.errors.push(`${f.name}: ${r.error}`);
        }
      }
      let failed = 0;
      for (const id of scan.watch || []) {
        try {
          const logs = await logsOf(id);
          failed = 0;
          if (logs.length) {
            const r = await send('log', { dnisId: id, logs });
            if (r.ok) status.tasks += (r.created || []).length;
            else status.errors.push(r.error);
          }
        } catch (e) {
          // Một văn bản đọc lỗi thì bỏ qua, đọc tiếp văn bản khác; lỗi 2 lần liền (thường là hết phiên) thì dừng lượt này.
          status.errors.push(String(e.message || e));
          if (++failed >= 2) break;
        }
        await sleep(300); // nhẹ nhàng với máy chủ DNIS
      }
    } catch (e) {
      status.errors.push(String(e.message || e));
    } finally {
      running = false;
      status.errors = status.errors.slice(0, 10);
      await send('status', status);
    }
  }

  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.__qlcvRunNow) cycle(true);
  });
  setTimeout(() => cycle(false), 8000); // để trang DNIS nạp xong danh sách
  setInterval(() => cycle(false), EVERY);
})();
