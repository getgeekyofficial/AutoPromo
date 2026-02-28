import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function ClientDashboard() {
  const router = useRouter();
  const [client, setClient] = useState(null);
  const [pendingContent, setPendingContent] = useState([]);
  const [recentContent, setRecentContent] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('autopromo_token');
    if (!token) {
      router.push('/');
      return;
    }
    fetchData(token);
  }, []);

  async function fetchData(token) {
    const headers = { Authorization: `Bearer ${token}` };
    try {
      // Decode token to get client_id (simplified — in production use proper JWT decode)
      const payload = JSON.parse(atob(token.split('.')[1]));
      const clientId = payload.client_id;

      if (clientId) {
        const [clientRes, pendingRes, recentRes] = await Promise.all([
          fetch(`${API_URL}/api/clients/${clientId}`, { headers }),
          fetch(`${API_URL}/api/content?client_id=${clientId}&status=pending_approval&limit=10`, { headers }),
          fetch(`${API_URL}/api/content?client_id=${clientId}&limit=10`, { headers }),
        ]);

        if (clientRes.ok) {
          const data = await clientRes.json();
          setClient(data.client);
        }
        if (pendingRes.ok) {
          const data = await pendingRes.json();
          setPendingContent(data.content || []);
        }
        if (recentRes.ok) {
          const data = await recentRes.json();
          setRecentContent(data.content || []);
        }
      }
    } catch (err) {
      console.error('Dashboard fetch error:', err);
    } finally {
      setLoading(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem('autopromo_token');
    router.push('/');
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <p className="text-gray-500">Loading your dashboard...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <h1 className="text-lg font-bold text-gray-900">AutoPromo</h1>
          <div className="flex items-center gap-4">
            <a href="/calendar" className="text-sm text-gray-600 hover:text-gray-900">Calendar</a>
            <a href="/reports" className="text-sm text-gray-600 hover:text-gray-900">Reports</a>
            <button onClick={handleLogout} className="text-sm text-red-600 hover:text-red-800">Sign Out</button>
          </div>
        </div>
      </nav>

      <main className="mx-auto max-w-5xl px-6 py-8">
        {/* Welcome */}
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-gray-900">
            Welcome back{client ? `, ${client.name}` : ''}
          </h2>
          <p className="text-gray-500">
            {client?.tier && `${client.tier.charAt(0).toUpperCase() + client.tier.slice(1)} Plan`}
          </p>
        </div>

        {/* Quick Stats */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border bg-white p-5">
            <p className="text-sm text-gray-500">Pending Review</p>
            <p className="mt-1 text-3xl font-bold text-amber-600">{pendingContent.length}</p>
          </div>
          <div className="rounded-lg border bg-white p-5">
            <p className="text-sm text-gray-500">Published This Month</p>
            <p className="mt-1 text-3xl font-bold text-green-600">
              {recentContent.filter((c) => c.status === 'published').length}
            </p>
          </div>
          <div className="rounded-lg border bg-white p-5">
            <p className="text-sm text-gray-500">Scheduled</p>
            <p className="mt-1 text-3xl font-bold text-blue-600">
              {recentContent.filter((c) => c.status === 'scheduled').length}
            </p>
          </div>
        </div>

        {/* Pending Approval */}
        {pendingContent.length > 0 && (
          <div className="mb-8">
            <h3 className="mb-4 text-lg font-semibold text-gray-900">
              Needs Your Review ({pendingContent.length})
            </h3>
            <div className="space-y-3">
              {pendingContent.map((item) => (
                <div key={item.id} className="rounded-lg border bg-yellow-50 border-yellow-200 p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="rounded bg-gray-200 px-2 py-0.5 text-xs font-medium capitalize">{item.platform}</span>
                    <span className="text-xs text-gray-500">{item.type}</span>
                  </div>
                  <p className="text-sm text-gray-700 line-clamp-2 mb-3">{item.hook || item.body}</p>
                  <a
                    href={`/approve/${item.id}`}
                    className="inline-flex rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    Review & Approve
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Content */}
        <h3 className="mb-4 text-lg font-semibold text-gray-900">Recent Content</h3>
        <div className="rounded-lg border bg-white divide-y">
          {recentContent.length === 0 ? (
            <p className="py-8 text-center text-gray-400">No content yet. Check back soon!</p>
          ) : (
            recentContent.map((item) => (
              <div key={item.id} className="p-4 flex items-center justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-gray-100 px-2 py-0.5 text-xs font-medium capitalize">{item.platform}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      item.status === 'published' ? 'bg-green-100 text-green-800' :
                      item.status === 'scheduled' ? 'bg-blue-100 text-blue-800' :
                      item.status === 'pending_approval' ? 'bg-yellow-100 text-yellow-800' :
                      'bg-gray-100 text-gray-800'
                    }`}>
                      {item.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-gray-700 line-clamp-1">{item.hook || item.body}</p>
                </div>
                <span className="text-xs text-gray-400 ml-4">{new Date(item.created_at).toLocaleDateString()}</span>
              </div>
            ))
          )}
        </div>
      </main>
    </div>
  );
}
