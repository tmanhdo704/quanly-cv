/** Loại file xem được ngay trong phần mềm (theo đuôi file); null = phải tải về (.doc, .xls, .ppt, .zip…). */
const KINDS = {
  pdf: ['pdf'],
  anh: ['png', 'jpg', 'jpeg', 'gif', 'webp'],
  word: ['docx'],
  excel: ['xlsx'],
  chu: ['txt', 'csv'],
};

export function fileKind(name) {
  const ext = /\.([a-z0-9]+)$/i.exec(name ?? '')?.[1].toLowerCase();
  return Object.keys(KINDS).find((k) => KINDS[k].includes(ext)) ?? null;
}
