const { supabaseAdmin } = require('@autopromo/shared/db');
const { RETRY_CONFIG, PLATFORM_DEFAULTS } = require('@autopromo/shared/constants');

const BUFFER_API_BASE = 'https://api.bufferapp.com/1';
const ACCESS_TOKEN = process.env.BUFFER_ACCESS_TOKEN;

/**
 * Make an authenticated Buffer API request with retry logic.
 */
async function bufferRequest(path, options = {}) {
  const url = `${BUFFER_API_BASE}${path}`;
  const params = new URLSearchParams({ access_token: ACCESS_TOKEN, ...options.params });

  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const fetchOptions = {
        method: options.method || 'GET',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      };

      if (options.method === 'POST' && options.body) {
        fetchOptions.body = new URLSearchParams({ access_token: ACCESS_TOKEN, ...options.body }).toString();
      }

      const finalUrl = options.method === 'POST' ? url : `${url}?${params}`;
      const response = await fetch(finalUrl, fetchOptions);

      if (!response.ok) {
        throw new Error(`Buffer API ${response.status}: ${await response.text()}`);
      }

      return response.json();
    } catch (err) {
      lastError = err;
      console.error(`Buffer API attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

/**
 * Get all Buffer profiles (connected social accounts).
 */
async function getProfiles() {
  return bufferRequest('/profiles.json');
}

/**
 * Schedule a post via Buffer.
 * @param {Object} params
 * @param {string} params.profileId - Buffer profile ID for the platform
 * @param {string} params.text - Post body text
 * @param {string} params.scheduledAt - ISO timestamp for scheduling
 * @param {string} params.imageUrl - Optional image URL to attach
 * @param {string} params.contentItemId - Our content_items.id for tracking
 * @param {string} params.clientId - Client ID for cost logging
 */
async function schedulePost({ profileId, text, scheduledAt, imageUrl, contentItemId, clientId }) {
  const body = {
    profile_ids: profileId,
    text,
    scheduled_at: scheduledAt,
    now: scheduledAt ? 'false' : 'true',
  };

  if (imageUrl) {
    body['media[photo]'] = imageUrl;
  }

  const result = await bufferRequest('/updates/create.json', {
    method: 'POST',
    body,
  });

  // Update content item with buffer post ID
  if (result.updates && result.updates[0] && supabaseAdmin) {
    const bufferPostId = result.updates[0].id;
    await supabaseAdmin
      .from('content_items')
      .update({
        buffer_post_id: bufferPostId,
        status: 'scheduled',
        scheduled_for: scheduledAt || new Date().toISOString(),
      })
      .eq('id', contentItemId);
  }

  return result;
}

/**
 * Get analytics/metrics for a specific post.
 */
async function getPostMetrics(updateId) {
  return bufferRequest(`/updates/${updateId}/interactions.json`);
}

/**
 * Get all pending updates for a profile.
 */
async function getPendingUpdates(profileId) {
  return bufferRequest(`/profiles/${profileId}/updates/pending.json`);
}

/**
 * Get all sent updates for a profile.
 */
async function getSentUpdates(profileId, page = 1) {
  return bufferRequest(`/profiles/${profileId}/updates/sent.json`, {
    params: { page },
  });
}

/**
 * Delete a scheduled post.
 */
async function deletePost(updateId) {
  return bufferRequest(`/updates/${updateId}/destroy.json`, {
    method: 'POST',
    body: {},
  });
}

/**
 * Pull yesterday's metrics for all sent posts of a client and save to metrics table.
 */
async function pullDailyMetrics(clientId) {
  if (!supabaseAdmin) return [];

  // Get all published content items with buffer IDs for this client
  const { data: items } = await supabaseAdmin
    .from('content_items')
    .select('id, buffer_post_id, platform')
    .eq('client_id', clientId)
    .not('buffer_post_id', 'is', null)
    .eq('status', 'published');

  if (!items || items.length === 0) return [];

  const metricsEntries = [];

  for (const item of items) {
    try {
      const interactions = await getPostMetrics(item.buffer_post_id);
      metricsEntries.push({
        date: new Date(Date.now() - 86400000).toISOString().split('T')[0], // yesterday
        client_id: clientId,
        platform: item.platform,
        content_item_id: item.id,
        reach: interactions.total || 0,
        impressions: interactions.impressions || 0,
        clicks: interactions.clicks || 0,
        likes: interactions.likes || 0,
        comments: interactions.comments || 0,
        shares: interactions.shares || interactions.retweets || 0,
      });
    } catch (err) {
      console.error(`Failed to pull metrics for post ${item.buffer_post_id}:`, err.message);
    }
  }

  if (metricsEntries.length > 0) {
    await supabaseAdmin.from('metrics').insert(metricsEntries);
  }

  return metricsEntries;
}

/**
 * Get optimal posting time for a platform.
 */
function getOptimalTime(platform) {
  const defaults = PLATFORM_DEFAULTS[platform];
  if (!defaults || !defaults.optimal_times.length) {
    return '12:00';
  }
  // Return a random optimal time from the defaults
  return defaults.optimal_times[Math.floor(Math.random() * defaults.optimal_times.length)];
}

module.exports = {
  getProfiles,
  schedulePost,
  getPostMetrics,
  getPendingUpdates,
  getSentUpdates,
  deletePost,
  pullDailyMetrics,
  getOptimalTime,
};
