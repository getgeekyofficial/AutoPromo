const { supabaseAdmin } = require('@autopromo/shared/db');
const { RETRY_CONFIG } = require('@autopromo/shared/constants');
const claudeService = require('./claude');

const SERPER_API_KEY = process.env.SERPER_API_KEY;
const APOLLO_API_KEY = process.env.APOLLO_API_KEY;

/**
 * Search Google via Serper API.
 */
async function serperSearch(query, numResults = 10) {
  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const response = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: {
          'X-API-KEY': SERPER_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ q: query, num: numResults }),
      });

      if (!response.ok) {
        throw new Error(`Serper API ${response.status}: ${await response.text()}`);
      }

      return response.json();
    } catch (err) {
      lastError = err;
      console.error(`Serper attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

/**
 * Search Google News via Serper.
 */
async function serperNews(query, numResults = 5) {
  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const response = await fetch('https://google.serper.dev/news', {
        method: 'POST',
        headers: {
          'X-API-KEY': SERPER_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ q: query, num: numResults }),
      });

      if (!response.ok) {
        throw new Error(`Serper News API ${response.status}: ${await response.text()}`);
      }

      return response.json();
    } catch (err) {
      lastError = err;
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

/**
 * Get trending content topics for an industry.
 * Combines Serper search results with Claude analysis.
 */
async function getTrendInsights(industry, audience) {
  const queries = [
    `${industry} content trends ${new Date().getFullYear()}`,
    `${industry} social media best practices`,
    `${industry} viral content examples`,
  ];

  const searchResults = [];
  for (const query of queries) {
    try {
      const result = await serperSearch(query, 5);
      if (result.organic) {
        searchResults.push(
          ...result.organic.map((r) => ({
            title: r.title,
            snippet: r.snippet,
            link: r.link,
          }))
        );
      }
    } catch (err) {
      console.error(`Search failed for "${query}":`, err.message);
    }
  }

  // Synthesize with Claude
  const synthesis = await claudeService.callClaude({
    promptKey: 'industry_research',
    vars: {
      brand_profile_json: JSON.stringify({
        industry,
        audience,
        search_results: searchResults.slice(0, 15),
      }),
    },
  });

  return synthesis;
}

/**
 * Research a specific company for lead enrichment.
 */
async function researchCompany(companyName, industry) {
  const results = await serperSearch(`"${companyName}" ${industry || ''} company`, 5);
  const news = await serperNews(`"${companyName}"`, 3);

  return {
    searchResults: results.organic || [],
    news: news.news || [],
    knowledgeGraph: results.knowledgeGraph || null,
  };
}

/**
 * Search for leads via Apollo.io API.
 */
async function searchApolloLeads({ industry, location, employeeCount, titles }) {
  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const response = await fetch('https://api.apollo.io/v1/mixed_people/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache',
        },
        body: JSON.stringify({
          api_key: APOLLO_API_KEY,
          q_organization_keyword_tags: industry ? [industry] : undefined,
          organization_locations: location ? [location] : undefined,
          organization_num_employees_ranges: employeeCount ? [employeeCount] : undefined,
          person_titles: titles || ['CEO', 'CMO', 'Marketing Director', 'Head of Marketing'],
          page: 1,
          per_page: 25,
        }),
      });

      if (!response.ok) {
        throw new Error(`Apollo API ${response.status}: ${await response.text()}`);
      }

      const data = await response.json();

      // Transform Apollo results to our lead format
      const leads = (data.people || []).map((person) => ({
        company: person.organization?.name || '',
        contact_name: person.name || '',
        email: person.email || '',
        linkedin_url: person.linkedin_url || '',
        industry: person.organization?.industry || industry || '',
        location: person.city
          ? `${person.city}, ${person.state}`
          : location || '',
        source: 'apollo',
      }));

      return leads;
    } catch (err) {
      lastError = err;
      console.error(`Apollo API attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

/**
 * Find local businesses via Serper (Google Maps equivalent).
 */
async function searchLocalBusinesses(query, location) {
  const searchQuery = `${query} in ${location}`;
  const results = await serperSearch(searchQuery, 20);
  return results.organic || [];
}

module.exports = {
  serperSearch,
  serperNews,
  getTrendInsights,
  researchCompany,
  searchApolloLeads,
  searchLocalBusinesses,
};
