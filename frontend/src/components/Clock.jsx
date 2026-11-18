import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

// Đồng hồ trên thanh trên cùng, luôn theo giờ Việt Nam. Bấm vào về Trang chủ (có lịch công việc).
const timeFmt = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' });
const dateFmt = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

export default function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const date = dateFmt.format(now);
  return (
    <Link to="/" className="clock" title="Về Trang chủ (có lịch công việc)">
      <time className="clock-time" dateTime={now.toISOString()}>
        {timeFmt.format(now)}
      </time>
      <span className="clock-date">{date.charAt(0).toUpperCase() + date.slice(1)}</span>
    </Link>
  );
}
