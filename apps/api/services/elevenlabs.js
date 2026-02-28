const { supabaseAdmin } = require('@autopromo/shared/db');
const { RETRY_CONFIG, API_COST_ESTIMATES } = require('@autopromo/shared/constants');
const storageService = require('./storage');

const API_BASE = 'https://api.elevenlabs.io/v1';
const API_KEY = process.env.ELEVENLABS_API_KEY;
const DEFAULT_VOICE_ID = process.env.ELEVENLABS_VOICE_ID_EN;

/**
 * Generate text-to-speech audio via ElevenLabs.
 * @param {Object} params
 * @param {string} params.text - Text to convert to speech
 * @param {string} params.voiceId - ElevenLabs voice ID (optional, uses default)
 * @param {string} params.clientId - Client ID for cost logging
 * @param {string} params.filename - Desired filename for R2 storage
 * @returns {Object} { audioUrl, duration, costUsd }
 */
async function generateSpeech({ text, voiceId, clientId, filename }) {
  const voice = voiceId || DEFAULT_VOICE_ID;

  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const response = await fetch(`${API_BASE}/text-to-speech/${voice}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'xi-api-key': API_KEY,
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_multilingual_v2',
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
            style: 0.5,
            use_speaker_boost: true,
          },
        }),
      });

      if (!response.ok) {
        throw new Error(`ElevenLabs API ${response.status}: ${await response.text()}`);
      }

      const audioBuffer = Buffer.from(await response.arrayBuffer());
      const key = filename || `voiceovers/${clientId || 'global'}/${Date.now()}.mp3`;

      // Upload to R2
      const audioUrl = await storageService.upload({
        key,
        body: audioBuffer,
        contentType: 'audio/mpeg',
      });

      // Estimate cost and log
      const charCount = text.length;
      const costUsd = charCount * API_COST_ESTIMATES.elevenlabs_per_char;

      if (supabaseAdmin) {
        await supabaseAdmin.from('costs').insert({
          category: 'elevenlabs',
          client_id: clientId || null,
          amount_usd: costUsd,
          units: 'characters',
          unit_count: charCount,
          notes: `voice: ${voice}, text length: ${charCount}`,
        });
      }

      return { audioUrl, charCount, costUsd };
    } catch (err) {
      lastError = err;
      console.error(`ElevenLabs attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

/**
 * List available voices.
 */
async function listVoices() {
  const response = await fetch(`${API_BASE}/voices`, {
    headers: { 'xi-api-key': API_KEY },
  });

  if (!response.ok) {
    throw new Error(`ElevenLabs voices API ${response.status}`);
  }

  const data = await response.json();
  return data.voices;
}

module.exports = {
  generateSpeech,
  listVoices,
};
