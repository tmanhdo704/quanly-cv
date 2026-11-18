import { useSearchParams } from 'react-router-dom';
import { Empty, Loading } from '../components/ui.jsx';
import { usePositions } from '../framework.js';
import { LEVEL_LABELS } from '../labels.js';
import { CatalogTabs } from './Catalog.jsx';

/** Khung vị trí việc làm (tham khảo): 6 trục và danh mục công việc mẫu (Mẫu số 01). */
export function Positions() {
  const positions = usePositions();
  const [params, setParams] = useSearchParams();
  const code = params.get('code') || 'UBNDLD38';
  if (positions.loading) return <Loading />;
  const p = positions.map.get(code) ?? positions.items[0];
  return (
    <div>
      <CatalogTabs />
      <div className="page-head">
        <div>
          <h1>Khung vị trí việc làm</h1>
          <p className="muted small">
            Tài liệu tham khảo từ Bộ tiêu chí đánh giá theo vị trí việc làm: các nhóm công việc và sản phẩm của từng vị trí. Ứng dụng không dùng mã này
            khi chấm điểm.
          </p>
        </div>
        <select value={p?.code} onChange={(e) => setParams({ code: e.target.value }, { replace: true })} aria-label="Vị trí việc làm">
          {positions.items.map((x) => (
            <option key={x.code} value={x.code}>
              {x.code} – {x.short || x.name}
              {x.templated ? ' (dựng tạm)' : ''}
            </option>
          ))}
        </select>
      </div>
      {p ? (
        <>
          <div className="card">
            <h2>{p.name}</h2>
            <p className="muted small">
              Mã {p.code} · {p.group === 'lanh_dao' ? 'Lãnh đạo phòng' : 'Chuyên viên'} · {p.jobs.length} mã công việc
            </p>
            {p.templated && <div className="alert alert-info">{p.note} Khi có file gốc của vị trí này, chạy lại bước trích xuất để thay bằng bản chuẩn.</div>}
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Trục</th>
                    <th>Tên trục</th>
                    <th>Khoảng mã</th>
                    <th className="num">Điểm tối đa</th>
                  </tr>
                </thead>
                <tbody>
                  {p.axes.map((a) => (
                    <tr key={a.no}>
                      <td>{a.no}</td>
                      <td>{a.name}</td>
                      <td>{a.range}</td>
                      <td className="num">{a.maxPoints}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>
                      <strong>Tổng</strong>
                    </td>
                    <td className="num">
                      <strong>{p.axes.reduce((s, a) => s + a.maxPoints, 0)}</strong>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
          <div className="axis-list">
            {p.axes.map((a) => (
              <section key={a.no} className="card axis-card">
                <h3>
                  Trục {a.no}. {a.name} <span className="muted small">({a.maxPoints} điểm)</span>
                </h3>
                <div className="table-wrap">
                  <table className="data-table job-table">
                    <thead>
                      <tr>
                        <th>Mã</th>
                        <th>Nhiệm vụ/công việc</th>
                        <th>Đơn vị tính</th>
                        <th>Mức độ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.jobs
                        .filter((j) => j.axis === a.no)
                        .map((j) => (
                          <tr key={j.code}>
                            <td>
                              <span className="code-pill">{j.code}</span>
                            </td>
                            <td>
                              {j.name}
                              <div className="muted small">{j.frequency}</div>
                            </td>
                            <td>{j.unit}</td>
                            <td title={LEVEL_LABELS[j.level]}>{j.level}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        </>
      ) : (
        <Empty>Chưa có khung vị trí việc làm.</Empty>
      )}
    </div>
  );
}
