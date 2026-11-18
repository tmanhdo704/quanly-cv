import { useState } from 'react';
import { api } from '../api/client.js';
import { toDateInput } from '../labels.js';
import { ErrorBox, Field, Modal, useAction } from './ui.jsx';
import { IconAccept, IconMessage, IconReject } from './icons.jsx';

/** Hộp thoại "Từ chối tiếp nhận": bắt buộc nêu lý do, gửi về người giao việc. */
export function DeclineModal({ task, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Modal title="Từ chối tiếp nhận công việc" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.post(`/tasks/${task.id}/decline`, { reason });
            onDone?.();
            onClose();
          });
        }}
      >
        <p>
          <strong>{task.title}</strong>
        </p>
        <p className="muted small">Lý do sẽ được gửi tới {task.createdBy?.name ?? 'người giao việc'} để xem xét giao lại cho người khác hoặc điều chỉnh.</p>
        <ErrorBox error={error} />
        <Field label="Lý do từ chối *">
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ví dụ: không thuộc mảng em phụ trách; đang xử lý việc gấp khác đến hết tuần…"
            required
            minLength={5}
            autoFocus
          />
        </Field>
        <div className="row">
          <button className="btn btn-danger" disabled={busy || reason.trim().length < 5}>
            Gửi lý do từ chối
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Hộp thoại "Gửi đề nghị" tới người giao việc:
 *  - Xin ý kiến / đề nghị làm rõ → ghi vào phần ý kiến trao đổi của công việc (người giao nhận thông báo);
 *  - Đề nghị gia hạn → tạo đề nghị gia hạn chờ người giao việc xem xét.
 */
export function RequestModal({ task, canExtend = true, onClose, onDone }) {
  const [kind, setKind] = useState('hoi');
  const [content, setContent] = useState('');
  const [newDeadline, setNewDeadline] = useState('');
  const { busy, error, run } = useAction();
  const minDate = toDateInput(new Date(Math.max(new Date(task.deadline).getTime(), Date.now()) + 86400000));

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (kind === 'hoi') await api.post(`/tasks/${task.id}/comments`, { content });
      else await api.post(`/tasks/${task.id}/extensions`, { reason: content, newDeadline });
      onDone?.(kind);
      onClose();
    });
  };

  return (
    <Modal title="Gửi đề nghị tới người giao việc" onClose={onClose}>
      <form onSubmit={submit}>
        <p>
          <strong>{task.title}</strong>
          <span className="muted small"> · người giao việc: {task.createdBy?.name ?? '—'}</span>
        </p>
        <div className="segmented" role="radiogroup" aria-label="Loại đề nghị">
          <label className={kind === 'hoi' ? 'active' : ''}>
            <input type="radio" name="kind" checked={kind === 'hoi'} onChange={() => setKind('hoi')} /> Xin ý kiến / làm rõ
          </label>
          <label className={kind === 'gia_han' ? 'active' : ''} title={canExtend ? '' : 'Đã có đề nghị gia hạn đang chờ xem xét'}>
            <input type="radio" name="kind" checked={kind === 'gia_han'} disabled={!canExtend} onChange={() => setKind('gia_han')} /> Đề nghị gia hạn
          </label>
        </div>
        <ErrorBox error={error} />
        {kind === 'gia_han' && (
          <Field label="Hạn mới đề nghị *">
            <input type="date" min={minDate} value={newDeadline} onChange={(e) => setNewDeadline(e.target.value)} required />
          </Field>
        )}
        <Field label={kind === 'hoi' ? 'Nội dung xin ý kiến *' : 'Lý do đề nghị gia hạn *'}>
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={kind === 'hoi' ? 'Ví dụ: Anh/chị cho em xin mẫu báo cáo năm trước…' : 'Ví dụ: chờ số liệu của các thôn gửi về…'}
            required
            minLength={kind === 'gia_han' ? 5 : 1}
            autoFocus
          />
        </Field>
        <div className="row">
          <button className="btn btn-primary" disabled={busy || !content.trim() || (kind === 'gia_han' && !newDeadline)}>
            Gửi đề nghị
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Ba nút phản hồi việc vừa được giao: Tiếp nhận / Từ chối tiếp nhận / Gửi đề nghị. */
export function RespondButtons({ task, canExtend = true, onChanged, compact = false }) {
  const [modal, setModal] = useState(null);
  const [sent, setSent] = useState(null);
  const { busy, error, run } = useAction();
  const accept = () =>
    run(async () => {
      await api.post(`/tasks/${task.id}/accept`);
      onChanged?.();
    });
  return (
    <div className="respond">
      <ErrorBox error={error} />
      {sent && <div className="alert alert-ok small">{sent === 'hoi' ? 'Đã gửi ý kiến tới người giao việc.' : 'Đã gửi đề nghị gia hạn, chờ xem xét.'}</div>}
      <div className="row">
        <button className={`btn btn-primary ${compact ? 'btn-small' : ''}`} disabled={busy} onClick={accept}>
          <IconAccept size={16} />
          Tiếp nhận
        </button>
        <button className={`btn btn-danger-outline ${compact ? 'btn-small' : ''}`} disabled={busy} onClick={() => setModal('decline')}>
          <IconReject size={16} />
          Từ chối tiếp nhận
        </button>
        <button className={`btn ${compact ? 'btn-small' : ''}`} disabled={busy} onClick={() => setModal('request')}>
          <IconMessage size={16} />
          Gửi đề nghị
        </button>
      </div>
      {modal === 'decline' && <DeclineModal task={task} onClose={() => setModal(null)} onDone={onChanged} />}
      {modal === 'request' && (
        <RequestModal
          task={task}
          canExtend={canExtend}
          onClose={() => setModal(null)}
          onDone={(kind) => {
            setSent(kind);
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}
