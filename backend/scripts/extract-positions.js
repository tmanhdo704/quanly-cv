// Đọc bộ tiêu chí KPI theo vị trí việc làm (bản Word, mỗi vị trí một thư mục UBNDLDxx_...) và ghi ra
// src/data/positions.json: tên vị trí, 6 trục (khoảng mã, điểm tối đa) và danh mục mã công việc (Mẫu số 01).
//
//   node scripts/extract-positions.js "<thư mục 02_Khoi_UBND_48_vi_tri_Word>" ["<thư mục 04_Khoi_UBND_48_vi_tri_Excel>"]
//
// Vị trí thiếu bản Word thì đọc danh mục từ bản Excel (sheet DM_Cong_viec và 03_Tong_hop_KPI_E) nếu có.
// Chỉ lấy các vị trí thuộc Phòng Văn hóa – Xã hội (POSITIONS bên dưới). Vị trí chưa có file (bản gốc bị mất)
// được dựng tạm từ mẫu chung của chuyên viên và đánh dấu `templated: true` để người dùng biết.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const POSITIONS = [
  { code: 'UBNDLD03', group: 'lanh_dao', short: 'Trưởng phòng' },
  { code: 'UBNDLD04', group: 'lanh_dao', short: 'Phó Trưởng phòng' },
  { code: 'UBNDLD35', group: 'chuyen_vien', short: 'Nội vụ', name: 'Chuyên viên về lĩnh vực nội vụ' },
  {
    code: 'UBNDLD36',
    group: 'chuyen_vien',
    short: 'Lao động – Người có công',
    name: 'Chuyên viên về lĩnh vực lao động, tiền lương, bảo hiểm xã hội, người có công, bình đẳng giới',
    deep: ['lao động, việc làm, tiền lương, bảo hiểm xã hội', 'người có công, bình đẳng giới'], // tên 2 mã chuyên sâu NV12, NV13 khi dựng tạm
  },
  { code: 'UBNDLD37', group: 'chuyen_vien', short: 'Dân tộc – Tôn giáo', name: 'Chuyên viên về lĩnh vực công tác dân tộc, tôn giáo' },
  { code: 'UBNDLD38', group: 'chuyen_vien', short: 'Giáo dục – Đào tạo', name: 'Chuyên viên lĩnh vực giáo dục và đào tạo' },
  {
    code: 'UBNDLD39',
    group: 'chuyen_vien',
    short: 'Văn hoá – Thể thao – Du lịch',
    name: 'Chuyên viên về lĩnh vực văn hóa, gia đình, thể dục, thể thao, du lịch, quảng cáo',
    deep: ['văn hóa, gia đình', 'thể dục, thể thao, du lịch, quảng cáo'], // tên 2 mã chuyên sâu NV12, NV13 khi dựng tạm
  },
  {
    code: 'UBNDLD40',
    group: 'chuyen_vien',
    short: 'Thông tin cơ sở – Báo chí',
    name: 'Chuyên viên về lĩnh vực phát thanh truyền hình, báo chí, thông tin cơ sở, thông tin đối ngoại',
    deep: ['phát thanh, truyền hình, báo chí', 'thông tin cơ sở, thông tin đối ngoại'], // tên 2 mã chuyên sâu NV12, NV13 khi dựng tạm
  },
  {
    code: 'UBNDLD41',
    group: 'chuyen_vien',
    short: 'Khoa học – Công nghệ',
    name: 'Chuyên viên về lĩnh vực nghiên cứu khoa học, phát triển công nghệ, đổi mới sáng tạo, sở hữu trí tuệ',
    deep: ['khoa học, công nghệ', 'đổi mới sáng tạo, sở hữu trí tuệ'], // tên 2 mã chuyên sâu NV12, NV13 khi dựng tạm
  },
  {
    code: 'UBNDLD42',
    group: 'chuyen_vien',
    short: 'Công nghệ thông tin – Chuyển đổi số',
    name: 'Chuyên viên về quản lý ứng dụng công nghệ thông tin và chuyển đổi số',
  },
  { code: 'UBNDLD43', group: 'chuyen_vien', short: 'Y tế', name: 'Chuyên viên lĩnh vực y tế' },
];
// Mẫu chung dùng cho vị trí bị thiếu file: cấu trúc chuyên viên giống nhau, chỉ khác tên lĩnh vực.
const TEMPLATE_FROM = 'UBNDLD38';

