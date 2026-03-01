const Anthropic = require('@anthropic-ai/sdk');
const prompts = require('@autopromo/shared/prompts.json');
const { supabaseAdmin } = require('@autopromo/shared/db');
const { RETRY_CONFIG, API_COST_ESTIMATES } = require('@autopromo/shared/constants');

let _client = null;
function getClient() {
  if (!_client) {
    _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || '' });
  }
  return _client;
}
const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-4-6';

/**
 * Interpolate template variables into a prompt string.
 * Replaces {key} with the corresponding value from vars.
 */
function interpolatePrompt(template, vars) {
  let result = template;
  for (const [key, value] of Object.entries(vars)) {
    const val = typeof value === 'object' ? JSON.stringify(value) : String(value);
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), val);
  }
  return result;
}

/**
 * Log API cost to Supabase costs table.
 */
async function logCost({ clientId, inputTokens, outputTokens, promptKey }) {
  const inputCost = (inputTokens / 1000) * API_COST_ESTIMATES.claude_input_per_1k;
  const outputCost = (outputTokens / 1000) * API_COST_ESTIMATES.claude_output_per_1k;
  const totalCost = inputCost + outputCost;

  try {
    if (supabaseAdmin) {
      await supabaseAdmin.from('costs').insert({
        category: 'claude_api',
        client_id: clientId || null,
        amount_usd: totalCost,
        units: 'tokens',
        unit_count: inputTokens + outputTokens,
        notes: `prompt: ${promptKey}, input: ${inputTokens}, output: ${outputTokens}`,
      });
    }
  } catch (err) {
    console.error('Failed to log Claude cost:', err.message);
  }

  return totalCost;
}

/**
 * Call Claude API with retry logic.
 * All calls must go through this function so costs are logged.
 */
