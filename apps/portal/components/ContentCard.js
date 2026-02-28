const statusStyles = {
  pending_approval: { bg: 'bg-yellow-50 border-yellow-200', badge: 'bg-yellow-100 text-yellow-800', label: 'Pending Review' },
  approved: { bg: 'bg-green-50 border-green-200', badge: 'bg-green-100 text-green-800', label: 'Approved' },
  auto_approved: { bg: 'bg-blue-50 border-blue-200', badge: 'bg-blue-100 text-blue-800', label: 'Auto-Approved' },
  scheduled: { bg: 'bg-blue-50 border-blue-200', badge: 'bg-blue-100 text-blue-800', label: 'Scheduled' },
  published: { bg: 'bg-green-50 border-green-200', badge: 'bg-green-100 text-green-800', label: 'Published' },
  rejected: { bg: 'bg-red-50 border-red-200', badge: 'bg-red-100 text-red-800', label: 'Rejected' },
  edit_requested: { bg: 'bg-amber-50 border-amber-200', badge: 'bg-amber-100 text-amber-800', label: 'Edit Requested' },
  escalated: { bg: 'bg-yellow-50 border-yellow-200', badge: 'bg-yellow-100 text-yellow-800', label: 'Under Review' },
};

export default function ContentCard({ item, onApprove, onReject, onRequestEdit }) {
  const style = statusStyles[item.status] || statusStyles.pending_approval;
  const canReview = item.status === 'pending_approval';

  return (
    <div className={`rounded-lg border p-5 ${style.bg}`}>
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex rounded bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-700 capitalize">
            {item.platform}
          </span>
          <span className="inline-flex rounded bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-700">
            {item.type}
          </span>
          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${style.badge}`}>
            {style.label}
          </span>
        </div>
        {item.scheduled_for && (
          <span className="text-xs text-gray-500">
            Scheduled: {new Date(item.scheduled_for).toLocaleDateString()}
          </span>
        )}
      </div>

      {/* Hook */}
      {item.hook && (
        <p className="text-sm font-semibold text-gray-900 mb-2">{item.hook}</p>
      )}

      {/* Body */}
      <p className="text-sm text-gray-700 whitespace-pre-wrap mb-3">{item.body}</p>

      {/* Hashtags */}
      {item.hashtags && item.hashtags.length > 0 && (
        <p className="text-xs text-blue-600 mb-3">{item.hashtags.join(' ')}</p>
      )}

      {/* Image */}
      {item.image_url && (
        <img
          src={item.image_url}
          alt="Content visual"
          className="w-full rounded-lg mb-3 max-h-64 object-cover"
        />
      )}

      {/* CTA */}
      {item.cta && (
        <p className="text-xs text-gray-500 italic mb-3">CTA: {item.cta}</p>
      )}

      {/* Actions */}
      {canReview && (
        <div className="flex gap-3 pt-3 border-t border-gray-200">
          <button
            onClick={() => onApprove(item.id)}
            className="flex-1 rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 transition"
          >
            Approve
          </button>
          <button
            onClick={() => onRequestEdit(item.id)}
            className="flex-1 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-600 transition"
          >
            Request Edit
          </button>
          <button
            onClick={() => onReject(item.id)}
            className="flex-1 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 transition"
          >
            Reject
          </button>
        </div>
      )}
    </div>
  );
}
