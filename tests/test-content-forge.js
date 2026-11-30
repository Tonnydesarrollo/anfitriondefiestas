/**
 * End-to-End Verification for Content Forge Dual-Agent Pipeline
 * Tests Layer 1 Deterministic Verifier, Layer 2 LLM Critic rejection & approval,
 * hot-reload overlay merge in contentLoader.js, and /api/forge/status + /api/forge/ingest.
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import assert from 'assert';
import {
  verifyCandidateDeterministic,
  verifyCandidateFull
} from '../server/ai/contentVerifier.js';
import {
  loadContent,
  appendGeneratedItem,
  invalidateContentCache,
  getFlatBankItems
} from '../server/core/contentLoader.js';
import { runForgeCycle, getForgeStatus, ingestVerifiedBatch } from '../server/ai/contentForgeWorker.js';

const GENERATED_DIR = path.resolve(process.cwd(), 'server', 'content', 'generated');

function backupGeneratedState() {
  const backup = new Map();
  if (fs.existsSync(GENERATED_DIR)) {
    for (const f of fs.readdirSync(GENERATED_DIR)) {
      if (f.endsWith('.json')) {
        backup.set(f, fs.readFileSync(path.join(GENERATED_DIR, f), 'utf8'));
      }
    }
  }
  return backup;
}

function restoreGeneratedState(backup) {
  if (fs.existsSync(GENERATED_DIR)) {
    for (const f of fs.readdirSync(GENERATED_DIR)) {
      if (f.endsWith('.json')) fs.unlinkSync(path.join(GENERATED_DIR, f));
    }
    for (const [f, txt] of backup.entries()) {
      fs.writeFileSync(path.join(GENERATED_DIR, f), txt, 'utf8');
    }
  }
  invalidateContentCache();
}

async function runTests() {
  const backup = backupGeneratedState();
  let mockServer = null;

  try {
    console.log('🧪 1. Probando Capa 1 Verificador Determinista...');

    const existingDilemas = getFlatBankItems('dilemas-extremos');
    const badClone = verifyCandidateDeterministic('dilemas-extremos', existingDilemas[0], existingDilemas, 'familia');
    assert.strictEqual(badClone.valid, false, 'Debe rechazar clon exacto en Dilemas');

    const badSubasta = verifyCandidateDeterministic('subasta-caotica', {
      name: 'Maleta Explosiva #99',
      emoji: '💣',
      value: -300,
      isTrap: true,
      audiences: ['amigos'],
      spyClue: 'Es un tesoro auténtico sin trampa.',
      publicRange: '-400 a +900 PTS'
    }, getFlatBankItems('subasta-caotica'));
    assert.strictEqual(badSubasta.valid, false, 'Debe rechazar spyClue contradictoria cuando isTrap=true');

    const badImpostor = verifyCandidateDeterministic('impostor-silicio', {
      category: 'Comida',
      word: 'Taco',
      hint: 'Un taco dorado muy rico',
      decoys: ['Pizza', 'Sushi', 'Burger', 'Tamal']
    }, getFlatBankItems('impostor-silicio'), 'familia');
    assert.strictEqual(badImpostor.valid, false, 'Debe rechazar pista que delata la palabra secreta');

    const badTelepatia = verifyCandidateDeterministic('telepatia-fiesta', {
      topic: '¿Qué tan buena es la siesta de tarde?',
      leftLabel: 'Mala (0%)',
      rightLabel: 'Excelente (100%)',
      audiences: ['familia']
    }, getFlatBankItems('telepatia-fiesta'));
    assert.strictEqual(badTelepatia.valid, false, 'Debe rechazar etiquetas con (0%)/(100%) duplicados');

    const goodDilema = verifyCandidateDeterministic('dilemas-extremos', {
      id: 'test_dilema_unique_999',
      question: '¿Qué superpoder absurdo elegirías solo los martes lluviosos?',
      optionA: 'Hablar fluido con todas las palomas del parque 🕊️',
      optionB: 'Hacer que cualquier semáforo pase a verde al aplaudir 🚦'
    }, existingDilemas, 'familia');
    assert.strictEqual(goodDilema.valid, true, `Dilema válido debió pasar: ${goodDilema.reason}`);
    console.log('✅ Capa 1 Verificador Determinista OK.');

    console.log('🧪 2. Probando Agente Generador + Agente Verificador Crítico LLM (Mock Ollama) + Hot Reload...');
    let criticToggle = 0;
    mockServer = http.createServer((req, res) => {
      if (req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] }));
        return;
      }
      if (req.url === '/api/generate') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          const parsed = JSON.parse(body || '{}');
          const promptTxt = parsed.prompt || '';
          res.writeHead(200, { 'Content-Type': 'application/json' });

          if (promptTxt.includes('Agente Verificador')) {
            criticToggle++;
            // Primer candidato rechazado por crítico LLM (score 4), segundo aprobado (score 9)!
            if (criticToggle === 1) {
              res.end(JSON.stringify({
                response: JSON.stringify({
                  approved: false,
                  score: 4,
                  coherenceOk: false,
                  factualOk: true,
                  reason: 'Demasiado aburrido y repetitivo para fiesta.'
                })
              }));
            } else {
              res.end(JSON.stringify({
                response: JSON.stringify({
                  approved: true,
                  score: 9,
                  coherenceOk: true,
                  factualOk: true,
                  reason: 'Excelente dilema cómico, balanceado y natural.'
                })
              }));
            }
          } else {
            // Generador devuelve dilema válido cada vez
            const uid = Math.random().toString(36).slice(2, 7);
            res.end(JSON.stringify({
              response: JSON.stringify({
                question: `¿Qué preferirías sufrir en una videollamada de trabajo #${uid}?`,
                optionA: `Que entre tu gato caminando sobre el teclado vivo ${uid} 🐱`,
                optionB: `Darte cuenta tras 10 minutos que estabas con filtro de papa 🥔`
              })
            }));
          }
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise(r => mockServer.listen(0, '127.0.0.1', r));
    const port = mockServer.address().port;
    const mockHost = `http://127.0.0.1:${port}`;

    const beforeCount = loadContent('dilemas-extremos').familia.length
      + loadContent('dilemas-extremos').amigos.length
      + loadContent('dilemas-extremos').parejas.length
      + loadContent('dilemas-extremos').cerebritos.length;

    const cycle = await runForgeCycle({
      games: ['dilemas-extremos'],
      countPerCycle: 2,
      ollamaHost: mockHost
    });

    assert.strictEqual(cycle.skipped, false);
    assert.strictEqual(cycle.processed, 2);
    assert.strictEqual(cycle.rejected, 1, 'El 1er candidato debe quedar rechazado por el Agente Crítico (score 4)');
    assert.strictEqual(cycle.approved, 1, 'El 2do candidato debe quedar aprobado y persistido (score 9)');

    const afterLoad = loadContent('dilemas-extremos');
    const afterCount = afterLoad.familia.length + afterLoad.amigos.length + afterLoad.parejas.length + afterLoad.cerebritos.length;
    assert.strictEqual(afterCount, beforeCount + 1, 'contentLoader debe recargar en caliente el nuevo ítem aprobado');

    console.log('🧪 3. Probando firewall de ingestión remota (ingestVerifiedBatch)...');
    const ingestRes = ingestVerifiedBatch([
      {
        gameId: 'duelo-ocurrencias',
        item: { audience: 'amigos', text: 'La peor excusa que usaría un astronauta para no lavar el plato en la estación.' },
        criticScore: 9
      },
      {
        gameId: 'subasta-caotica',
        item: { name: 'Caja (Oro)', emoji: '📦', value: -200, isTrap: true, spyClue: 'Oro puro', publicRange: '-200 a +500 PTS', audiences: ['amigos'] }
      }
    ]);
    assert.strictEqual(ingestRes.addedCount, 1);
    assert.strictEqual(ingestRes.rejectedCount, 1);

    const status = getForgeStatus();
    assert.ok(status.inventory['duelo-ocurrencias'].generated >= 1);
    assert.ok(status.inventory['dilemas-extremos'].generated >= 1);
    console.log('✅ Agentes Generador + Verificador + Hot-Reload + Firewall Remote Sync 100% VERIFICADOS!');
  } finally {
    if (mockServer) mockServer.close();
    restoreGeneratedState(backup);
  }
}

runTests().catch(err => {
  console.error('❌ FALLO EN TEST CONTENT FORGE:', err);
  process.exit(1);
});