async function callClaude({ promptKey, vars, systemPrompt, clientId, parseJson = true }) {
  const template = prompts[promptKey];
  if (!template) {
    throw new Error(`Unknown prompt key: ${promptKey}`);
  }

  const userMessage = interpolatePrompt(template, vars);

  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const messages = [{ role: 'user', content: userMessage }];
      const params = {
        model: MODEL,
        max_tokens: 4096,
        messages,
      };

      if (systemPrompt) {
        params.system = systemPrompt;
      }

      const response = await getClient().messages.create(params);

      const text = response.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('');

      // Log cost
      await logCost({
        clientId,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        promptKey,
      });

      if (parseJson) {
        // Extract JSON from response (handles markdown code blocks)
        const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, text];
        const jsonStr = jsonMatch[1].trim();
        return JSON.parse(jsonStr);
      }

      return text;
    } catch (err) {
      lastError = err;
      console.error(`Claude API attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_CONFIG.delays[attempt]));
      }
    }
  }

  throw new Error(`Claude API failed after ${RETRY_CONFIG.maxAttempts} attempts: ${lastError.message}`);
}

/**
 * Generate content for a client with brand voice prefix.
 */
async function generateContent({ brandProfile, contentType, platform, topic, count, trendInsight, monthlyGoal }) {
  const systemPrompt = `You are a senior content strategist. Brand voice profile: ${JSON.stringify(brandProfile.voice_json)}`;

  return callClaude({
    promptKey: 'content_generation',
    vars: {
      brand_name: brandProfile.brand_name,
      voice_json: brandProfile.voice_json,
      never_use: (brandProfile.never_use || []).join(', '),
      content_pillars: (brandProfile.content_pillars || []).join(', '),
      audience: brandProfile.audience,
      count: count || 1,
      content_type: contentType,
      platform,
      topic: topic || 'general industry content',
      monthly_goal: monthlyGoal || 'increase engagement and thought leadership',
      trend_insight: trendInsight || 'none available',
    },
    systemPrompt,
    clientId: brandProfile.client_id,
  });
}

/**
 * Review content quality — returns score and recommendation.
 */
async function reviewContent({ brandProfile, platform, contentBody }) {
  const systemPrompt = `Brand voice profile: ${JSON.stringify(brandProfile.voice_json)}`;

  return callClaude({
    promptKey: 'quality_reviewer',
    vars: {
      brand_name: brandProfile.brand_name,
      platform,
      content_body: contentBody,
      voice_json: brandProfile.voice_json,
    },
    systemPrompt,
    clientId: brandProfile.client_id,
  });
}

/**
 * Revise content based on client feedback.
 */
async function reviseContent({ brandProfile, originalContent, feedback }) {
  const systemPrompt = `Brand voice profile: ${JSON.stringify(brandProfile.voice_json)}`;

  return callClaude({
    promptKey: 'revision_handler',
    vars: {
      voice_json: brandProfile.voice_json,
      original_content: originalContent,
      client_feedback: feedback,
    },
    systemPrompt,
    clientId: brandProfile.client_id,
  });
}

/**
 * Score a lead for content marketing fit.
 */
async function scoreLead(leadData) {
  return callClaude({
    promptKey: 'lead_scoring',
    vars: { lead_json: leadData },
  });
}

/**
 * Generate outreach email from sequence step.
 */
async function generateOutreachEmail({ promptKey, vars }) {
  return callClaude({ promptKey, vars });
}

/**
 * Build brand voice profile from onboarding data.
 */
async function buildBrandVoice({ onboardingData, samplePosts }) {
  return callClaude({
    promptKey: 'brand_voice_builder',
    vars: {
      onboarding_json: onboardingData,
      sample_posts: samplePosts,
    },
  });
}

/**
 * Research industry content strategy.
 */
async function researchIndustry(brandProfile) {
  return callClaude({
    promptKey: 'industry_research',
    vars: { brand_profile_json: brandProfile },
    clientId: brandProfile.client_id,
  });
}

/**
 * Generate video script.
 */
async function generateVideoScript({ brandProfile, topic, style }) {
  const systemPrompt = `Brand voice profile: ${JSON.stringify(brandProfile.voice_json)}`;

  return callClaude({
    promptKey: 'video_script',
    vars: {
      brand_name: brandProfile.brand_name,
      topic,
      style: style || 'educational',
      audience: brandProfile.audience,
    },
    systemPrompt,
    clientId: brandProfile.client_id,
  });
}

/**
 * Generate ad copy.
 */
async function generateAdCopy({ brandProfile, offering, goal }) {
  const systemPrompt = `Brand voice profile: ${JSON.stringify(brandProfile.voice_json)}`;

  return callClaude({
    promptKey: 'ad_copy',
    vars: {
      brand_name: brandProfile.brand_name,
      industry: brandProfile.industry,
      offering,
      audience: brandProfile.audience,
      goal,
    },
    systemPrompt,
    clientId: brandProfile.client_id,
  });
}

/**
 * Generate PR pitch.
 */
async function generatePRPitch({ brandProfile, journalistName, publication, recentArticle, newsAngle }) {
  return callClaude({
    promptKey: 'pr_pitch',
    vars: {
      brand_name: brandProfile.brand_name,
      journalist_name: journalistName,
      publication,
      recent_article: recentArticle,
      news_angle: newsAngle,
    },
    clientId: brandProfile.client_id,
  });
}

/**
 * Generate monthly report narrative.
 */
async function generateReportNarrative({ brandProfile, period, metrics, topPosts }) {
  return callClaude({
    promptKey: 'monthly_report_narrative',
    vars: {
      brand_name: brandProfile.brand_name,
      period,
      metrics_json: metrics,
      top_posts: topPosts,
    },
    clientId: brandProfile.client_id,
    parseJson: false,
  });
}

/**
 * Generate upsell email.
 */
async function generateUpsellEmail({ clientName, currentTier, triggerReason, recentWin, targetTier, price }) {
  return callClaude({
    promptKey: 'upsell_email',
    vars: {
      client_name: clientName,
      current_tier: currentTier,
      trigger_reason: triggerReason,
      recent_win: recentWin,
      target_tier: targetTier,
      price,
    },
  });
}

/**
 * Generate service proposal.
 */
async function generateProposal({ companyName, contactName, tier, price, painPoints, goals }) {
  return callClaude({
    promptKey: 'proposal_generator',
    vars: {
      company_name: companyName,
      contact_name: contactName,
      tier,
      price,
      pain_points: painPoints,
      goals,
    },
  });
}

module.exports = {
  callClaude,
  interpolatePrompt,
  generateContent,
  reviewContent,
  reviseContent,
  scoreLead,
  generateOutreachEmail,
  buildBrandVoice,
  researchIndustry,
  generateVideoScript,
  generateAdCopy,
  generatePRPitch,
  generateReportNarrative,
  generateUpsellEmail,
  generateProposal,
};
