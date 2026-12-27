import React from 'react';

/** Một trang bị lỗi khi hiển thị thì chỉ trang đó báo lỗi, menu vẫn dùng được (không trắng cả màn hình). Đổi trang thì tự thử lại. */
export default class ErrorBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card">
        <h1>Trang này đang gặp lỗi</h1>
        <p>Dữ liệu đã lưu không bị ảnh hưởng. Tải lại trang để tiếp tục; nếu vẫn lỗi, báo cho quản trị hệ thống.</p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Tải lại trang
          </button>
        </div>
      </div>
    );
  }
}
