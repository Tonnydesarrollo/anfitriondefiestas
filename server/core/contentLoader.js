/**
 * OpenGame Content Loader
 * Loads JSON question/prompt banks cleanly from server/content/*.json
 * with non-repeating random selection per match.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(__dirname, '..', 'content');
const cache = new Map();

export function loadContent(name) {
  if (cache.has(name)) return cache.get(name);
  const filePath = path.join(CONTENT_DIR, `${name}.json`);
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  cache.set(name, parsed);
  return parsed;
}

const recentGlobalByDeck = new Map(); // deckId -> string[] FIFO (anti-repeat across brand-new rooms)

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

  const maxGlobalKeep = Math.min(45, Math.max(4, Math.floor(pool.length * 0.45)));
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
