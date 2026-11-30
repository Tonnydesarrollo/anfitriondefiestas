/**
 * Content Forge Worker — Orquestador de Agentes Generador + Verificador
 * Puede correr:
 *   1) Embebido en background si CONTENT_FORGE_ENABLED=true
 *   2) Como proceso en la PC con GPU (GTX 1650 + Ollama) empujando lotes aprobados al Docker en producción:
 *      node server/ai/contentForgeWorker.js --once --push-to=http://100.100.148.80:3000 --count=5
 *      node server/ai/contentForgeWorker.js --daemon --push-to=http://100.100.148.80:3000
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getFlatBankItems,
  getContentInventoryCounts,
  appendGeneratedItem,
  getPrimaryItemKey
} from '../core/contentLoader.js';
import { checkOllamaHealth, generateCandidateForGame } from './contentGenerator.js';
import { verifyCandidateDeterministic, verifyCandidateFull } from './contentVerifier.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GENERATED_DIR = path.resolve(__dirname, '..', 'content', 'generated');
const STATS_FILE = path.join(GENERATED_DIR, '_forge_stats.json');

export const FORGE_GAMES = [
  'trivia-caotica',
  'falso-sabio',
  'dilemas-extremos',
  'duelo-ocurrencias',
  'impostor-silicio',
  'telepatia-fiesta',
  'trazo-expres',
  'subasta-caotica',
  'pacto-traicion'
];

let isCycleRunning = false;
let daemonInterval = null;

function readStats() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
    }
  } catch (_) {}
  return {
    totalAttempts: 0,
    totalApproved: 0,
    totalRejectedLayer1: 0,
    totalRejectedLayer2Critic: 0,
    totalGeneratorErrors: 0,
    lastRunAt: null,
    ollamaOnline: false,
    recentEvents: []
  };
}

function saveStats(stats) {
  if (!fs.existsSync(GENERATED_DIR)) fs.mkdirSync(GENERATED_DIR, { recursive: true });
  while (stats.recentEvents.length > 35) stats.recentEvents.pop();
  fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2), 'utf8');
}

function normalizeCandidateForSave(gameId, candidate, audienceBucket) {
  const clean = { ...candidate };
  if (gameId === 'dilemas-extremos' && !clean.id) {
    clean.id = `gen_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }
  if (gameId === 'duelo-ocurrencias' && !clean.audience) {
    clean.audience = audienceBucket || 'amigos';
  }
  return clean;
}

/**
 * Ejecuta un ciclo de generación + doble verificación (Capa 1 + Agente Crítico LLM).
 */
