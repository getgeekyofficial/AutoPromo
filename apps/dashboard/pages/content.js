import { useState, useEffect } from 'react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function ContentPage() {
  const [content, setContent] = useState([]);
  const [filter, setFilter] = useState({ status: 'escalated' });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchContent();
  }, [filter.status]);

  async function fetchContent() {
    const token = localStorage.getItem('autopromo_token');
    const params = new URLSearchParams();
    if (filter.status) params.set('status', filter.status);

    try {
      const res = await fetch(`${API_URL}/api/content?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setContent(data.content || []);
      }
    } catch (err) {
      console.error('Failed to fetch content:', err);
    } finally {
      setLoading(false);
    }
  }

  async function handleAction(contentId, action) {
    const token = localStorage.getItem('autopromo_token');
    try {
      await fetch(`${API_URL}/api/content/${contentId}/${action}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: action === 'reject' ? JSON.stringify({ feedback: 'Rejected from dashboard' }) : undefined,
      });
      fetchContent();
    } catch (err) {
      console.error(`${action} failed:`, err);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <h1 className="text-xl font-bold text-gray-900">Content Queue</h1>
          <a href="/" className="text-sm text-blue-600 hover:text-blue-800">Back to Dashboard</a>
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <div className="mb-6 flex gap-2">
          {['escalated', 'pending_approval', 'approved', 'published', 'rejected'].map((status) => (
            <button
              key={status}
              onClick={() => setFilter({ status })}
              className={`rounded-lg px-4 py-2 text-sm font-medium ${
                filter.status === status
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-700 border hover:bg-gray-50'
              }`}
            >
              {status.replace('_', ' ')}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="py-8 text-center text-gray-500">Loading content...</p>
        ) : content.length === 0 ? (
          <p className="py-8 text-center text-gray-500">No content in this queue.</p>
        ) : (
          <div className="space-y-4">
            {content.map((item) => (
              <div key={item.id} className="rounded-lg border bg-white p-6">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="inline-flex rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                        {item.platform}
                      </span>
                      <span className="inline-flex rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                        {item.type}
                      </span>
                      <span className="text-xs text-gray-500">
                        Quality: {item.quality_score}/10
                      </span>
                      <span className="text-xs text-gray-400">
                        {new Date(item.created_at).toLocaleString()}
                      </span>
                    </div>
                    {item.hook && (
                      <p className="text-sm font-medium text-gray-900 mb-1">{item.hook}</p>
                    )}
                    <p className="text-sm text-gray-700 whitespace-pre-wrap">{item.body}</p>
                    {item.hashtags && item.hashtags.length > 0 && (
                      <p className="mt-2 text-xs text-blue-600">{item.hashtags.join(' ')}</p>
                    )}
                    {item.quality_reason && (
                      <p className="mt-2 text-xs text-gray-500">Review: {item.quality_reason}</p>
                    )}
                  </div>
                  {(item.status === 'escalated' || item.status === 'pending_approval') && (
                    <div className="ml-4 flex flex-col gap-2">
                      <button
                        onClick={() => handleAction(item.id, 'approve')}
                        className="rounded bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => handleAction(item.id, 'reject')}
                        className="rounded bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
