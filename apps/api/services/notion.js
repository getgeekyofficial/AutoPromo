const { RETRY_CONFIG } = require('@autopromo/shared/constants');

const NOTION_API_KEY = process.env.NOTION_API_KEY;
const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

/**
 * Make an authenticated Notion API request with retry.
 */
async function notionRequest(path, options = {}) {
  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const response = await fetch(`${NOTION_API_BASE}${path}`, {
        method: options.method || 'GET',
        headers: {
          Authorization: `Bearer ${NOTION_API_KEY}`,
          'Content-Type': 'application/json',
          'Notion-Version': NOTION_VERSION,
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });

      if (!response.ok) {
        throw new Error(`Notion API ${response.status}: ${await response.text()}`);
      }

      return response.json();
    } catch (err) {
      lastError = err;
      console.error(`Notion API attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

/**
 * Create a content calendar page in Notion for a client.
 */
async function createContentCalendar({ parentPageId, clientName, month, year }) {
  return notionRequest('/pages', {
    method: 'POST',
    body: {
      parent: { page_id: parentPageId },
      properties: {
        title: {
          title: [{ text: { content: `${clientName} — ${month} ${year} Content Calendar` } }],
        },
      },
      children: [
        {
          object: 'block',
          type: 'heading_2',
          heading_2: {
            rich_text: [{ text: { content: `Content Calendar: ${month} ${year}` } }],
          },
        },
        {
          object: 'block',
          type: 'table_of_contents',
          table_of_contents: {},
        },
        {
          object: 'block',
          type: 'divider',
          divider: {},
        },
      ],
    },
  });
}

/**
 * Add a content item block to a Notion page.
 */
async function addContentBlock({ pageId, contentItem }) {
  const statusEmoji =
    contentItem.status === 'approved' || contentItem.status === 'auto_approved'
      ? '✅'
      : contentItem.status === 'rejected'
        ? '❌'
        : contentItem.status === 'escalated'
          ? '⚠️'
          : '⏳';

  return notionRequest(`/blocks/${pageId}/children`, {
    method: 'PATCH',
    body: {
      children: [
        {
          object: 'block',
          type: 'heading_3',
          heading_3: {
            rich_text: [
              {
                text: {
                  content: `${statusEmoji} ${contentItem.platform} — ${contentItem.type} (${contentItem.scheduled_for || 'unscheduled'})`,
                },
              },
            ],
          },
        },
        {
          object: 'block',
          type: 'paragraph',
          paragraph: {
            rich_text: [{ text: { content: contentItem.body || '' } }],
          },
        },
        {
          object: 'block',
          type: 'paragraph',
          paragraph: {
            rich_text: [
              {
                text: { content: `Quality: ${contentItem.quality_score}/10 | Status: ${contentItem.status}` },
                annotations: { italic: true, color: 'gray' },
              },
            ],
          },
        },
        {
          object: 'block',
          type: 'divider',
          divider: {},
        },
      ],
    },
  });
}

/**
 * Get a Notion page by ID.
 */
async function getPage(pageId) {
  return notionRequest(`/pages/${pageId}`);
}

/**
 * Search Notion workspace.
 */
async function search(query) {
  return notionRequest('/search', {
    method: 'POST',
    body: { query },
  });
}

module.exports = {
  createContentCalendar,
  addContentBlock,
  getPage,
  search,
};
