import { useEffect, useRef, useState } from 'react';

/** Nút kéo lên thanh dấu trang (địa chỉ javascript:), kèm cách sao chép mã khi không kéo được. */
export function BookmarkletLink({ href, label }) {
  const linkRef = useRef(null);
  // Gán href qua DOM: React cảnh báo khi đặt địa chỉ javascript: trực tiếp trong JSX.
  useEffect(() => {
    linkRef.current?.setAttribute('href', href);
  }, [href]);
  return (
    <a
      ref={linkRef}
      className="btn btn-primary bookmarklet-link"
      onClick={(e) => {
        e.preventDefault();
        window.alert('Hãy kéo nút này lên thanh dấu trang (không bấm ở đây). Sau đó bấm nút đó khi đang ở trang DNIS.');
      }}
    >
      {label}
    </a>
  );
}

export function CopyBookmarklet({ href }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
    } catch {
      window.prompt('Sao chép đoạn mã này:', href);
    }
  };
  return (
    <button type="button" className="link-button" onClick={copy}>
      {copied ? 'đã sao chép' : 'sao chép tại đây'}
    </button>
  );
}
