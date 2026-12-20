import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './index.css';
import { Spinner, Toaster } from './components/ui';
import { Home } from './pages/Home';

// Customer view + 3D load on demand; admin/editor bundles are never downloaded by customers.
const CustomerView = lazy(() => import('./pages/customer/CustomerView'));
const Summary = lazy(() => import('./pages/customer/Summary'));
const Login = lazy(() => import('./pages/Login'));
const Admin = lazy(() => import('./pages/admin/Admin'));
const Editor = lazy(() => import('./pages/editor/Editor'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/p/:code" element={<CustomerView />} />
          <Route path="/p/:code/summary" element={<Summary />} />
          <Route path="/login" element={<Login />} />
          <Route path="/admin/*" element={<Admin />} />
          <Route path="/editor/:projectId" element={<Editor />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
      <Toaster />
    </BrowserRouter>
  </StrictMode>,
);