export async function runForgeCycle(options = {}) {
  if (isCycleRunning) {
    return { skipped: true, reason: 'Ya hay un ciclo Forge ejecutándose.' };
  }
  isCycleRunning = true;

  const stats = readStats();
  const countPerCycle = Math.max(1, Math.min(20, Number(options.countPerCycle) || 3));
  const ollamaHost = options.ollamaHost || process.env.CONTENT_OLLAMA_HOST || process.env.OLLAMA_HOST || 'http://localhost:11434';
  const pushTo = options.pushTo ? String(options.pushTo).replace(/\/$/, '') : null;

  try {
    const health = await checkOllamaHealth(ollamaHost);
    stats.ollamaOnline = health.online;
    stats.lastRunAt = new Date().toISOString();

    if (!health.online) {
      saveStats(stats);
      return {
        skipped: true,
        ollamaOnline: false,
        reason: `Ollama no disponible en ${ollamaHost}`
      };
    }

    // Priorizar juegos con menos ítems generados para equilibrar expansión continua
    const targetGames = Array.isArray(options.games) && options.games.length > 0
      ? options.games.filter(g => FORGE_GAMES.includes(g))
      : [...FORGE_GAMES].sort((a, b) => getContentInventoryCounts(a).generated - getContentInventoryCounts(b).generated);

    const cycleResults = [];
    const approvedBatchForRemote = [];

    for (let i = 0; i < countPerCycle; i++) {
      const gameId = targetGames[i % targetGames.length];
      const existing = getFlatBankItems(gameId);
      stats.totalAttempts++;

      const gen = await generateCandidateForGame(gameId, existing, {
        ollamaHost,
        model: options.genModel,
        audience: options.audience
      });

      if (!gen.success) {
        stats.totalGeneratorErrors++;
        const ev = { ts: new Date().toISOString(), gameId, status: 'gen_error', reason: gen.reason };
        stats.recentEvents.unshift(ev);
        cycleResults.push(ev);
        continue;
      }

      const candidate = normalizeCandidateForSave(gameId, gen.candidate, gen.audienceBucket);
      const verdict = await verifyCandidateFull(gameId, candidate, existing, {
        ollamaHost,
        model: options.criticModel,
        audienceBucket: gen.audienceBucket,
        sourceContext: gen.sourceContext,
        skipCritic: Boolean(options.skipCritic)
      });

      const preview = getPrimaryItemKey(gameId, candidate).slice(0, 75);

      if (!verdict.approved) {
        if (verdict.stage === 'layer1_deterministic') stats.totalRejectedLayer1++;
        else stats.totalRejectedLayer2Critic++;
        const ev = {
          ts: new Date().toISOString(),
          gameId,
          status: 'rejected',
          stage: verdict.stage,
          score: verdict.score,
          preview,
          reason: verdict.reason
        };
        stats.recentEvents.unshift(ev);
        cycleResults.push(ev);
        continue;
      }

      if (pushTo) {
        approvedBatchForRemote.push({
          gameId,
          item: candidate,
          audienceBucket: gen.audienceBucket,
          criticScore: verdict.score,
          criticReason: verdict.reason
        });
      }

      const saveRes = appendGeneratedItem(gameId, candidate, gen.audienceBucket);
      if (saveRes.added) stats.totalApproved++;

      const ev = {
        ts: new Date().toISOString(),
        gameId,
        status: saveRes.added ? 'approved' : 'duplicate_on_save',
        score: verdict.score,
        preview,
        reason: verdict.reason
      };
      stats.recentEvents.unshift(ev);
      cycleResults.push(ev);
    }

    let remoteSync = null;
    if (pushTo && approvedBatchForRemote.length > 0) {
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (process.env.CONTENT_FORGE_TOKEN) {
          headers['x-forge-token'] = process.env.CONTENT_FORGE_TOKEN;
        }
        const resp = await fetch(`${pushTo}/api/forge/ingest`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ items: approvedBatchForRemote }),
          signal: AbortSignal.timeout(8000)
        });
        remoteSync = resp.ok ? await resp.json() : { error: `HTTP ${resp.status}` };
      } catch (err) {
        remoteSync = { error: err.message };
      }
    }

    saveStats(stats);
    return {
      skipped: false,
      ollamaOnline: true,
      processed: cycleResults.length,
      approved: cycleResults.filter(r => r.status === 'approved').length,
      rejected: cycleResults.filter(r => r.status === 'rejected').length,
      remoteSync,
      results: cycleResults
    };
  } finally {
    isCycleRunning = false;
  }
}

/**
 * Punto de entrada del endpoint HTTP POST /api/forge/ingest.
 * Re-verifica determinísticamente cada ítem en el servidor destino antes de persistir.
 */
