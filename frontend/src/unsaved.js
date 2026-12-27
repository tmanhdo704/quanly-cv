import { useEffect } from 'react';

// Các biểu mẫu dài đang có phần chưa lưu (phiếu tự chấm): hỏi lại trước khi rời.
const dirtyForms = new Set();
const QUESTION = 'Phần vừa nhập chưa lưu, rời đi sẽ mất. Vẫn rời?';

/** true nếu không có gì chưa lưu, hoặc người dùng đồng ý bỏ. */
export const okToLeave = () => dirtyForms.size === 0 || window.confirm(QUESTION);

/** Biểu mẫu báo mình đang có phần chưa lưu: chặn bấm sang trang khác, đóng thẻ trình duyệt. */
export function useUnsaved(dirty) {
  useEffect(() => {
    if (!dirty) return undefined;
    const me = {};
    dirtyForms.add(me);
    const onClick = (e) => {
      const link = e.target.closest?.('a[href]');
      if (!link || link.target === '_blank' || link.hasAttribute('download') || e.metaKey || e.ctrlKey) return;
      if (okToLeave()) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onUnload = (e) => e.preventDefault();
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      dirtyForms.delete(me);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);
}
