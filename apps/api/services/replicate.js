const Replicate = require('replicate');
const { supabaseAdmin } = require('@autopromo/shared/db');
const { RETRY_CONFIG, API_COST_ESTIMATES } = require('@autopromo/shared/constants');
const storageService = require('./storage');

let _replicate = null;
function getReplicate() {
  if (!_replicate) {
    _replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN || '' });
  }
  return _replicate;
}

const SDXL_MODEL = 'stability-ai/sdxl:39ed52f2a78e934b3ba6e2a89f5b1c712de7dfea535525255b1aa35c5565e08b';

/**
 * Generate an image from a text prompt using Stable Diffusion XL.
 * @param {Object} params
 * @param {string} params.prompt - Image generation prompt
 * @param {string} params.negativePrompt - What to avoid in the image
 * @param {string} params.clientId - Client ID for cost logging
 * @param {string} params.contentItemId - Content item ID for linking
 * @param {number} params.width - Image width (default 1024)
 * @param {number} params.height - Image height (default 1024)
 * @returns {Object} { imageUrl, costUsd }
 */
async function generateImage({ prompt, negativePrompt, clientId, contentItemId, width, height }) {
  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const output = await getReplicate().run(SDXL_MODEL, {
        input: {
          prompt,
          negative_prompt: negativePrompt || 'low quality, blurry, distorted, watermark, text overlay',
          width: width || 1024,
          height: height || 1024,
          num_outputs: 1,
          scheduler: 'K_EULER',
          num_inference_steps: 30,
          guidance_scale: 7.5,
        },
      });

      const imageUrl = output[0];

      // Download the image and upload to R2
      const response = await fetch(imageUrl);
      const imageBuffer = Buffer.from(await response.arrayBuffer());
      const key = `images/${clientId || 'global'}/${Date.now()}.png`;

      const r2Url = await storageService.upload({
        key,
        body: imageBuffer,
        contentType: 'image/png',
      });

      // Log cost
      const costUsd = API_COST_ESTIMATES.replicate_per_image;
      if (supabaseAdmin) {
        await supabaseAdmin.from('costs').insert({
          category: 'replicate',
          client_id: clientId || null,
          amount_usd: costUsd,
          units: 'images',
          unit_count: 1,
          notes: `SDXL, prompt: ${prompt.substring(0, 100)}`,
        });

        // Update content item with image URL if provided
        if (contentItemId) {
          await supabaseAdmin
            .from('content_items')
            .update({ image_url: r2Url })
            .eq('id', contentItemId);
        }
      }

      return { imageUrl: r2Url, costUsd };
    } catch (err) {
      lastError = err;
      console.error(`Replicate attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

module.exports = {
  generateImage,
};
