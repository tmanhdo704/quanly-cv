// Chế độ sáng / tối. Chạy trước khi vẽ trang để không nháy nền sáng; là tệp riêng vì CSP chặn script viết thẳng trong HTML.
(function () {
  var KEY = 'qlcv.theme';
  var root = document.documentElement;
  var system = window.matchMedia('(prefers-color-scheme: dark)');
  function get() {
    try {
      var v = localStorage.getItem(KEY);
      return v === 'toi' || v === 'may' ? v : 'sang';
    } catch (e) {
      return 'sang';
    }
  }
  function apply() {
    var v = get();
    if (v === 'toi' || (v === 'may' && system.matches)) root.dataset.theme = 'dark';
    else delete root.dataset.theme;
  }
  window.appTheme = {
    get: get,
    set: function (v) {
      try {
        localStorage.setItem(KEY, v);
      } catch (e) {
        /* trình duyệt chặn lưu: chỉ giữ mặc định */
      }
      apply();
    },
  };
  system.addEventListener('change', apply);
  window.addEventListener('storage', apply); // đổi ở thẻ khác
  // In ra giấy luôn dùng bản sáng.
  window.addEventListener('beforeprint', function () {
    delete root.dataset.theme;
  });
  window.addEventListener('afterprint', apply);
  apply();
})();
