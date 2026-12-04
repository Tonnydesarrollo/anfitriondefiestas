/**
 * Host Text-to-Speech Service
 * Combines fast-probed Voice Studio endpoints (when online) with built-in
 * Microsoft Edge Neural TTS (`msedge-tts`) so every host voice speaks genuine
 * studio Spanish audio reliably without requiring a local GPU daemon.
 */

import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const MAX_CACHE_ITEMS = 120;
const VOICE_STUDIO_PROBE_TTL_MS = 60000;
const EDGE_CONNECT_TIMEOUT_MS = 4500;
const EDGE_SYNTH_TIMEOUT_MS = 9000;

const audioCache = new Map(); // cacheKey -> { buffer, contentType, engine }
const inFlightRequests = new Map(); // cacheKey -> Promise<{ buffer, contentType, engine }>

let studioProbeCache = {
  checkedAt: 0,
  activeBaseUrl: null,
  profiles: []
};

/**
 * Normalizes and caps text for speech synthesis without SSML injection risks.
 */
function sanitizeSpeechText(rawText) {
  return String(rawText || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '') // strip emojis so voices don't read unicode glyphs awkwardly
    .replace(/&/g, ' y ')
    .replace(/[<>"']/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 480);
}

/**
 * Keeps Edge Neural prosody strictly at native neural rate/pitch ('default')
 * so Microsoft's neural model never passes through metallic time/pitch warping.
 */
function buildProsodyOptions(_profile, _overrideSpeed) {
  return { pitch: 'default', rate: 'default' };
}

function getFromCache(key) {
  if (!audioCache.has(key)) return null;
  const val = audioCache.get(key);
  // Refresh LRU order
  audioCache.delete(key);
  audioCache.set(key, val);
  return val;
}

function saveToCache(key, value) {
  if (!value?.buffer || value.buffer.length < 256) return;
  if (audioCache.has(key)) audioCache.delete(key);
  audioCache.set(key, value);
  if (audioCache.size > MAX_CACHE_ITEMS) {
    const oldestKey = audioCache.keys().next().value;
    audioCache.delete(oldestKey);
  }
}

/**
 * Probes configured Voice Studio servers in parallel (900ms max total, cached 60s)
 * so offline endpoints never stall /api/tts requests.
 */
export async function probeVoiceStudio(endpoints = []) {
  const now = Date.now();
  if (now - studioProbeCache.checkedAt < VOICE_STUDIO_PROBE_TTL_MS) {
    return studioProbeCache;
  }

  let activeBaseUrl = null;
  let profiles = [];

  try {
    const settled = await Promise.allSettled(
      endpoints.map(async (baseUrl) => {
        const target = baseUrl.endsWith('/api') ? `${baseUrl}/status` : `${baseUrl}/profiles`;
        const resp = await fetch(target, { signal: AbortSignal.timeout(900) });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        const online = data.online !== undefined ? Boolean(data.online) : true;
        const ready = data.ready !== undefined ? Boolean(data.ready) : true;
        const found = Array.isArray(data)
          ? data
          : Array.isArray(data.profiles)
            ? data.profiles
            : [];
        if (!online || !ready || found.length === 0) throw new Error('offline');
        return { baseUrl, profiles: found };
      })
    );

    const firstHealthy = settled.find((r) => r.status === 'fulfilled');
    if (firstHealthy) {
      activeBaseUrl = firstHealthy.value.baseUrl;
      profiles = firstHealthy.value.profiles;
    }
  } catch (_) {
    // All configured Voice Studio endpoints offline or timed out cleanly within 900ms
  }

  studioProbeCache = { checkedAt: now, activeBaseUrl, profiles };
  return studioProbeCache;
}

async function synthesizeViaVoiceStudio(baseUrl, text, voiceId, speed) {
  const target = baseUrl.endsWith('/api') ? `${baseUrl}/tts` : `${baseUrl}/v1/audio/speech`;
  const resp = await fetch(target, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer palomares-voicestudio-local-2026'
    },
    body: JSON.stringify({
      model: 'omnivoice-v1',
      input: text,
      voice: voiceId,
      language: 'es',
      speed,
      response_format: 'wav'
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!resp.ok) return null;
  const contentType = resp.headers.get('content-type') || 'audio/wav';
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length < 256) return null;
  return { buffer: buf, contentType, engine: 'voice-studio' };
}

async function synthesizeViaEdgeNeural(text, profile, overrideSpeed) {
  const cleanText = sanitizeSpeechText(text);
  if (!cleanText) return null;

  const baseVoice = profile?.base_voice || 'es-MX-JorgeNeural';
  const prosody = buildProsodyOptions(profile, overrideSpeed);

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: EDGE_CONNECT_TIMEOUT_MS,
    synthesisTimeoutMs: EDGE_SYNTH_TIMEOUT_MS
  });

  try {
    await tts.setMetadata(baseVoice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(cleanText, prosody);
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    if (buffer.length < 256) return null;
    return { buffer, contentType: 'audio/mpeg', engine: 'edge-neural' };
  } finally {
    try { tts.close(); } catch (_) {}
  }
}

/**
 * Synthesizes host speech audio using Voice Studio if online, or built-in
 * Microsoft Edge Neural voices matched to the selected host character.
 */
export async function synthesizeHostSpeech({ text, voiceId, speed, endpoints = [], profiles = [] }) {
  const cleanText = sanitizeSpeechText(text);
  if (!cleanText) return null;

  const resolvedVoiceId = String(voiceId || 'host-cookie-jackbox').replace(/^vs:/, '').trim();
  const profile = profiles.find(p => p.id === resolvedVoiceId) || profiles[0] || null;
  const prosody = buildProsodyOptions(profile, speed);
  const cacheKey = `v3|${resolvedVoiceId}|${cleanText}`;

  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  if (inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const job = (async () => {
    const studio = await probeVoiceStudio(endpoints);
    if (studio.activeBaseUrl) {
      try {
        const res = await synthesizeViaVoiceStudio(studio.activeBaseUrl, cleanText, resolvedVoiceId, prosody.rate);
        if (res) {
          saveToCache(cacheKey, res);
          return res;
        }
      } catch (_) {
        // Invalidate stale probe on failure and fall through immediately to Edge Neural
        studioProbeCache.checkedAt = 0;
      }
    }

    try {
      const edgeRes = await synthesizeViaEdgeNeural(cleanText, profile, speed);
      if (edgeRes) {
        saveToCache(cacheKey, edgeRes);
        return edgeRes;
      }
    } catch (err) {
      console.warn('[TTS] Edge Neural synthesis failed:', err?.message || err);
    }

    return null;
  })();

  inFlightRequests.set(cacheKey, job);
  try {
    return await job;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}
