import { useState } from 'react';
import { api } from '../api/client.js';
import { ErrorBox, Field, Modal, useAction } from './ui.jsx';
import { IconAccept, IconMessage } from './icons.jsx';

// Đã bỏ "Từ chối tiếp nhận" và "Đề nghị gia hạn" (12/2026): việc đã giao là phải làm, hạn giao đủ dài.
// Bỏ cả chức năng ở máy chủ; việc mới chỉ còn Tiếp nhận và Gửi ý kiến (việc từ DNIS vào thẳng Đang thực hiện, không cần Tiếp nhận).
// Gửi ý kiến được cả sau khi đã nhận: thấy việc chưa hợp lý thì báo để lãnh đạo sửa (hạn, nội dung, người làm).

/** Hộp thoại "Gửi ý kiến" tới người giao việc: ghi vào phần ý kiến trao đổi của công việc (người giao nhận thông báo). */
export function RequestModal({ task, onClose, onDone }) {
  const [content, setContent] = useState('');
  const { busy, error, run } = useAction();

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post(`/tasks/${task.id}/comments`, { content });
      onDone?.('hoi');
      onClose();
    });
  };

  return (
    <Modal title="Gửi ý kiến cho người giao việc" onClose={onClose}>
      <form onSubmit={submit}>
        <p>
          <strong>{task.title}</strong>
          <span className="muted small"> · người giao việc: {task.createdBy?.name ?? '—'}</span>
        </p>
        <ErrorBox error={error} />
        <Field label="Nội dung ý kiến *" hint="Thấy việc chưa hợp lý (hạn xử lý, nội dung, người làm, thiếu tài liệu) thì ghi rõ để lãnh đạo điều chỉnh.">
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Ví dụ: Cần số liệu của các thôn, đề nghị lùi hạn đến 20/12…"
            required
            autoFocus
          />
        </Field>
        <div className="row">
          <button className="btn btn-primary" disabled={busy || !content.trim()}>
            Gửi
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Nút phản hồi việc vừa được giao: Tiếp nhận / Gửi ý kiến. */
export function RespondButtons({ task, onChanged, compact = false }) {
  const [modal, setModal] = useState(null);
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const accept = () =>
    run(async () => {
      await api.post(`/tasks/${task.id}/accept`);
      onChanged?.();
    });
  return (
    <div className="respond">
      <ErrorBox error={error} />
      {sent && <div className="alert alert-ok small">Đã gửi ý kiến tới người giao việc.</div>}
      <div className="row">
        <button className={`btn btn-primary ${compact ? 'btn-small' : ''}`} disabled={busy} onClick={accept}>
          <IconAccept size={16} />
          Tiếp nhận
        </button>
        <button className={`btn ${compact ? 'btn-small' : ''}`} disabled={busy} onClick={() => setModal('request')}>
          <IconMessage size={16} />
          Gửi ý kiến
        </button>
      </div>
      {modal === 'request' && (
        <RequestModal
          task={task}
          onClose={() => setModal(null)}
          onDone={() => {
            setSent(true);
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}
