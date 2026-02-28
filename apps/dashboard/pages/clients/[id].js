import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import MetricCard from '../../components/MetricCard';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function ClientDetail() {
  const router = useRouter();
  const { id } = router.query;
  const [client, setClient] = useState(null);
  const [brandProfile, setBrandProfile] = useState(null);
  const [content, setContent] = useState([]);
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    fetchClientData();
  }, [id]);

  async function fetchClientData() {
    const token = localStorage.getItem('autopromo_token');
    const headers = { Authorization: `Bearer ${token}` };

    try {
      const [clientRes, contentRes] = await Promise.all([
        fetch(`${API_URL}/api/clients/${id}`, { headers }),
        fetch(`${API_URL}/api/content?client_id=${id}&limit=20`, { headers }),
      ]);

      if (clientRes.ok) {
        const data = await clientRes.json();
        setClient(data.client);
        setBrandProfile(data.brandProfile);
        setStats(data.stats || {});
      }
      if (contentRes.ok) {
        const data = await contentRes.json();
        setContent(data.content || []);
      }
    } catch (err) {
      console.error('Failed to fetch client data:', err);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <p className="text-gray-500">Loading client...</p>
      </div>
    );
  }

  if (!client) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <p className="text-gray-500">Client not found.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div>
            <a href="/clients" className="text-sm text-blue-600 hover:text-blue-800">Clients</a>
            <span className="mx-2 text-gray-400">/</span>
            <span className="text-sm font-medium text-gray-900">{client.name}</span>
          </div>
          <a href="/" className="text-sm text-blue-600 hover:text-blue-800">Dashboard</a>
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* Client Header */}
        <div className="mb-8 rounded-lg border bg-white p-6">
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{client.name}</h1>
              <p className="text-gray-500">{client.company || client.email}</p>
            </div>
            <div className="flex gap-2">
              <span className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold ${
                client.status === 'active' ? 'bg-green-100 text-green-800' :
                client.status === 'paused' ? 'bg-yellow-100 text-yellow-800' :
                'bg-red-100 text-red-800'
              }`}>
                {client.status}
              </span>
              <span className="inline-flex rounded-full bg-blue-100 px-3 py-1 text-sm font-semibold text-blue-800">
                {client.tier}
              </span>
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-4">
          <MetricCard title="MRR" value={`$${parseFloat(client.mrr || 0).toLocaleString()}`} color="green" />
          <MetricCard title="Pending Approval" value={stats.pending_approval || 0} color="amber" />
          <MetricCard title="Published" value={stats.published || 0} color="blue" />
          <MetricCard
            title="Onboarded"
            value={client.onboarded_at ? new Date(client.onboarded_at).toLocaleDateString() : 'Pending'}
            color="purple"
          />
        </div>

        {/* Brand Profile */}
        {brandProfile && (
          <div className="mb-8">
            <h2 className="mb-4 text-lg font-semibold text-gray-900">Brand Profile</h2>
            <div className="rounded-lg border bg-white p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-sm font-medium text-gray-500">Industry</p>
                  <p className="text-gray-900">{brandProfile.industry}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500">Tone</p>
                  <p className="text-gray-900">{brandProfile.tone}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500">Audience</p>
                  <p className="text-gray-900">{brandProfile.audience}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500">Platforms</p>
                  <p className="text-gray-900">{(brandProfile.posting_platforms || []).join(', ')}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-sm font-medium text-gray-500">Content Pillars</p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {(brandProfile.content_pillars || []).map((pillar, i) => (
                      <span key={i} className="inline-flex rounded bg-blue-50 px-2 py-1 text-xs text-blue-700">
                        {pillar}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Recent Content */}
        <h2 className="mb-4 text-lg font-semibold text-gray-900">Recent Content</h2>
        <div className="rounded-lg border bg-white">
          {content.length === 0 ? (
            <p className="py-8 text-center text-gray-500">No content generated yet.</p>
          ) : (
            <div className="divide-y">
              {content.map((item) => (
                <div key={item.id} className="p-4">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                      {item.platform}
                    </span>
                    <span className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                      item.status === 'published' ? 'bg-green-100 text-green-700' :
                      item.status === 'approved' || item.status === 'auto_approved' ? 'bg-blue-100 text-blue-700' :
                      item.status === 'escalated' ? 'bg-amber-100 text-amber-700' :
                      item.status === 'rejected' ? 'bg-red-100 text-red-700' :
                      'bg-gray-100 text-gray-700'
                    }`}>
                      {item.status}
                    </span>
                    <span className="text-xs text-gray-500">Score: {item.quality_score}/10</span>
                  </div>
                  <p className="mt-2 text-sm text-gray-700 line-clamp-3">{item.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
