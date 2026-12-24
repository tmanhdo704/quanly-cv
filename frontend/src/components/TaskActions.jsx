import { useState } from 'react';
import { api } from '../api/client.js';
import { ErrorBox, Field, Modal, useAction } from './ui.jsx';

// Giao việc là tự nhận: không có Tiếp nhận, Từ chối, Đề nghị gia hạn (bỏ 12/2026). Gửi ý kiến chỉ còn khi đề nghị ghi nhận việc đang chờ duyệt.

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
        <Field label="Nội dung ý kiến *">
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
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
