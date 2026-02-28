import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function ReportsPage() {
  const router = useRouter();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('autopromo_token');
    if (!token) {
      router.push('/');
      return;
    }
    fetchReports(token);
  }, []);

  async function fetchReports(token) {
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      const clientId = payload.client_id;

      const res = await fetch(`${API_URL}/api/reports?client_id=${clientId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setReports(data.reports || []);
      }
    } catch (err) {
      console.error('Reports fetch error:', err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <h1 className="text-lg font-bold text-gray-900">Performance Reports</h1>
          <div className="flex items-center gap-4">
            <a href="/dashboard" className="text-sm text-gray-600 hover:text-gray-900">Dashboard</a>
            <a href="/calendar" className="text-sm text-gray-600 hover:text-gray-900">Calendar</a>
          </div>
        </div>
      </nav>

      <main className="mx-auto max-w-5xl px-6 py-8">
        {loading ? (
          <p className="py-8 text-center text-gray-500">Loading reports...</p>
        ) : reports.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-gray-500 mb-2">No reports yet.</p>
            <p className="text-sm text-gray-400">Reports are generated at the end of each month.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {reports.map((report) => (
              <div key={report.id} className="rounded-lg border bg-white p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900">{report.period}</h3>
                    <p className="text-sm text-gray-500">
                      Generated {new Date(report.created_at).toLocaleDateString()}
                      {report.sent_at && ` — Sent ${new Date(report.sent_at).toLocaleDateString()}`}
                    </p>
                  </div>
                  {report.pdf_url && (
                    <a
                      href={report.pdf_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                    >
                      Download PDF
                    </a>
                  )}
                </div>
                {report.narrative && (
                  <div className="mt-4 rounded-lg bg-gray-50 p-4">
                    <p className="text-sm text-gray-700 whitespace-pre-wrap line-clamp-4">
                      {report.narrative}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