const LEVEL_RE = /^N[1-5]$/;
const clean = (s) => s.replace(/\s+/g, ' ').trim();
const decode = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Các bảng trong file .docx: mảng bảng → mảng dòng → mảng chữ trong từng ô. */
async function docxTables(file) {
  const zip = await JSZip.loadAsync(await fs.readFile(file));
  const xml = await zip.file('word/document.xml').async('string');
  const tables = [];
  for (const t of xml.split('<w:tbl>').slice(1)) {
    const body = t.split('</w:tbl>')[0];
    const rows = [];
    for (const r of body.split(/<w:tr[ >]/).slice(1)) {
      const cells = r.split(/<w:tc[ >]/).slice(1).map((c) => {
        const paras = c.split('</w:p>').map((p) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''));
        return clean(decode(paras.filter(Boolean).join(' ')));
      });
      rows.push(cells);
    }
    tables.push(rows);
  }
  return tables;
}

const num = (s) => Number(String(s).replace(',', '.'));

async function readPosition(dir) {
  const files = await fs.readdir(dir);
  const f01 = files.find((f) => f.startsWith('01_'));
  const f03 = files.find((f) => f.startsWith('03_'));
  if (!f01 || !f03) return null;

  const jobs = [];
  let name = null;
  for (const table of await docxTables(path.join(dir, f01))) {
    for (const row of table) {
      if (row[0] === 'Tên vị trí việc làm' && row[1]) name = row[1];
      // Mã CV | Trục | Nhiệm vụ | Sản phẩm | Đơn vị tính | Tần suất | Mức độ | Điểm CV | Hệ số
      if (/^[A-ZĐ]{2}\d{2}$/.test(row[0]) && LEVEL_RE.test(row[6] ?? '')) {
        jobs.push({
          code: row[0],
          axis: Number(row[1]),
          name: row[2],
          output: row[3],
          unit: row[4],
          frequency: row[5],
          level: row[6],
        });
      }
    }
  }

  const axes = [];
  for (const table of await docxTables(path.join(dir, f03))) {
    for (const row of table) {
      // Trục | Tên trục | Mã CV nguồn | KL giao | KL HT | A | B | C | D | KPI | Điểm tối đa | Điểm tạm
      const m = (row[2] ?? '').match(/^([A-ZĐ]{2})\d{2}\s*-\s*[A-ZĐ]{2}\d{2}$/);
      if (/^[1-6]$/.test(row[0]) && m) {
        axes.push({ no: Number(row[0]), name: row[1], prefix: m[1], range: row[2].replace(/\s+/g, ''), maxPoints: num(row.at(-2) || row[10]) });
      }
    }
  }
  return { name, axes, jobs };
}

/** Chữ trong các ô của một sheet Excel (dạng inlineStr): mảng dòng → { cột: chữ }. */
function sheetRows(xml) {
  return xml.split(/<(?:x:)?row[ >]/).slice(1).map((r) => {
    const cells = {};
    for (const m of r.matchAll(/<(?:x:)?c r="([A-Z]+)\d+"[^>]*?(?:\/>|>([\s\S]*?)<\/(?:x:)?c>)/g)) {
      const t = [...(m[2] ?? '').matchAll(/<(?:x:)?t(?: [^>]*)?>([^<]*)<\/(?:x:)?t>/g)].map((x) => x[1]).join('');
      const v = (m[2] ?? '').match(/<(?:x:)?v>([^<]*)<\/(?:x:)?v>/)?.[1];
      cells[m[1]] = clean(decode(t || v || ''));
    }
    return cells;
  });
}

async function readPositionFromExcel(file) {
  const zip = await JSZip.loadAsync(await fs.readFile(file));
  const wb = await zip.file('xl/workbook.xml').async('string');
  const names = [...wb.matchAll(/<(?:x:)?sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]);
  const sheet = async (name) => zip.file(`xl/worksheets/sheet${names.indexOf(name) + 1}.xml`).async('string');
  const jobs = [];
  for (const c of sheetRows(await sheet('DM_Cong_viec'))) {
    if (/^[A-ZĐ]{2}\d{2}$/.test(c.A ?? '') && LEVEL_RE.test(c.G ?? '')) {
      jobs.push({ code: c.A, axis: Number(c.B), name: c.C, output: c.D, unit: c.E, frequency: c.F, level: c.G });
    }
  }
  const axes = [];
  for (const c of sheetRows(await sheet('03_Tong_hop_KPI_E'))) {
    const m = (c.C ?? '').match(/^([A-ZĐ]{2})\d{2}\s*-\s*[A-ZĐ]{2}\d{2}$/);
    if (/^[1-6]$/.test(c.A ?? '') && m) axes.push({ no: Number(c.A), name: c.B, prefix: m[1], range: c.C.replace(/\s+/g, ''), maxPoints: num(c.K) });
  }
  return { name: null, axes, jobs };
}