export function ingestVerifiedBatch(entries = []) {
  if (!Array.isArray(entries)) return { addedCount: 0, rejectedCount: 0, results: [] };
  const stats = readStats();
  const results = [];
  let addedCount = 0;
  let rejectedCount = 0;

  for (const entry of entries) {
    const { gameId, item, audienceBucket, criticScore, criticReason } = entry || {};
    if (!FORGE_GAMES.includes(gameId) || !item) {
      rejectedCount++;
      results.push({ gameId, status: 'rejected', reason: 'Juego o formato inválido' });
      continue;
    }

    const existing = getFlatBankItems(gameId);
    const det = verifyCandidateDeterministic(gameId, item, existing, audienceBucket);
    if (!det.valid) {
      rejectedCount++;
      stats.totalRejectedLayer1++;
      results.push({ gameId, status: 'rejected', reason: det.reason });
      continue;
    }

    const saved = appendGeneratedItem(gameId, item, audienceBucket);
    if (saved.added) {
      addedCount++;
      stats.totalApproved++;
      stats.recentEvents.unshift({
        ts: new Date().toISOString(),
        gameId,
        status: 'ingested_remote',
        score: criticScore || 8,
        preview: getPrimaryItemKey(gameId, item).slice(0, 75),
        reason: criticReason || 'Sincronizado desde worker verificador'
      });
      results.push({ gameId, status: 'added' });
    } else {
      rejectedCount++;
      results.push({ gameId, status: 'duplicate', reason: saved.reason });
    }
  }

  stats.lastRunAt = new Date().toISOString();
  saveStats(stats);
  return { addedCount, rejectedCount, results };
}

export function getForgeStatus() {
  const inventory = {};
  for (const g of FORGE_GAMES) {
    inventory[g] = getContentInventoryCounts(g);
  }
  inventory['bomba-palabras'] = getContentInventoryCounts('bomba-palabras');
  return {
    enabledInServer: process.env.CONTENT_FORGE_ENABLED === 'true',
    isCycleRunning,
    stats: readStats(),
    inventory
  };
}

export function startBackgroundForgeIfEnabled() {
  if (process.env.CONTENT_FORGE_ENABLED !== 'true') {
    console.log('[ContentForge] Background daemon en servidor desactivado (usa worker GPU local o CONTENT_FORGE_ENABLED=true).');
    return;
  }
  const intervalMs = Math.max(30000, parseInt(process.env.CONTENT_FORGE_INTERVAL_MS || '120000', 10));
  const batchCount = Math.max(1, parseInt(process.env.CONTENT_FORGE_BATCH || '2', 10));
  console.log(`[ContentForge] Background daemon activo cada ${Math.round(intervalMs / 1000)}s (lote=${batchCount}).`);

  setTimeout(() => { runForgeCycle({ countPerCycle: batchCount }).catch(() => {}); }, 8000);
  daemonInterval = setInterval(() => {
    runForgeCycle({ countPerCycle: batchCount }).catch(() => {});
  }, intervalMs);
  if (typeof daemonInterval.unref === 'function') daemonInterval.unref();
}

// Ejecución directa CLI: node server/ai/contentForgeWorker.js --once [--push-to=http://100.100.148.80:3000] [--count=4]
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const match = args.find(a => a.startsWith(`--${name}=`));
    return match ? match.split('=')[1] : null;
  };
  const isDaemon = args.includes('--daemon');
  const countPerCycle = Number(flag('count')) || 4;
  const pushTo = flag('push-to');
  const gamesArg = flag('games') ? flag('games').split(',') : null;

  if (isDaemon) {
    const everyMs = Math.max(20000, Number(flag('interval')) || 90000);
    console.log(`[Forge CLI Daemon] Iniciando cada ${everyMs / 1000}s | count=${countPerCycle} | pushTo=${pushTo || 'local'}`);
    await runForgeCycle({ countPerCycle, pushTo, games: gamesArg }).then(r => console.log(JSON.stringify(r, null, 2)));
    setInterval(async () => {
      const r = await runForgeCycle({ countPerCycle, pushTo, games: gamesArg });
      console.log(`[Forge Cycle] approved=${r.approved ?? 0} rejected=${r.rejected ?? 0} skipped=${r.skipped}`);
    }, everyMs);
  } else {
    const res = await runForgeCycle({ countPerCycle, pushTo, games: gamesArg });
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.skipped && res.reason?.includes('no disponible') ? 1 : 0);
  }
}
