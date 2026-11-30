/**
 * OpenGame Content Loader
 * Loads base JSON question/prompt banks from server/content/*.json,
 * merges verified AI-forged overlay files from server/content/generated/*.json
 * with live hot-reload on file change, Fisher-Yates shuffle, and cross-match LRU history.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(__dirname, '..', 'content');
const GENERATED_DIR = path.join(CONTENT_DIR, 'generated');
const MAX_GENERATED_PER_BANK = 500;

const cache = new Map(); // name -> { mtimeSig, data }
const recentGlobalByDeck = new Map(); // deckId -> string[] FIFO

const AUDIENCE_MAP_GAMES = new Set(['dilemas-extremos', 'impostor-silicio']);
const OBJECT_KEY_BY_GAME = {
  'trivia-caotica': 'questions',
  'falso-sabio': 'questions',
  'telepatia-fiesta': 'prompts',
  'trazo-expres': 'prompts',
  'duelo-ocurrencias': 'prompts',
  'bomba-palabras': 'prompts',
  'subasta-caotica': 'items',
  'pacto-traicion': 'vaults'
};

function ensureGeneratedDir() {
  if (!fs.existsSync(GENERATED_DIR)) {
    fs.mkdirSync(GENERATED_DIR, { recursive: true });
  }
}

function getFileMtime(filePath) {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch (_) {
    return 0;
  }
}

function dedupList(list, keyFn) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const k = String(keyFn(item)).toLowerCase().trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

export function getPrimaryItemKey(gameId, item) {
  if (!item || typeof item !== 'object') return String(item || '');
  return String(
    item.question ||
    item.fact ||
    item.topic ||
    item.text ||
    item.word ||
    item.name ||
    item.title ||
    item.prompt ||
    item.id ||
    ''
  );
}

function mergeBankData(name, baseData, genData) {
  if (!genData || typeof genData !== 'object') return baseData;

  if (AUDIENCE_MAP_GAMES.has(name)) {
    const merged = {};
    const audiences = new Set([...Object.keys(baseData || {}), ...Object.keys(genData || {})]);
    for (const aud of audiences) {
      const bArr = Array.isArray(baseData?.[aud]) ? baseData[aud] : [];
      const gArr = Array.isArray(genData?.[aud]) ? genData[aud] : [];
      merged[aud] = dedupList([...bArr, ...gArr], it => getPrimaryItemKey(name, it));
    }
    return merged;
  }

  const listKey = OBJECT_KEY_BY_GAME[name];
  if (listKey) {
    const merged = { ...baseData };
    const bArr = Array.isArray(baseData?.[listKey]) ? baseData[listKey] : [];
    const gArr = Array.isArray(genData?.[listKey]) ? genData[listKey] : [];
    merged[listKey] = dedupList([...bArr, ...gArr], it => getPrimaryItemKey(name, it));
    if (name === 'pacto-traicion' && Array.isArray(genData?.quickSignals)) {
      merged.quickSignals = dedupList([...(baseData.quickSignals || []), ...genData.quickSignals], s => s);
    }
    return merged;
  }

  return baseData;
}

export function invalidateContentCache(name = null) {
  if (name) cache.delete(name);
  else cache.clear();
}

export function loadContent(name) {
  const basePath = path.join(CONTENT_DIR, `${name}.json`);
  const genPath = path.join(GENERATED_DIR, `${name}.json`);
  const mtimeSig = `${getFileMtime(basePath)}:${getFileMtime(genPath)}`;

  const cached = cache.get(name);
  if (cached && cached.mtimeSig === mtimeSig) {
    return cached.data;
  }

  const baseData = JSON.parse(fs.readFileSync(basePath, 'utf8'));
  let genData = null;
  if (fs.existsSync(genPath)) {
    try {
      genData = JSON.parse(fs.readFileSync(genPath, 'utf8'));
    } catch (_) {
      genData = null;
    }
  }

  const merged = mergeBankData(name, baseData, genData);
  cache.set(name, { mtimeSig, data: merged });
  return merged;
}

/**
 * Returns flat array of all current items in a game bank (base + generated).
 */
export function getFlatBankItems(name) {
  const data = loadContent(name);
  if (AUDIENCE_MAP_GAMES.has(name)) {
    return Object.values(data).flat().filter(Boolean);
  }
  const key = OBJECT_KEY_BY_GAME[name];
  return key && Array.isArray(data?.[key]) ? data[key] : [];
}

/**
 * Counts base vs generated items for status/telemetry endpoints.
 */
