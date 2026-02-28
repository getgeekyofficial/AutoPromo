const platformColors = {
  instagram: 'bg-pink-100 text-pink-800 border-pink-200',
  linkedin: 'bg-blue-100 text-blue-800 border-blue-200',
  twitter: 'bg-sky-100 text-sky-800 border-sky-200',
  facebook: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  tiktok: 'bg-gray-100 text-gray-800 border-gray-200',
  youtube: 'bg-red-100 text-red-800 border-red-200',
};

export default function CalendarView({ items }) {
  // Group items by date
  const grouped = {};
  for (const item of items) {
    const date = item.scheduled_for
      ? new Date(item.scheduled_for).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
      : 'Unscheduled';
    if (!grouped[date]) grouped[date] = [];
    grouped[date].push(item);
  }

  const dates = Object.keys(grouped);

  if (dates.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-gray-400">
        No content on your calendar yet.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {dates.map((date) => (
        <div key={date}>
          <h3 className="mb-2 text-sm font-semibold text-gray-900">{date}</h3>
          <div className="space-y-2">
            {grouped[date].map((item) => (
              <div
                key={item.id}
                className={`rounded-lg border p-3 ${platformColors[item.platform] || 'bg-gray-50 border-gray-200'}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold capitalize">{item.platform}</span>
                    <span className="text-xs opacity-70">{item.type}</span>
                  </div>
                  <span className={`text-xs font-medium ${
                    item.status === 'published' ? 'text-green-700' :
                    item.status === 'scheduled' ? 'text-blue-700' :
                    item.status === 'pending_approval' ? 'text-yellow-700' :
                    'text-gray-500'
                  }`}>
                    {item.status.replace('_', ' ')}
                  </span>
                </div>
                <p className="mt-1 text-xs line-clamp-2">{item.hook || item.body}</p>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