// Tên xã trong file gốc ghi không thống nhất (Lạc Đạo / Lộc Quang): bỏ tên riêng, giữ "UBND xã".
const stripUnit = (s) => clean(s.replace(/\s*(?:thuộc\s+)?UBND xã (?:Lạc Đạo|Lộc Quang)/g, (m) => (m.includes('thuộc') ? ' thuộc UBND xã' : ' UBND xã')));

/** Bỏ cụm "về Chuyên viên lĩnh vực ..." do mẫu sinh tự động, để tên trục/việc đọc tự nhiên. */
function tidy(text, positionName) {
  if (!positionName) return stripUnit(text);
  const escaped = positionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return stripUnit(
    text
      .replace(new RegExp(`(về|thuộc|trong|thực hiện|quy định về) ${escaped}`, 'g'), '$1 lĩnh vực phụ trách')
      .replace(new RegExp(escaped, 'g'), 'lĩnh vực phụ trách'),
  );
}

async function main() {
  const [root, excelRoot] = process.argv.slice(2);
  if (!root) throw new Error('Truyền đường dẫn thư mục "02_Khoi_UBND_48_vi_tri_Word".');
  const dirs = await fs.readdir(root);
  const excelDirs = excelRoot ? await fs.readdir(excelRoot) : [];
  const out = [];
  const parsed = new Map();
  for (const p of POSITIONS) {
    const dir = dirs.find((d) => d.startsWith(`${p.code}_`));
    let data = dir ? await readPosition(path.join(root, dir)) : null;
    if (!data?.jobs.length) {
      const xdir = excelDirs.find((d) => d.startsWith(`${p.code}_`));
      const xfile = xdir && (await fs.readdir(path.join(excelRoot, xdir))).find((f) => f.endsWith('.xlsx'));
      if (xfile) data = { ...(await readPositionFromExcel(path.join(excelRoot, xdir, xfile))), fromExcel: true };
    }
    if (data && data.jobs.length && data.axes.length === 6) parsed.set(p.code, data);
  }
  const template = parsed.get(TEMPLATE_FROM);
  if (!template) throw new Error(`Thiếu vị trí mẫu ${TEMPLATE_FROM}.`);

  for (const p of POSITIONS) {
    const data = parsed.get(p.code);
    const src = data ?? template;
    const srcName = data ? (data.name ?? p.name) : template.name;
    const name = data?.name ?? p.name;
    const sum = src.axes.reduce((s, a) => s + a.maxPoints, 0);
    if (Math.abs(sum - 70) > 0.01) throw new Error(`${p.code}: tổng điểm tối đa các trục là ${sum}, không phải 70.`);
    out.push({
      code: p.code,
      name,
      short: p.short,
      group: p.group,
      templated: !data,
      note: data ? undefined : `Chưa có file gốc của vị trí này; tạm dựng từ mẫu chung của chuyên viên (${TEMPLATE_FROM}).`,
      axes: src.axes.map((a) => ({ ...a, name: tidy(a.name, srcName) })),
      jobs: src.jobs.map((j) => ({
        ...j,
        // Mã chuyên sâu (NV12, NV13) của mẫu là riêng cho lĩnh vực giáo dục: khi dựng tạm thì đổi thành tên chung.
        name: !data && /chuyên sâu/.test(j.name) ? `Thực hiện nhiệm vụ chuyên sâu về ${p.deep?.[j.code === 'NV12' ? 0 : 1] ?? 'lĩnh vực phụ trách'}` : tidy(j.name, srcName),
        output: stripUnit(j.output ?? ''),
      })),
    });
    console.log(`${p.code} ${data ? (data.fromExcel ? 'đọc từ Excel' : 'đọc từ Word') : 'DỰNG TẠM'}: ${name} — ${src.jobs.length} mã, trục ${src.axes.map((a) => a.maxPoints).join('/')}`);
  }

  const target = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/data/positions.json');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify({ source: 'Bộ tiêu chí đánh giá theo vị trí việc làm – khối UBND cấp xã', positions: out }, null, 1)}\n`);
  console.log(`Đã ghi ${target}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
