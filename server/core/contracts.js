/**
 * OpenGame Config-First Contracts & Shared Utilities
 * Single source of truth for canonical phases, personalities, normalization & Spanish validation.
 */

export const HOST_PERSONALITIES_LIST = [
  { id: 'FAMILIAR_SARCASTICO', label: 'Familiar Sarcástico (Ingenio)' },
  { id: 'FIESTA_PICANTE', label: 'Fiesta Picante (Irreverente)' },
  { id: 'JUEZ_TIRANO', label: 'Juez Tirano (Teatral)' },
  { id: 'ZEN_PASIVO_AGRESIVO', label: 'Zen Pasivo-Agresivo (Místico)' }
];

export const PLAY_MODES_LIST = [
  { id: 'FFA', label: 'Todos vs Todos', short: 'FFA', icon: '👑' },
  { id: 'TEAMS', label: 'Equipos (Rojo vs Azul)', short: 'EQUIPOS', icon: '⚔️' },
  { id: '1V1', label: 'Duelo 1 vs 1', short: '1V1', icon: '⚡' }
];

export const GAME_MODE_RULES = {
  'duelo-ocurrencias': { minPlayers: 3, maxPlayers: 10, modes: ['FFA', 'TEAMS'] },
  'impostor-silicio':  { minPlayers: 3, maxPlayers: 10, modes: ['FFA'] },
  'dilemas-extremos':  { minPlayers: 3, maxPlayers: 10, modes: ['FFA', 'TEAMS'] },
  'falso-sabio':       { minPlayers: 3, maxPlayers: 10, modes: ['FFA', 'TEAMS'] },
  'bomba-palabras':    { minPlayers: 2, maxPlayers: 10, modes: ['1V1', 'TEAMS', 'FFA'] },
  'trivia-caotica':    { minPlayers: 2, maxPlayers: 10, modes: ['1V1', 'TEAMS', 'FFA'] },
  'telepatia-fiesta':  { minPlayers: 2, maxPlayers: 10, modes: ['1V1', 'TEAMS', 'FFA'] },
  'trazo-expres':      { minPlayers: 2, maxPlayers: 10, modes: ['1V1', 'TEAMS', 'FFA'] },
  'pacto-traicion':    { minPlayers: 2, maxPlayers: 10, modes: ['1V1', 'TEAMS', 'FFA'] },
  'subasta-caotica':   { minPlayers: 2, maxPlayers: 10, modes: ['1V1', 'TEAMS', 'FFA'] }
};

export function getGameRuleMeta(gameId) {
  return GAME_MODE_RULES[gameId] || { minPlayers: 2, maxPlayers: 10, modes: ['FFA'] };
}

/**
 * Automatically adapts allowed and active play modes to the live player count.
 * - <= 2 players: strictly '1V1' on 1v1-capable games (no Teams/FFA toggle needed).
 * - === 3 players: strictly 'FFA' (never 1v1, never uneven 2v1 Teams).
 * - >= 4 players: 'FFA' and 'TEAMS' (when supported by game), never 1v1.
 */
export function resolveRoomPlayMode(gameId, playerCount, currentMode = 'FFA') {
  const meta = getGameRuleMeta(gameId);
  const n = Math.max(0, Number(playerCount) || 0);
  let allowed = [];

  if (n <= 2) {
    allowed = meta.modes.includes('1V1') ? ['1V1'] : ['FFA'];
  } else if (n === 3) {
    allowed = ['FFA'];
  } else {
    allowed = meta.modes.filter(m => m === 'FFA' || m === 'TEAMS');
    if (allowed.length === 0) allowed = ['FFA'];
  }

  const playMode = allowed.includes(currentMode) ? currentMode : allowed[0];
  return { playMode, allowedModes: allowed };
}

export const CANONICAL_PHASES = Object.freeze({
  HOW_TO_PLAY: 'HOW_TO_PLAY',
  RESULTS: 'RESULTS',
  PODIUM: 'PODIUM'
});

/**
 * Strips accents, punctuation and uppercases for reliable Spanish comparisons.
 */
