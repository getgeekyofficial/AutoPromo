import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import CalendarView from '../components/CalendarView';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function CalendarPage() {
  const router = useRouter();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('autopromo_token');
    if (!token) {
      router.push('/');
      return;
    }
    fetchCalendar(token);
  }, []);

  async function fetchCalendar(token) {
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      const clientId = payload.client_id;

      const res = await fetch(`${API_URL}/api/content?client_id=${clientId}&limit=50`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.ok) {
        const data = await res.json();
        setItems(data.content || []);
      }
    } catch (err) {
      console.error('Calendar fetch error:', err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <h1 className="text-lg font-bold text-gray-900">Content Calendar</h1>
          <div className="flex items-center gap-4">
            <a href="/dashboard" className="text-sm text-gray-600 hover:text-gray-900">Dashboard</a>
            <a href="/reports" className="text-sm text-gray-600 hover:text-gray-900">Reports</a>
          </div>
        </div>
      </nav>

      <main className="mx-auto max-w-5xl px-6 py-8">
        {loading ? (
          <p className="py-8 text-center text-gray-500">Loading calendar...</p>
        ) : (
          <>
            {/* Stats bar */}
            <div className="mb-6 flex gap-4 text-sm text-gray-500">
              <span>{items.filter((i) => i.status === 'pending_approval').length} pending review</span>
              <span>{items.filter((i) => i.status === 'scheduled').length} scheduled</span>
              <span>{items.filter((i) => i.status === 'published').length} published</span>
            </div>

            <div className="rounded-lg border bg-white p-6">
              <CalendarView items={items} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
