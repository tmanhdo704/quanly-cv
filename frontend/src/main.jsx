import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import Catalog from './pages/Catalog.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import Dashboard from './pages/Dashboard.jsx';
import DocumentDetail from './pages/DocumentDetail.jsx';
import Documents, { DocumentNew } from './pages/Documents.jsx';
import Extensions from './pages/Extensions.jsx';
import Guide from './pages/Guide.jsx';
import Kpi from './pages/Kpi.jsx';
import Login from './pages/Login.jsx';
import Notifications from './pages/Notifications.jsx';
import TaskDetail from './pages/TaskDetail.jsx';
import TaskNew from './pages/TaskNew.jsx';
import Tasks from './pages/Tasks.jsx';
import Users from './pages/Users.jsx';
import './fonts.css';
import './styles.css';

function Splash() {
  const { waking } = useAuth();
  return (
    <div className="splash">
      <img src="/favicon.svg" alt="" width="48" height="48" />
      <p>{waking ? 'Máy chủ đang khởi động, vui lòng đợi khoảng 1 phút…' : 'Đang tải…'}</p>
    </div>
  );
}

function RequireAuth({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  if (user === undefined) return <Splash />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.mustChangePassword) return <ChangePassword forced />;
  return children;
}

function LeaderOnly({ children, tpOnly }) {
  const { isLeader, isTP } = useAuth();
  if (tpOnly ? !isTP : !isLeader) return <Navigate to="/" replace />;
  return children;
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
        <Route index element={<Dashboard />} />
        <Route path="van-ban" element={<Documents />} />
        <Route
          path="van-ban/moi"
          element={
            <LeaderOnly>
              <DocumentNew />
            </LeaderOnly>
          }
        />
        <Route path="van-ban/:id" element={<DocumentDetail />} />
        <Route path="viec" element={<Tasks />} />
        <Route
          path="viec/moi"
          element={
            <LeaderOnly>
              <TaskNew />
            </LeaderOnly>
          }
        />
        <Route path="viec/:id" element={<TaskDetail />} />
        <Route path="gia-han" element={<Extensions />} />
        <Route path="danh-muc" element={<Catalog />} />
        <Route path="kpi" element={<Kpi />} />
        <Route
          path="nguoi-dung"
          element={
            <LeaderOnly tpOnly>
              <Users />
            </LeaderOnly>
          }
        />
        <Route path="thong-bao" element={<Notifications />} />
        <Route path="huong-dan" element={<Guide />} />
        <Route path="doi-mat-khau" element={<ChangePassword />} />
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
