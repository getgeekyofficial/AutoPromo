import { useState, useEffect } from 'react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

const stageColors = {
  new: 'bg-gray-100 text-gray-800',
  outreach_sent: 'bg-blue-100 text-blue-800',
  replied: 'bg-green-100 text-green-800',
  call_booked: 'bg-purple-100 text-purple-800',
  proposal_sent: 'bg-amber-100 text-amber-800',
  converted: 'bg-green-200 text-green-900',
  lost: 'bg-red-100 text-red-800',
};

export default function LeadsPage() {
  const [leads, setLeads] = useState([]);
  const [filter, setFilter] = useState({ stage: '', min_score: '' });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchLeads();
  }, [filter.stage]);

  async function fetchLeads() {
    const token = localStorage.getItem('autopromo_token');
    const params = new URLSearchParams();
    if (filter.stage) params.set('stage', filter.stage);
    if (filter.min_score) params.set('min_score', filter.min_score);

    try {
      const res = await fetch(`${API_URL}/api/leads?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setLeads(data.leads || []);
      }
    } catch (err) {
      console.error('Failed to fetch leads:', err);
    } finally {
      setLoading(false);
    }
  }

  async function handleScore(leadId) {
    const token = localStorage.getItem('autopromo_token');
    try {
      const res = await fetch(`${API_URL}/api/leads/${leadId}/score`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) fetchLeads();
    } catch (err) {
      console.error('Score failed:', err);
    }
  }

  async function handleOutreach(leadId) {
    const token = localStorage.getItem('autopromo_token');
    try {
      const res = await fetch(`${API_URL}/api/leads/${leadId}/outreach`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) fetchLeads();
    } catch (err) {
      console.error('Outreach failed:', err);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <h1 className="text-xl font-bold text-gray-900">Lead Pipeline</h1>
          <a href="/" className="text-sm text-blue-600 hover:text-blue-800">Back to Dashboard</a>
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* Filters */}
        <div className="mb-6 flex flex-wrap gap-4">
          <select
            className="rounded-lg border px-4 py-2 text-sm"
            value={filter.stage}
            onChange={(e) => setFilter({ ...filter, stage: e.target.value })}
          >
            <option value="">All Stages</option>
            <option value="new">New</option>
            <option value="outreach_sent">Outreach Sent</option>
            <option value="replied">Replied</option>
            <option value="call_booked">Call Booked</option>
            <option value="proposal_sent">Proposal Sent</option>
            <option value="converted">Converted</option>
            <option value="lost">Lost</option>
          </select>
        </div>

        {/* Leads Table */}
        <div className="overflow-x-auto rounded-lg border bg-white">
          {loading ? (
            <p className="py-8 text-center text-gray-500">Loading leads...</p>
          ) : leads.length === 0 ? (
            <p className="py-8 text-center text-gray-500">No leads found.</p>
          ) : (
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase text-gray-500">Contact</th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase text-gray-500">Company</th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase text-gray-500">Score</th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase text-gray-500">Stage</th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase text-gray-500">Source</th>
                  <th className="px-6 py-3 text-right text-xs font-medium uppercase text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-gray-50">
                    <td className="whitespace-nowrap px-6 py-4">
                      <p className="font-medium text-gray-900">{lead.contact_name}</p>
                      <p className="text-sm text-gray-500">{lead.email}</p>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <p className="text-sm text-gray-900">{lead.company}</p>
                      <p className="text-xs text-gray-500">{lead.industry}</p>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {lead.score ? (
                        <span className={`inline-flex rounded-full px-2 py-1 text-xs font-bold ${
                          lead.score >= 8 ? 'bg-green-100 text-green-800' :
                          lead.score >= 5 ? 'bg-yellow-100 text-yellow-800' :
                          'bg-red-100 text-red-800'
                        }`}>
                          {lead.score}/10
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">Unscored</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${stageColors[lead.stage] || stageColors.new}`}>
                        {lead.stage?.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                      {lead.source}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-right">
                      <div className="flex justify-end gap-2">
                        {!lead.score && (
                          <button
                            onClick={() => handleScore(lead.id)}
                            className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700"
                          >
                            Score
                          </button>
                        )}
                        {lead.stage !== 'converted' && lead.stage !== 'lost' && (
                          <button
                            onClick={() => handleOutreach(lead.id)}
                            className="rounded bg-purple-600 px-3 py-1 text-xs font-medium text-white hover:bg-purple-700"
                          >
                            Send Outreach
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </main>
    </div>
  );
}
