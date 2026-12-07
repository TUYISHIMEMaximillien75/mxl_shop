import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ProductsProvider } from './context/ProductsContext';
import { ToastProvider } from './context/ToastContext';
import { I18nProvider } from './i18n';
import { Layout } from './components/Layout';
import { AddProduct } from './pages/AddProduct';
import { AdminConfirmations } from './pages/AdminConfirmations';
import { AdminOverview } from './pages/AdminOverview';
import { AdminShops } from './pages/AdminShops';
import { Calculations } from './pages/Calculations';
import { Dashboard } from './pages/Dashboard';
import { Inventory } from './pages/Inventory';
import { Login } from './pages/Login';
import { ProfitSplit } from './pages/ProfitSplit';
import { ProfitTrend } from './pages/ProfitTrend';
import { Restock } from './pages/Restock';
import { Sales } from './pages/Sales';
import { SalesHistory } from './pages/SalesHistory';
import { Settings } from './pages/Settings';

/** Shows the login form whenever nobody is signed in. */
function AuthGate({ children }: { children: ReactNode }) {
  const { user, checking } = useAuth();
  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }
  return user ? <>{children}</> : <Login />;
}

function RoleRoutes() {
  const { isAdmin } = useAuth();

  if (isAdmin) {
    return (
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<AdminOverview />} />
          <Route path="shops" element={<AdminShops />} />
          <Route path="confirmations" element={<AdminConfirmations />} />
          <Route path="calculations" element={<Calculations />} />
          <Route path="calculations/profit-trend" element={<ProfitTrend />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        {/* Sales is the landing page for sellers */}
        <Route index element={<Sales />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="add" element={<AddProduct />} />
        <Route path="restock" element={<Restock />} />
        <Route path="sales/history" element={<SalesHistory />} />
        <Route path="sales" element={<Navigate to="/" replace />} />
        <Route path="calculations" element={<Calculations />} />
        <Route path="calculations/profit-trend" element={<ProfitTrend />} />
        <Route path="profit-split" element={<ProfitSplit />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <I18nProvider>
        <ToastProvider>
          <AuthProvider>
            <AuthGate>
              <ProductsProvider>
                <RoleRoutes />
              </ProductsProvider>
            </AuthGate>
          </AuthProvider>
        </ToastProvider>
      </I18nProvider>
    </BrowserRouter>
  );
}
