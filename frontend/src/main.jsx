import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import { Spinner } from './components/ui.jsx';
import Catalog from './pages/Catalog.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import Profile, { ProfileSection } from './pages/Profile.jsx';
import Dashboard from './pages/Dashboard.jsx';
import DocumentDetail from './pages/DocumentDetail.jsx';
import Documents, { DocumentNew } from './pages/Documents.jsx';
import DocumentImport from './pages/DocumentImport.jsx';
import DnisFill from './pages/DnisFill.jsx';
import { Positions } from './pages/Framework.jsx';
import Guide from './pages/Guide.jsx';
import Kpi from './pages/Kpi.jsx';
import Login from './pages/Login.jsx';
import Notifications from './pages/Notifications.jsx';
import Permissions from './pages/Permissions.jsx';
import TaskDetail from './pages/TaskDetail.jsx';
import TaskNew from './pages/TaskNew.jsx';
import Stats from './pages/Stats.jsx';
import StatsPeople from './pages/StatsPeople.jsx';
import Tasks from './pages/Tasks.jsx';
import Users from './pages/Users.jsx';
import './fonts.css';
import './styles.css';

function Splash() {
  const { waking } = useAuth();
  return (
    <div className="splash">
      <img src="/logo.png" alt="" width="48" height="48" />
      <p className="loading-text">
        <Spinner />
        {waking ? 'Máy chủ đang khởi động, vui lòng đợi khoảng 1 phút…' : 'Đang tải…'}
      </p>
    </div>
  );
}

function RequireAuth({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  if (user === undefined) return <Splash />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (user.mustChangePassword) return <ChangePassword forced />;
  return children;
}

/** Chỉ cho vào khi nhóm quyền có chức năng tương ứng (hoặc là admin với trang quản trị). */
function Allow({ when, children }) {
  const auth = useAuth();
  return when(auth) ? children : <Navigate to="/" replace />;
}
const canCreateTask = ({ can }) => can('giao_viec') || can('tu_ghi_nhan');
const adminOnly = ({ isAdmin }) => isAdmin;

/** Trang chủ: admin không xem dữ liệu công việc nên vào thẳng trang quản lý tài khoản. */
function Home() {
  return <Dashboard />;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Home />} />
        <Route path="van-ban" element={<Documents />} />
        <Route
          path="van-ban/moi"
          element={
            <Allow when={({ can }) => can('nhap_van_ban')}>
              <DocumentNew />
            </Allow>
          }
        />
        <Route
          path="van-ban/nhap-dnis"
          element={
            <Allow when={({ can }) => can('nhap_van_ban')}>
              <DocumentImport />
            </Allow>
          }
        />
        <Route
          path="van-ban/dien-dnis"
          element={
            <Allow when={({ can }) => can('nhap_van_ban')}>
              <DnisFill />
            </Allow>
          }
        />
        <Route path="van-ban/:id" element={<DocumentDetail />} />
        <Route path="viec" element={<Tasks />} />
        <Route
          path="viec/moi"
          element={
            <Allow when={canCreateTask}>
              <TaskNew />
            </Allow>
          }
        />
        <Route path="viec/:id" element={<TaskDetail />} />
        <Route path="danh-muc" element={<Catalog />} />
        <Route path="danh-muc/vi-tri" element={<Positions />} />
        <Route path="lich" element={<Navigate to="/" replace />} />
        <Route path="kpi" element={<Kpi />} />
        <Route
          path="thong-ke"
          element={
            <Allow when={({ can }) => can('xem_thong_ke')}>
              <Stats />
            </Allow>
          }
        />
        <Route
          path="thong-ke/ca-nhan"
          element={
            <Allow when={({ can }) => can('xem_thong_ke') && can('xem_toan_phong')}>
              <StatsPeople />
            </Allow>
          }
        />
        <Route
          path="nguoi-dung"
          element={
            <Allow when={adminOnly}>
              <Users />
            </Allow>
          }
        />
        <Route
          path="phan-quyen"
          element={
            <Allow when={adminOnly}>
              <Permissions />
            </Allow>
          }
        />
        <Route path="thong-bao" element={<Notifications />} />
        <Route path="huong-dan" element={<Guide />} />
        <Route path="ca-nhan" element={<Profile />} />
        <Route path="ca-nhan/:muc" element={<ProfileSection />} />
        <Route path="doi-mat-khau" element={<Navigate to="/ca-nhan/mat-khau" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
