import { useState, useEffect } from 'react';
import MetricCard from '../components/MetricCard';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function UpsellsPage() {
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchUpsellCandidates();
  }, []);

  async function fetchUpsellCandidates() {
    const token = localStorage.getItem('autopromo_token');
    try {
      const res = await fetch(`${API_URL}/api/clients?status=active`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        // Filter to clients who could be upsold (not on enterprise)
        const upsellable = (data.clients || []).filter(
          (c) => c.tier !== 'enterprise' && c.status === 'active'
        );
        setClients(upsellable);
      }
    } catch (err) {
      console.error('Failed to fetch clients:', err);
    } finally {
      setLoading(false);
    }
  }

  const tierUpgrade = {
    starter: { next: 'Growth', price: '$497/mo', delta: '+$400' },
    growth: { next: 'Scale', price: '$1,497/mo', delta: '+$1,000' },
    scale: { next: 'Enterprise', price: 'Custom', delta: 'Custom' },
  };

  const starterClients = clients.filter((c) => c.tier === 'starter');
  const growthClients = clients.filter((c) => c.tier === 'growth');
  const scaleClients = clients.filter((c) => c.tier === 'scale');

  const potentialMRR = clients.reduce((sum, c) => {
    const upgrade = tierUpgrade[c.tier];
    if (upgrade && c.tier === 'starter') return sum + 400;
    if (upgrade && c.tier === 'growth') return sum + 1000;
    return sum;
  }, 0);

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <h1 className="text-xl font-bold text-gray-900">Upsell Pipeline</h1>
          <a href="/" className="text-sm text-blue-600 hover:text-blue-800">Back to Dashboard</a>
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <MetricCard title="Upsell Candidates" value={clients.length} color="purple" />
          <MetricCard title="Potential MRR Increase" value={`$${potentialMRR.toLocaleString()}`} color="green" />
          <MetricCard title="Starter Clients" value={starterClients.length} subtitle="Easiest to upgrade" color="amber" />
        </div>

        {loading ? (
          <p className="py-8 text-center text-gray-500">Loading...</p>
        ) : (
          <div className="space-y-6">
            {[
              { label: 'Starter → Growth', clients: starterClients, upgrade: tierUpgrade.starter },
              { label: 'Growth → Scale', clients: growthClients, upgrade: tierUpgrade.growth },
              { label: 'Scale → Enterprise', clients: scaleClients, upgrade: tierUpgrade.scale },
            ].map(({ label, clients: tierClients, upgrade }) => (
              tierClients.length > 0 && (
                <div key={label}>
                  <h2 className="mb-3 text-lg font-semibold text-gray-900">
                    {label} <span className="text-sm font-normal text-gray-500">({upgrade.delta}/mo per client)</span>
                  </h2>
                  <div className="rounded-lg border bg-white divide-y">
                    {tierClients.map((client) => {
                      const monthsActive = client.onboarded_at
                        ? Math.floor((Date.now() - new Date(client.onboarded_at)) / (30 * 24 * 60 * 60 * 1000))
                        : 0;

                      return (
                        <div key={client.id} className="flex items-center justify-between p-4">
                          <div>
                            <p className="font-medium text-gray-900">{client.name}</p>
                            <p className="text-sm text-gray-500">
                              {client.company} — Active {monthsActive} month{monthsActive !== 1 ? 's' : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-4">
                            <span className="text-sm text-gray-500">
                              Current: ${parseFloat(client.mrr || 0).toLocaleString()}/mo
                            </span>
                            <a
                              href={`/clients/${client.id}`}
                              className="rounded bg-purple-600 px-4 py-2 text-sm font-medium text-white hover:bg-purple-700"
                            >
                              View Client
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