export function normalizeSpanish(text = '') {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-ZÑ0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes simple similarity ratio (0..1) based on Dice bigrams for anti-truth / anti-duplicate bluff checks.
 */
export function spanishSimilarity(a, b) {
  const s1 = normalizeSpanish(a).replace(/\s+/g, '');
  const s2 = normalizeSpanish(b).replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.includes(s2) || s2.includes(s1)) {
    return Math.min(s1.length, s2.length) / Math.max(s1.length, s2.length);
  }
  if (s1.length < 2 || s2.length < 2) return 0;

  const bigrams = new Map();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const cnt = bigrams.get(bg) || 0;
    if (cnt > 0) {
      bigrams.set(bg, cnt - 1);
      matches++;
    }
  }
  return (2 * matches) / ((s1.length - 1) + (s2.length - 1));
}

/**
 * Rejects obvious keyboard-smash / gibberish in Spanish word bomb while allowing real words.
 */
export function isPlausibleSpanishWord(rawWord) {
  const clean = String(rawWord || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-ZÑ]/g, '');

  if (clean.length < 3 || clean.length > 28) {
    return { valid: false, reason: 'La palabra debe tener entre 3 y 28 letras reales.' };
  }
  // Reject 3+ identical consecutive letters ("AAA", "XXX", "ZZZ")
  if (/(.)\1\1/.test(clean)) {
    return { valid: false, reason: 'No se valen letras repetidas sin sentido.' };
  }
  // Must contain at least one vowel AND at least one consonant (blocks "AEIOU", "AEIO")
  const vowelCount = (clean.match(/[AEIOU]/g) || []).length;
  const consonantCount = (clean.match(/[BCDFGHJKLMNÑPQRSTVWXYZ]/g) || []).length;
  if (vowelCount === 0 || consonantCount === 0) {
    return { valid: false, reason: 'Debe combinar vocales y consonantes como una palabra real.' };
  }
  // Reject 3+ consecutive vowels ("AEIOU", "AEIQUIO" abuse) except real common patterns or 4+ streaks
  if (/[AEIOU]{3,}/.test(clean)) {
    return { valid: false, reason: 'Demasiadas vocales seguidas: escribe una palabra real.' };
  }
  // Reject repeating 2-char syllables ("CACACA", "LALALA")
  if (/^(.{2})\1{1,}$/.test(clean)) {
    return { valid: false, reason: 'No se valen sílabas repetidas sin sentido.' };
  }
  // Reject extreme consonant clusters (4+ consonants in a row like "XXXTR", "ASDFG", "ZXCVB")
  if (/[BCDFGHJKLMNÑPQRSTVWXYZ]{4,}/.test(clean)) {
    return { valid: false, reason: 'Demasiadas consonantes seguidas: escribe una palabra real.' };
  }
  // Reject common keyboard mashes
  if (/(QWERT|ASDF|ZXCV|QAZW|XXXX|ZZZZ)/.test(clean)) {
    return { valid: false, reason: '¡Eso parece teclazo al azar! Escribe una palabra de verdad.' };
  }
  return { valid: true, normalized: clean };
}

/**
 * Simple Spanish stemmer to block plural clones (PERRO vs PERROS, CASA vs CASAS).
 */
export function stemSpanishWord(cleanWord = '') {
  let w = normalizeSpanish(cleanWord).replace(/\s+/g, '');
  if (w.length > 4 && w.endsWith('ES')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('S')) w = w.slice(0, -1);
  return w;
}

const NUMERIC_CHEAT_WORDS = [
  'CERO', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ',
  'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'VEINTE', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA', 'CIEN',
  'PORCIENTO', 'PORCENTAJE', 'MITAD', 'TERCIO', 'IZQUIERDA', 'DERECHA', 'CENTRO', 'MAXIMO', 'MINIMO', 'EXACTO', 'EXACTAMENTE'
];

export function containsNumericOrAxisCheat(clue, leftLabel = '', rightLabel = '') {
  const raw = String(clue || '');
  if (/\d|%/.test(raw)) {
    return '¡Trampa detectada! Prohibido usar números o porcentajes en la señal.';
  }
  const tokens = normalizeSpanish(raw).split(' ').filter(Boolean);
  for (const t of tokens) {
    if (NUMERIC_CHEAT_WORDS.includes(t) || /^(DIECI|VEINTI)[A-Z]+$/.test(t)) {
      return '¡Sin spoilers numéricos ni palabras de dirección ("cien", "mitad", "izquierda")!';
    }
  }
  const axisWords = new Set(
    [...normalizeSpanish(leftLabel).split(' '), ...normalizeSpanish(rightLabel).split(' ')]
      .filter(w => w.length >= 5)
  );
  if (tokens.some(t => axisWords.has(t))) {
    return '¡No copies palabras del título de los extremos del espectro!';
  }
  return null;
}
