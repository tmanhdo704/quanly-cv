/**
 * Nút "Điền theo Quản lý" (bookmarklet) dùng trên màn hình Chuyển xử lý của DNIS.
 *
 * Lãnh đạo mở văn bản đến trên DNIS, bấm "Chuyển xử lý" như thường lệ, rồi bấm nút trên thanh dấu trang.
 * Nút đọc mã/số ký hiệu văn bản đang mở và danh sách cán bộ trong cây chọn người nhận, mở trang "Điền sang DNIS"
 * của phần mềm. Phần mềm trả về bản điền theo việc đã chia; nút tích người xử lý chính, phối hợp, điền nội dung và hạn.
 * Nút KHÔNG bấm Chuyển/Lưu: lãnh đạo tự kiểm tra rồi bấm Chuyển trên DNIS.
 *
 * Trao đổi tin nhắn:
 *   phần mềm → DNIS  { type: READY }
 *   DNIS → phần mềm  { type: ASK, doc: { dnisId, number, summary, issuedDate }, people: [{ u, name }] }
 *   phần mềm → DNIS  { type: PLAN, xlc: u | '', ph: [u], comment, deadline: 'dd/mm/yyyy' }
 *   DNIS → phần mềm  { type: DONE, filled: [mô tả], problems: [mô tả] }
 *
 * Màn hình Chuyển xử lý (VNPT iOffice, modal #modalNewVanBan): #txt_id (mã văn bản đến), #txt_so (số ký hiệu),
 * #txt_ngay_vanban, #txtCommentBanHanh (nội dung xử lý), #txtHanXuLyBanHanh (hạn, dd/mm/yyyy); bảng #dt_basic_test mỗi
 * cán bộ một dòng, ô tích có value = tên đăng nhập DNIS: input.rd_unit_emp (xử lý chính), input.chk_unit_emp_xuly (phối hợp).
 */

export const FILL_MSG = { READY: 'qlcv-fill1-ready', ASK: 'qlcv-fill1-ask', PLAN: 'qlcv-fill1-plan', DONE: 'qlcv-fill1-done' };
export const FILL_PATH = '/van-ban/dien-dnis';

