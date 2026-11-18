import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorBox, Loading, useAction, useApi } from '../components/ui.jsx';

/** Bảng phân quyền theo nhóm (chỉ admin): bật/tắt từng chức năng cho Lãnh đạo và Chuyên viên. */
export default function Permissions() {
  const data = useApi(() => api.get('/permissions'), []);
  const [matrix, setMatrix] = useState(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (data.data) setMatrix(data.data.matrix);
  }, [data.data]);

  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorBox error={data.error} />;
  if (!matrix) return null;
  const { groups, permissions } = data.data;

  const toggle = (group, key) => {
    setSaved(false);
    setMatrix({ ...matrix, [group]: { ...matrix[group], [key]: !matrix[group][key] } });
  };
  const resetDefaults = () => {
    setSaved(false);
    setMatrix(Object.fromEntries(groups.map((g) => [g.key, Object.fromEntries(permissions.map((p) => [p.key, p.defaults[g.key]]))])));
  };
  const changed = JSON.stringify(matrix) !== JSON.stringify(data.data.matrix);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Phân quyền theo nhóm</h1>
          <p className="muted">Bật hoặc tắt từng chức năng cho nhóm Lãnh đạo và nhóm Chuyên viên. Thay đổi có hiệu lực ngay sau khi lưu.</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {saved && !changed && <div className="alert alert-ok">Đã lưu phân quyền.</div>}
      <div className="table-wrap">
        <table className="data-table perm-table">
          <thead>
            <tr>
              <th>Chức năng</th>
              {groups.map((g) => (
                <th key={g.key} className="perm-col">
                  {g.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {permissions.map((p) => (
              <tr key={p.key}>
                <td>{p.label}</td>
                {groups.map((g) => (
                  <td key={g.key} className="perm-col">
                    <input
                      type="checkbox"
                      checked={matrix[g.key][p.key]}
                      onChange={() => toggle(g.key, p.key)}
                      aria-label={`${p.label} – ${g.label}`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button
          className="btn btn-primary"
          disabled={busy || !changed}
          onClick={() =>
            run(async () => {
              await api.put('/permissions', matrix);
              await data.reload();
              setSaved(true);
            })
          }
        >
          {busy ? 'Đang lưu…' : 'Lưu phân quyền'}
        </button>
        <button className="btn" disabled={busy} onClick={resetDefaults}>
          Khôi phục mặc định
        </button>
        {changed && <span className="muted small">Có thay đổi chưa lưu.</span>}
      </div>
      <div className="card" style={{ marginTop: 'var(--sp-5)' }}>
        <h2>Lưu ý</h2>
        <ul className="muted">
          <li>
            Tài khoản quản trị hệ thống (chuyên viên CNTT) luôn có mọi quyền của lãnh đạo để hỗ trợ, sửa giúp khi cần, cộng thêm quản lý tài khoản và phân quyền.
            Admin không nhận việc và không có trong bảng KPI; mọi thao tác đều ghi tên người làm trong lịch sử công việc.
          </li>
          <li>Mỗi tài khoản thuộc một nhóm (chọn ở trang Quản lý tài khoản). Chức vụ cụ thể (Trưởng phòng, Phó phòng…) chỉ để hiển thị.</li>
          <li>
            "Tự ghi nhận việc" dành cho việc được chuyển qua phần mềm văn bản của tỉnh: chuyên viên tự ghi lại, lãnh đạo phê duyệt kết quả thì mới tính
            KPI.
          </li>
        </ul>
      </div>
    </div>
  );
}