export function getContentInventoryCounts(name) {
  const basePath = path.join(CONTENT_DIR, `${name}.json`);
  const genPath = path.join(GENERATED_DIR, `${name}.json`);
  const countInObj = (obj) => {
    if (!obj) return 0;
    if (AUDIENCE_MAP_GAMES.has(name)) {
      return Object.values(obj).reduce((sum, v) => sum + (Array.isArray(v) ? v.length : 0), 0);
    }
    const key = OBJECT_KEY_BY_GAME[name];
    return key && Array.isArray(obj[key]) ? obj[key].length : 0;
  };
  let baseCount = 0;
  let generatedCount = 0;
  try { baseCount = countInObj(JSON.parse(fs.readFileSync(basePath, 'utf8'))); } catch (_) {}
  try {
    if (fs.existsSync(genPath)) generatedCount = countInObj(JSON.parse(fs.readFileSync(genPath, 'utf8')));
  } catch (_) {}
  return { base: baseCount, generated: generatedCount, total: baseCount + generatedCount };
}

/**
 * Persists a single verified item (with optional audience bucket for map-structured games)
 * into server/content/generated/<name>.json and invalidates cache immediately.
 */
export function appendGeneratedItem(name, item, audienceBucket = null) {
  ensureGeneratedDir();
  const genPath = path.join(GENERATED_DIR, `${name}.json`);
  let genData = {};
  if (fs.existsSync(genPath)) {
    try {
      genData = JSON.parse(fs.readFileSync(genPath, 'utf8')) || {};
    } catch (_) {
      genData = {};
    }
  }

  const keyStr = getPrimaryItemKey(name, item).toLowerCase().trim();
  const existingKeys = new Set(getFlatBankItems(name).map(x => getPrimaryItemKey(name, x).toLowerCase().trim()));
  if (!keyStr || existingKeys.has(keyStr)) {
    return { added: false, reason: 'duplicate_key' };
  }

  if (AUDIENCE_MAP_GAMES.has(name)) {
    const aud = audienceBucket || 'familia';
    if (!Array.isArray(genData[aud])) genData[aud] = [];
    genData[aud].push(item);
    const maxPerAud = Math.floor(MAX_GENERATED_PER_BANK / 4);
    while (genData[aud].length > maxPerAud) genData[aud].shift();
  } else {
    const listKey = OBJECT_KEY_BY_GAME[name];
    if (!listKey) return { added: false, reason: 'unsupported_bank' };
    if (!Array.isArray(genData[listKey])) genData[listKey] = [];
    genData[listKey].push(item);
    while (genData[listKey].length > MAX_GENERATED_PER_BANK) genData[listKey].shift();
  }

  fs.writeFileSync(genPath, JSON.stringify(genData, null, 2), 'utf8');
  invalidateContentCache(name);
  return { added: true };
}

function shuffleFisherYates(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Picks N fresh items from pool tracking used keys across:
 *   1) current match (usedSet)
 *   2) previous matches in the same room (roomHistorySet)
 *   3) recent draws across new rooms on this server (recentGlobalByDeck[deckId])
 */
export function drawUnusedItems(pool, usedSet, count = 1, keyFn = (item, idx) => idx, roomHistorySet = null, deckId = null) {
  if (!Array.isArray(pool) || pool.length === 0) return [];
  const indexed = pool.map((item, idx) => ({ item, key: String(keyFn(item, idx)) }));

  const globalQueue = deckId ? (recentGlobalByDeck.get(deckId) || []) : [];
  const globalSet = new Set(globalQueue);

  let candidates = indexed.filter(
    e => !usedSet.has(e.key) && (!roomHistorySet || !roomHistorySet.has(e.key)) && !globalSet.has(e.key)
  );

  if (candidates.length < count) {
    candidates = indexed.filter(e => !usedSet.has(e.key) && (!roomHistorySet || !roomHistorySet.has(e.key)));
  }

  if (candidates.length < count && roomHistorySet) {
    roomHistorySet.clear();
    candidates = indexed.filter(e => !usedSet.has(e.key) && !globalSet.has(e.key));
    if (candidates.length < count) {
      candidates = indexed.filter(e => !usedSet.has(e.key));
    }
  }

  if (candidates.length < count) {
    usedSet.clear();
    candidates = indexed;
  }

  const shuffled = shuffleFisherYates(candidates);
  const picked = shuffled.slice(0, count);

  const maxGlobalKeep = Math.min(60, Math.max(4, Math.floor(pool.length * 0.45)));
  for (const p of picked) {
    usedSet.add(p.key);
    if (roomHistorySet) roomHistorySet.add(p.key);
    if (deckId) {
      globalQueue.push(p.key);
      while (globalQueue.length > maxGlobalKeep) globalQueue.shift();
      recentGlobalByDeck.set(deckId, globalQueue);
    }
  }
  return picked.map(p => p.item);
}
