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

/**
 * Picks N fresh items from pool tracking used indices/keys in usedSet.
 */
export function drawUnusedItems(pool, usedSet, count = 1, keyFn = (item, idx) => idx) {
  if (!Array.isArray(pool) || pool.length === 0) return [];
  let candidates = pool
    .map((item, idx) => ({ item, key: keyFn(item, idx) }))
    .filter(entry => !usedSet.has(entry.key));

  if (candidates.length < count) {
    usedSet.clear();
    candidates = pool.map((item, idx) => ({ item, key: keyFn(item, idx) }));
  }

  const shuffled = [...candidates].sort(() => Math.random() - 0.5);
  const picked = shuffled.slice(0, count);
  for (const p of picked) usedSet.add(p.key);
  return picked.map(p => p.item);
}
