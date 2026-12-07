export interface ShopSeller {
  id: number;
  username: string;
  displayName: string;
}

export interface ShopSummary {
  id: number;
  name: string;
  location: string;
  openingCash: number;
  pct: { seller: number; mxl: number; shop: number };
  createdAt: string;
  sellers: ShopSeller[];
  stats: {
    productCount: number;
    stockCostValue: number;
    salesCount: number;
    totalRevenue: number;
    grossProfit: number;
    cashBalance: number;
    sellerBalance: number;
    mxlEarned: number;
    mxlConfirmed: number;
    mxlPending: number;
    mxlToDeposit: number;
    shopEarned: number;
  };
}

export interface AdminDeposit {
  id: number;
  shopId: number;
  shopName: string;
  amount: number;
  bankRef: string;
  status: string;
  createdAt: string;
  confirmedAt: string | null;
}

export interface AdminOverviewData {
  totals: {
    shopCount: number;
    totalRevenue: number;
    grossProfit: number;
    mxlEarned: number;
    mxlConfirmed: number;
    mxlPending: number;
    mxlToDeposit: number;
  };
  shops: ShopSummary[];
  deposits: AdminDeposit[];
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? 'Request failed');
  return json as T;
}

export const adminApi = {
  getOverview: () => reqJson<AdminOverviewData>('/api/shops'),
  createShop: (body: Record<string, unknown>) =>
    reqJson<{ id: number; name: string }>('/api/shops', { method: 'POST', body: JSON.stringify(body) }),
  updateShop: (body: Record<string, unknown>) =>
    reqJson<{ ok: boolean }>('/api/shops', { method: 'PUT', body: JSON.stringify(body) }),
  addSeller: (body: Record<string, unknown>) =>
    reqJson<ShopSeller>('/api/shops?action=add-seller', { method: 'POST', body: JSON.stringify(body) }),
  resetSellerPassword: (userId: number, password: string) =>
    reqJson<{ ok: boolean }>('/api/shops?action=reset-password', {
      method: 'PATCH',
      body: JSON.stringify({ userId, password }),
    }),
  reviewDeposit: (id: number, status: 'confirmed' | 'rejected') =>
    reqJson<{ ok: boolean }>('/api/profit-split', {
      method: 'PATCH',
      body: JSON.stringify({ id, status }),
    }),
};
