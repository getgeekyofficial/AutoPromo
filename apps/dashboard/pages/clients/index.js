import { useState, useEffect } from 'react';
import ClientTable from '../../components/ClientTable';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function ClientsPage() {
  const [clients, setClients] = useState([]);
  const [filter, setFilter] = useState({ status: '', tier: '', search: '' });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchClients();
  }, [filter.status, filter.tier]);

  async function fetchClients() {
    const token = localStorage.getItem('autopromo_token');
    const params = new URLSearchParams();
    if (filter.status) params.set('status', filter.status);
    if (filter.tier) params.set('tier', filter.tier);
    if (filter.search) params.set('search', filter.search);

    try {
      const res = await fetch(`${API_URL}/api/clients?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setClients(data.clients || []);
      }
    } catch (err) {
      console.error('Failed to fetch clients:', err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <h1 className="text-xl font-bold text-gray-900">Clients</h1>
          <a href="/" className="text-sm text-blue-600 hover:text-blue-800">Back to Dashboard</a>
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* Filters */}
        <div className="mb-6 flex flex-wrap gap-4">
          <input
            type="text"
            placeholder="Search clients..."
            className="rounded-lg border px-4 py-2 text-sm"
            value={filter.search}
            onChange={(e) => setFilter({ ...filter, search: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && fetchClients()}
          />
          <select
            className="rounded-lg border px-4 py-2 text-sm"
            value={filter.status}
            onChange={(e) => setFilter({ ...filter, status: e.target.value })}
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="churned">Churned</option>
          </select>
          <select
            className="rounded-lg border px-4 py-2 text-sm"
            value={filter.tier}
            onChange={(e) => setFilter({ ...filter, tier: e.target.value })}
          >
            <option value="">All Tiers</option>
            <option value="starter">Starter</option>
            <option value="growth">Growth</option>
            <option value="scale">Scale</option>
            <option value="enterprise">Enterprise</option>
          </select>
        </div>

        {/* Table */}
        <div className="rounded-lg border bg-white">
          {loading ? (
            <p className="py-8 text-center text-gray-500">Loading clients...</p>
          ) : (
            <ClientTable clients={clients} />
          )}
        </div>
      </main>
    </div>
  );
}