/* eslint-disable no-var */
function dnisFill(APP, PATH, M) {
  var found = null;
  var walk = function (w) {
    var d;
    try {
      d = w.document;
      if (!d || !d.body) return;
    } catch (e) {
      return;
    }
    var ta = d.getElementById('txtCommentBanHanh');
    var grid = d.getElementById('dt_basic_test');
    var modal = d.getElementById('modalNewVanBan');
    var open = modal && w.getComputedStyle(modal).display !== 'none';
    if (!found && ta && grid && open) found = { w: w, d: d };
    for (var f = 0; f < w.frames.length; f++) walk(w.frames[f]);
  };
  walk(window);
  if (!found) {
    alert('Chưa thấy màn hình Chuyển xử lý.\nTrên DNIS: mở văn bản đến, bấm nút "Chuyển xử lý", rồi bấm lại nút "Điền theo Quản lý".');
    return;
  }
  var d = found.d;
  var w = found.w;
  var val = function (id) {
    var el = d.getElementById(id);
    return el ? String(el.value || el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  };
  var people = [];
  var boxes = d.querySelectorAll('#dt_basic_test input.rd_unit_emp');
  for (var i = 0; i < boxes.length; i++) {
    var tr = boxes[i].closest('tr');
    if (!tr || tr.getAttribute('isunit') === '1' || boxes[i].getAttribute('isunit') === '1') continue;
    var label = tr.querySelector('td label');
    people.push({ u: boxes[i].value, name: label ? label.textContent.replace(/\s+/g, ' ').trim() : '' });
  }
  var ask = {
    type: M.ASK,
    doc: { dnisId: val('txt_id'), number: val('txt_so') || val('soKyHieuBanHanh'), summary: val('trichYeuBanHanh').slice(0, 300), issuedDate: val('txt_ngay_vanban') },
    people: people.slice(0, 3000),
  };

  var pick = function (sel, u) {
    var list = d.querySelectorAll(sel);
    for (var j = 0; j < list.length; j++) if (list[j].value === u && list[j].getAttribute('isunit') !== '1') return list[j];
    return null;
  };
  var nameOf = function (u) {
    for (var j = 0; j < people.length; j++) if (people[j].u === u) return people[j].name;
    return u;
  };
  var tick = function (el) {
    if (!el.checked) el.click(); // click() chạy đúng xử lý onchange của DNIS
    var row = el.closest('tr');
    if (row) row.style.background = '#fff3b0';
  };
  var setField = function (el, v) {
    var $ = w.jQuery;
    if ($) $(el).val(v).trigger('change');
    else {
      el.value = v;
      el.dispatchEvent(new w.Event('change', { bubbles: true }));
    }
  };
  var apply = function (p) {
    var filled = [];
    var problems = [];
    if (p.xlc) {
      var x = pick('#dt_basic_test input.rd_unit_emp', p.xlc);
      if (x) {
        tick(x);
        filled.push('Xử lý chính: ' + nameOf(p.xlc));
      } else problems.push('Không thấy ' + p.xlc + ' trong cột Xử lý chính');
    }
    var phNames = [];
    for (var k = 0; k < (p.ph || []).length; k++) {
      var y = pick('#dt_basic_test input.chk_unit_emp_xuly', p.ph[k]);
      if (y) {
        tick(y);
        phNames.push(nameOf(p.ph[k]));
      } else problems.push('Không thấy ' + p.ph[k] + ' trong cột Phối hợp xử lý');
    }
    if (phNames.length) filled.push('Phối hợp: ' + phNames.join(', '));
    var ta = d.getElementById('txtCommentBanHanh');
    if (p.comment && ta) {
      var cur = String(ta.value || '').trim();
      if (!cur || cur === String(p.comment).trim()) {
        if (!cur) setField(ta, p.comment);
        filled.push('Nội dung xử lý');
      } else problems.push('Ô Nội dung xử lý đã có chữ nên giữ nguyên');
    }
    var dl = d.getElementById('txtHanXuLyBanHanh');
    if (p.deadline && dl) {
      setField(dl, p.deadline);
      filled.push('Hạn xử lý: ' + p.deadline);
    }
    var old = d.getElementById('qlcv-fill-note');
    if (old) old.parentNode.removeChild(old);
    var note = d.createElement('div');
    note.id = 'qlcv-fill-note';
    note.style.cssText = 'background:#fff7d6;border:1px solid #e0b100;border-radius:6px;padding:8px 12px;margin:6px 0;font-size:14px;color:#3d3000';
    note.textContent =
      'Quản lý công việc đã điền: ' + (filled.join('; ') || 'không có gì') + '.' + (problems.length ? ' Lưu ý: ' + problems.join('; ') + '.' : '') + ' Kiểm tra lại rồi tự bấm Chuyển.';
    var body = d.querySelector('#modalNewVanBan .modal-body') || d.getElementById('s2VBDen');
    if (body) body.insertBefore(note, body.firstChild);
    return { filled: filled, problems: problems };
  };

  if (window.__qlcvFillH) window.removeEventListener('message', window.__qlcvFillH);
  window.__qlcvFillH = function (e) {
    if (e.origin !== APP || !e.data) return;
    var src = e.source;
    if (e.data.type === M.READY) src.postMessage(ask, APP);
    else if (e.data.type === M.PLAN) {
      var r = apply(e.data);
      src.postMessage({ type: M.DONE, filled: r.filled, problems: r.problems }, APP);
    }
  };
  window.addEventListener('message', window.__qlcvFillH);
  var win = window.open(APP + PATH, 'qlcv-dnis-dien');
  if (!win) alert('Trình duyệt đã chặn cửa sổ mới. Hãy cho phép cửa sổ bật lên (popup) với trang DNIS rồi bấm lại.');
}
/* eslint-enable no-var */

/** Địa chỉ javascript: của nút "Điền theo Quản lý". */
export function fillBookmarkletHref(appOrigin) {
  const code = `(${dnisFill.toString()})(${JSON.stringify(appOrigin)},${JSON.stringify(FILL_PATH)},${JSON.stringify(FILL_MSG)});void 0`;
  return `javascript:${encodeURIComponent(code.replace(/\n\s*/g, '\n'))}`;
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Kiểm tra gói ASK từ DNIS, giới hạn kích thước. */
export function askFromMessage(data) {
  if (!data || data.type !== FILL_MSG.ASK || !data.doc) return null;
  const people = (Array.isArray(data.people) ? data.people : [])
    .slice(0, 3000)
    .map((p) => ({ u: str(p?.u, 100).toLowerCase(), name: str(p?.name, 200) }))
    .filter((p) => /^[a-z0-9._-]{2,100}$/.test(p.u));
  const dnisId = str(data.doc.dnisId, 20);
  return {
    doc: { dnisId: /^\d+$/.test(dnisId) ? dnisId : '', number: str(data.doc.number, 100), issuedDate: str(data.doc.issuedDate, 20) },
    summary: str(data.doc.summary, 300),
    people,
  };
}

export function doneFromMessage(data) {
  if (!data || data.type !== FILL_MSG.DONE) return null;
  const list = (v) => (Array.isArray(v) ? v.slice(0, 30).map((x) => str(x, 300)) : []);
  return { filled: list(data.filled), problems: list(data.problems) };
}
