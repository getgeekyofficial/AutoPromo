import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import ContentCard from '../../components/ContentCard';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function ApprovePage() {
  const router = useRouter();
  const { id } = router.query;
  const [item, setItem] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [showFeedback, setShowFeedback] = useState(false);
  const [actionDone, setActionDone] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    const token = localStorage.getItem('autopromo_token');
    if (!token) {
      router.push('/');
      return;
    }
    fetchItem(token);
  }, [id]);

  async function fetchItem(token) {
    try {
      const res = await fetch(`${API_URL}/api/content/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setItem(data.content);
      }
    } catch (err) {
      console.error('Fetch error:', err);
    } finally {
      setLoading(false);
    }
  }

  async function handleApprove(contentId) {
    const token = localStorage.getItem('autopromo_token');
    try {
      const res = await fetch(`${API_URL}/api/content/${contentId}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setActionDone('approved');
        setItem((prev) => ({ ...prev, status: 'approved' }));
      }
    } catch (err) {
      console.error('Approve error:', err);
    }
  }

  async function handleReject(contentId) {
    const token = localStorage.getItem('autopromo_token');
    try {
      const res = await fetch(`${API_URL}/api/content/${contentId}/reject`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ feedback: 'Rejected by client' }),
      });
      if (res.ok) {
        setActionDone('rejected');
        setItem((prev) => ({ ...prev, status: 'rejected' }));
      }
    } catch (err) {
      console.error('Reject error:', err);
    }
  }

  async function handleRequestEdit(contentId) {
    if (!showFeedback) {
      setShowFeedback(true);
      return;
    }
    if (!feedback.trim()) return;

    const token = localStorage.getItem('autopromo_token');
    try {
      const res = await fetch(`${API_URL}/api/content/${contentId}/request-edit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ feedback }),
      });
      if (res.ok) {
        const data = await res.json();
        setItem(data.content);
        setActionDone('revised');
        setShowFeedback(false);
        setFeedback('');
      }
    } catch (err) {
      console.error('Edit request error:', err);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <p className="text-gray-500">Loading content...</p>
      </div>
    );
  }

  if (!item) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <p className="text-gray-500">Content not found.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <h1 className="text-lg font-bold text-gray-900">Review Content</h1>
          <a href="/dashboard" className="text-sm text-blue-600 hover:text-blue-800">Back to Dashboard</a>
        </div>
      </nav>

      <main className="mx-auto max-w-3xl px-6 py-8">
        {actionDone && (
          <div className={`mb-6 rounded-lg p-4 text-sm font-medium ${
            actionDone === 'approved' ? 'bg-green-50 text-green-800' :
            actionDone === 'rejected' ? 'bg-red-50 text-red-800' :
            'bg-blue-50 text-blue-800'
          }`}>
            {actionDone === 'approved' && 'Content approved! It will be scheduled for publishing.'}
            {actionDone === 'rejected' && 'Content rejected. Our team will create a replacement.'}
            {actionDone === 'revised' && 'Content has been revised based on your feedback. Please review again.'}
          </div>
        )}

        <ContentCard
          item={item}
          onApprove={handleApprove}
          onReject={handleReject}
          onRequestEdit={handleRequestEdit}
        />

        {showFeedback && (
          <div className="mt-4 rounded-lg border bg-white p-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              What would you like changed?
            </label>
            <textarea
              className="w-full rounded-lg border px-4 py-2 text-sm focus:border-blue-500 focus:outline-none"
              rows={3}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="e.g., Make the tone more casual, change the CTA, adjust the hashtags..."
            />
            <button
              onClick={() => handleRequestEdit(item.id)}
              disabled={!feedback.trim()}
              className="mt-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
            >
              Submit Edit Request
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
