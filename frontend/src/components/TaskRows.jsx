import { LEVELS, todayInput } from '../labels.js';
import { IconPlus } from './icons.jsx';

export const emptyRow = () => ({ key: Math.random().toString(36).slice(2), title: '', assignee: '', deadline: '', level: '' }); // mức độ để trống, người giao tự chọn

/**
 * Bảng nhập nhiều công việc một lúc (giao việc từ văn bản đến, không dùng ở màn giao việc trực tiếp).
 */
export function TaskRows({ rows, setRows, users, defaultDeadline }) {
  const update = (key, field, value) => setRows(rows.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  const remove = (key) => setRows(rows.length > 1 ? rows.filter((r) => r.key !== key) : rows);
  return (
    <div className="task-rows">
      <div className="table-wrap">
        <table className="data-table responsive">
          <thead>
            <tr>
              <th className="stt">STT</th>
              <th>Nội dung công việc *</th>
              <th>Người thực hiện *</th>
              <th>Hạn xử lý</th>
              <th>Mức độ *</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key}>
                <td className="stt">{i + 1}</td>
                <td className="col-title">
                  <input
                    value={r.title}
                    onChange={(e) => update(r.key, 'title', e.target.value)}
                    aria-label={`Nội dung công việc dòng ${i + 1}`}
                    required
                  />
                  {r.catalogItem && (
                    <div className="small">
                      Danh mục: {r.catalogItem.label}
                      {r.catalogItem.complexity ? ` (${r.catalogItem.complexity}${r.catalogItem.points ? `, ${r.catalogItem.points} điểm` : ''})` : ''}{' '}
                      <button type="button" className="link small" onClick={() => update(r.key, 'catalogItem', null)}>
                        Bỏ
                      </button>
                    </div>
                  )}
                  {r.reasons?.length > 0 && (
                    <ul className="suggest-why">
                      {r.reasons.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  )}
                </td>
                <td data-label="Người thực hiện">
                  <select value={r.assignee} onChange={(e) => update(r.key, 'assignee', e.target.value)} required aria-label={`Người thực hiện dòng ${i + 1}`}>
                    <option value="">— Chọn —</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td data-label="Hạn xử lý">
                  <input
                    type="date"
                    min={todayInput()}
                    value={r.deadline}
                    onChange={(e) => update(r.key, 'deadline', e.target.value)}
                    aria-label={`Hạn xử lý dòng ${i + 1}`}
                    required={!defaultDeadline}
                  />
                </td>
                <td data-label="Mức độ">
                  <select value={r.level} onChange={(e) => update(r.key, 'level', e.target.value)} required aria-label={`Mức độ dòng ${i + 1}`}>
                    <option value="">— Chọn —</option>
                    {LEVELS.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </td>
                <td data-label="">
                  <button type="button" className="btn btn-small btn-danger-outline" onClick={() => remove(r.key)} disabled={rows.length === 1} title="Xoá dòng">
                    Xoá
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button type="button" className="btn" onClick={() => setRows([...rows, emptyRow()])}>
          <IconPlus size={16} />
          Thêm dòng công việc
        </button>
      </div>
    </div>
  );
}

/** Chuyển các dòng đã nhập thành dữ liệu gửi API (bỏ dòng trống hoàn toàn). */
export const rowsToPayload = (rows) =>
  rows
    .filter((r) => r.title.trim() || r.assignee)
    .map((r) => ({ title: r.title.trim(), assignee: r.assignee, deadline: r.deadline || undefined, level: r.level, catalogItem: r.catalogItem?.id }));

/** Báo dòng nào chưa chọn mức độ (chỉ xét dòng có nhập), không có lỗi thì trả null. */
export const rowsError = (rows) => {
  const bad = rows.map((r, i) => (r.title.trim() || r.assignee) && !r.level ? i + 1 : 0).filter(Boolean);
  return bad.length ? new Error(`Chọn mức độ cho dòng ${bad.join(', ')}.`) : null;
};
