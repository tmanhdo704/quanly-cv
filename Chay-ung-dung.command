#!/bin/zsh
# Bấm đúp file này để bật app Quản lý công việc trên máy.
# Giữ cửa sổ Terminal mở trong lúc dùng. Đóng cửa sổ (hoặc bấm Ctrl+C) để tắt app.
cd "$(dirname "$0")"
export PATH="$HOME/.local/node/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  echo "Chưa cài Node.js nên không chạy được. Bấm phím bất kỳ để đóng."
  read -k1
  exit 1
fi
if [ ! -f backend/.env ]; then
  echo "Thiếu file backend/.env (chuỗi kết nối MongoDB). Xem README.md. Bấm phím bất kỳ để đóng."
  read -k1
  exit 1
fi

[ -d backend/node_modules ] || (cd backend && npm ci) || exit 1
[ -d frontend/node_modules ] || (cd frontend && npm ci) || exit 1

echo "Đang chuẩn bị giao diện…"
if ! (cd frontend && npm run build >/dev/null 2>&1); then
  echo "Lỗi khi dựng giao diện. Bấm phím bất kỳ để đóng."
  read -k1
  exit 1
fi

PORT=4000
echo ""
echo "  App đang chạy tại: http://localhost:$PORT"
echo "  Giữ cửa sổ này mở trong lúc dùng. Đóng cửa sổ để tắt app."
echo ""
( sleep 4; open "http://localhost:$PORT" ) &
cd backend && FRONTEND_DIST=../frontend/dist PORT=$PORT exec node --env-file=.env src/server.js
