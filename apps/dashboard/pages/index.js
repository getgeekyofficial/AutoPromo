import { useState, useEffect } from 'react';
import MetricCard from '../components/MetricCard';
import RevenueChart from '../components/RevenueChart';
import ClientTable from '../components/ClientTable';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [clients, setClients] = useState([]);
  const [escalated, setEscalated] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      const token = localStorage.getItem('autopromo_token');
      const headers = { Authorization: `Bearer ${token}` };

      try {
        const [revenueRes, clientsRes, contentRes] = await Promise.all([
          fetch(`${API_URL}/api/billing/revenue?period=month`, { headers }),
          fetch(`${API_URL}/api/clients`, { headers }),
          fetch(`${API_URL}/api/content?status=escalated&limit=10`, { headers }),
        ]);

        if (revenueRes.ok) {
          const rev = await revenueRes.json();
          setSummary(rev.summary);
        }
        if (clientsRes.ok) {
          const cl = await clientsRes.json();
          setClients(cl.clients || []);
        }
        if (contentRes.ok) {
          const ct = await contentRes.json();
          setEscalated(ct.content || []);
        }
      } catch (err) {
        console.error('Dashboard fetch error:', err);
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, []);

  const activeClients = clients.filter((c) => c.status === 'active');

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <h1 className="text-xl font-bold text-gray-900">AutoPromo Dashboard</h1>
          <span className="text-sm text-gray-500">Owner View</span>
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <p className="text-gray-500">Loading dashboard...</p>
          </div>
        ) : (
          <>
            {/* Financial Overview */}
            <h2 className="mb-4 text-lg font-semibold text-gray-900">Financial Overview</h2>
            <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                title="Monthly Recurring Revenue"
                value={`$${(summary?.mrr || 0).toLocaleString()}`}
                subtitle={`ARR: $${(summary?.arr || 0).toLocaleString()}`}
                color="blue"
              />
              <MetricCard
                title="Total Revenue (Month)"
                value={`$${parseFloat(summary?.total_revenue || 0).toLocaleString()}`}
                color="green"
              />
              <MetricCard
                title="Total Costs (Month)"
                value={`$${parseFloat(summary?.total_costs || 0).toLocaleString()}`}
                color="red"
              />
              <MetricCard
                title="Profit Margin"
                value={`${summary?.margin || 0}%`}
                subtitle={`Profit: $${parseFloat(summary?.profit || 0).toLocaleString()}`}
                color="purple"
              />
            </div>

            {/* Client Stats */}
            <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <MetricCard title="Active Clients" value={activeClients.length} color="green" />
              <MetricCard title="Total Clients" value={clients.length} color="blue" />
              <MetricCard
                title="Escalated Content"
                value={escalated.length}
                subtitle="Needs your review"
                color={escalated.length > 0 ? 'amber' : 'green'}
              />
            </div>

            {/* Escalated Content Queue */}
            {escalated.length > 0 && (
              <div className="mb-8">
                <h2 className="mb-4 text-lg font-semibold text-gray-900">Escalated Content Queue</h2>
                <div className="rounded-lg border bg-white">
                  {escalated.map((item) => (
                    <div key={item.id} className="border-b p-4 last:border-b-0">
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                              {item.platform}
                            </span>
                            <span className="text-xs text-gray-500">
                              Score: {item.quality_score}/10
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-gray-700 line-clamp-2">{item.body}</p>
                          {item.quality_reason && (
                            <p className="mt-1 text-xs text-gray-500">Reason: {item.quality_reason}</p>
                          )}
                        </div>
                        <div className="ml-4 flex gap-2">
                          <button
                            onClick={() => handleApprove(item.id)}
                            className="rounded bg-green-600 px-3 py-1 text-xs font-medium text-white hover:bg-green-700"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleReject(item.id)}
                            className="rounded bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-700"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Client List */}
            <h2 className="mb-4 text-lg font-semibold text-gray-900">All Clients</h2>
            <div className="rounded-lg border bg-white">
              <ClientTable clients={clients} />
            </div>
          </>
        )}
      </main>
    </div>
  );

  async function handleApprove(contentId) {
    const token = localStorage.getItem('autopromo_token');
    try {
      await fetch(`${API_URL}/api/content/${contentId}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      setEscalated((prev) => prev.filter((i) => i.id !== contentId));
    } catch (err) {
      console.error('Approve failed:', err);
    }
  }

  async function handleReject(contentId) {
    const token = localStorage.getItem('autopromo_token');
    try {
      await fetch(`${API_URL}/api/content/${contentId}/reject`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ feedback: 'Rejected by owner from dashboard' }),
      });
      setEscalated((prev) => prev.filter((i) => i.id !== contentId));
    } catch (err) {
      console.error('Reject failed:', err);
    }
  }
}
