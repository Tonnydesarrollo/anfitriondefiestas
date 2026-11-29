/**
 * OpenGame Proactive Debug Protocol Validator
 * Performs static cross-file consistency & architecture checks across server/ and public/.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function walk(dir, exts = null) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      results.push(...walk(full, exts));
    } else if (!exts || exts.some(ext => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

const report = {
  timestamp: new Date().toISOString(),
  checks: [],
  summary: { pass: 0, warn: 0, fail: 0 }
};

function addCheck(id, title, status, details) {
  report.checks.push({ id, title, status, details });
  if (status === 'PASS') report.summary.pass++;
  else if (status === 'WARN') report.summary.warn++;
  else report.summary.fail++;
}

// 1. Asset Key Consistency
{
  const sourceFiles = [...walk(path.join(ROOT, 'public'), ['.js', '.html', '.css']), ...walk(path.join(ROOT, 'server'), ['.js'])];
  const missingAssets = [];
  const assetRegex = /['"`](\/assets\/[^'"`?]+\.(?:png|jpg|jpeg|webp|svg|mp3|wav))['"`]/gi;
  for (const f of sourceFiles) {
    const txt = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = assetRegex.exec(txt)) !== null) {
      const diskPath = path.join(ROOT, 'public', m[1].replace(/^\//, ''));
      if (!fs.existsSync(diskPath)) {
        missingAssets.push({ file: rel(f), asset: m[1] });
      }
    }
  }
  addCheck(
    'PARTY_ASSET_KEY_CONSISTENCY',
    'Consistencia de claves de assets (código vs public/assets/)',
    missingAssets.length === 0 ? 'PASS' : 'FAIL',
    missingAssets.length === 0 ? 'Todos los assets referenciados existen en disco.' : missingAssets
  );
}

// 2. Socket Contract Sync (Client <-> Server)
{
  const serverIndex = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
  const serverOn = new Set([...serverIndex.matchAll(/socket\.on\(['"]([^'"]+)['"]/g)].map(m => m[1]));
  const serverEmit = new Set([...serverIndex.matchAll(/\.emit\(['"]([^'"]+)['"]/g)].map(m => m[1]));

  const clientFiles = walk(path.join(ROOT, 'public'), ['.js']);
  const clientEmitMissingOnServer = [];
  const clientListenMissingFromServer = [];

  for (const f of clientFiles) {
    const txt = fs.readFileSync(f, 'utf8');
    for (const m of txt.matchAll(/socket\.emit\(['"]([^'"]+)['"]/g)) {
      if (!serverOn.has(m[1])) {
        clientEmitMissingOnServer.push({ file: rel(f), event: m[1] });
      }
    }
    for (const m of txt.matchAll(/socket\.on\(['"]([^'"]+)['"]/g)) {
      const ev = m[1];
      if (['connect', 'disconnect', 'connect_error'].includes(ev)) continue;
      if (!serverEmit.has(ev)) {
        clientListenMissingFromServer.push({ file: rel(f), event: ev });
      }
    }
  }

  const ok = clientEmitMissingOnServer.length === 0 && clientListenMissingFromServer.length === 0;
  addCheck(
    'PARTY_SOCKET_CONTRACT_SYNC',
    'Sincronización bidireccional de eventos Socket.IO',
    ok ? 'PASS' : 'FAIL',
    ok ? 'Todos los eventos emitidos/escuchados coinciden exactamente.' : { clientEmitMissingOnServer, clientListenMissingFromServer }
  );
}

// 3. Phase FSM Parity across Backend <-> TV <-> Controller
{
  const GAME_MAP = [
    { id: 'duelo-ocurrencias', backend: 'dueloOcurrencias.js', front: 'duelo-ocurrencias.js' },
    { id: 'impostor-silicio', backend: 'impostorSilicio.js', front: 'impostor-silicio.js' },
    { id: 'dilemas-extremos', backend: 'dilemasExtremos.js', front: 'dilemas-extremos.js' },
    { id: 'bomba-palabras', backend: 'bombaPalabras.js', front: 'bomba-palabras.js' },
    { id: 'falso-sabio', backend: 'falsoSabio.js', front: 'falso-sabio.js' },
    { id: 'trivia-caotica', backend: 'triviaCaotica.js', front: 'trivia-caotica.js' },
    { id: 'telepatia-fiesta', backend: 'telepatiaFiesta.js', front: 'telepatia-fiesta.js' },
    { id: 'trazo-expres', backend: 'trazoExpres.js', front: 'trazo-expres.js' },
    { id: 'pacto-traicion', backend: 'pactoTraicion.js', front: 'pacto-traicion.js' },
    { id: 'subasta-caotica', backend: 'subastaCaotica.js', front: 'subasta-caotica.js' }
  ];

  const sharedTv = fs.readFileSync(path.join(ROOT, 'public', 'tv', 'tvApp.js'), 'utf8');
  const sharedCtrl = fs.readFileSync(path.join(ROOT, 'public', 'controller', 'controllerApp.js'), 'utf8');
  const mismatches = [];

  for (const g of GAME_MAP) {
    const bTxt = fs.readFileSync(path.join(ROOT, 'server', 'games', g.backend), 'utf8');
    const tvTxt = fs.readFileSync(path.join(ROOT, 'public', 'tv', 'games', g.front), 'utf8');
    const ctrlTxt = fs.readFileSync(path.join(ROOT, 'public', 'controller', 'games', g.front), 'utf8');

    const phases = new Set([...bTxt.matchAll(/this\.phase\s*=\s*['"]([A-Z0-9_]+)['"]/g)].map(m => m[1]));
    for (const ph of phases) {
      const handledInTv = (ph === 'HOW_TO_PLAY' && sharedTv.includes('HOW_TO_PLAY')) || tvTxt.includes(`'${ph}'`) || tvTxt.includes(`"${ph}"`);
      if (!handledInTv) {
        mismatches.push({ game: g.id, layer: 'TV', missingPhase: ph, file: `public/tv/games/${g.front}` });
      }
      // Note: controllerApp handles HOW_TO_PLAY & PODIUM globally; game module handles active phases (or waits intentionally)
      const isGlobalCtrl = (ph === 'HOW_TO_PLAY' && sharedCtrl.includes('HOW_TO_PLAY')) || (ph === 'PODIUM' && sharedCtrl.includes('PODIUM'));
      if (!isGlobalCtrl && !ctrlTxt.includes(`'${ph}'`) && !ctrlTxt.includes(`"${ph}"`)) {
        mismatches.push({ game: g.id, layer: 'Controller (explicit or fallback)', missingPhase: ph, file: `public/controller/games/${g.front}` });
      }
    }
  }

  addCheck(
    'PARTY_PHASE_FSM_PARITY',
    'Paridad de máquina de estados (fases backend vs vistas TV y Móvil)',
    mismatches.length === 0 ? 'PASS' : 'FAIL',
    mismatches.length === 0 ? 'Todas las fases backend están manejadas.' : mismatches
  );
}

// 4. Config-First & BasePartyGame Architecture Check (DRY / Timers / Lifecycle / Contracts)
{
  const gameFiles = walk(path.join(ROOT, 'server', 'games'), ['.js']);
  const notExtendingBase = [];
  const rawSetTimeouts = [];
  const rawIntervals = [];
  const missingCanonicalTutorial = [];

  for (const f of gameFiles) {
    const txt = fs.readFileSync(f, 'utf8');
    const name = rel(f);
    if (!txt.includes('extends BasePartyGame')) notExtendingBase.push(name);
    const timeouts = [...txt.matchAll(/\bsetTimeout\(/g)].length;
    const intervals = [...txt.matchAll(/\bsetInterval\(/g)].length;
    if (timeouts > 0) rawSetTimeouts.push({ file: name, count: timeouts });
    if (intervals > 0) rawIntervals.push({ file: name, count: intervals });
    if (!txt.includes('tutorial:')) missingCanonicalTutorial.push(name);
  }

  const dryOk = notExtendingBase.length === 0 && rawSetTimeouts.length === 0 && rawIntervals.length === 0 && missingCanonicalTutorial.length === 0;
  addCheck(
    'PARTY_ENGINE_BOILERPLATE_DRY',
    'Arquitectura OpenGame: BasePartyGame, lifecycle sin fugas y contrato único',
    dryOk ? 'PASS' : 'WARN',
    dryOk
      ? 'Los 10 motores extienden BasePartyGame sin timers huérfanos y emiten tutorial uniforme.'
      : { notExtendingBase, rawSetTimeouts, rawIntervals, missingCanonicalTutorial }
  );
}

// 5. Rules & package.json health
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const rulesTxt = fs.readFileSync(path.join(ROOT, 'server', 'rules', 'gameRulesConfig.js'), 'utf8');
  const castTxt = fs.readFileSync(path.join(ROOT, 'public', 'shared', 'cast.js'), 'utf8');
  const gameIds = [...castTxt.matchAll(/id:\s*['"]([a-z-]+)['"],\s*\r?\n\s*title:/g)].map(m => m[1]);
  const missingCtas = gameIds.filter(id => !rulesTxt.includes(`'${id}':`, rulesTxt.indexOf('export const MOBILE_CTAS')));

  const issues = [];
  if (pkg.scripts?.['test:sim'] && !fs.existsSync(path.join(ROOT, 'tests', 'simulate-game.js'))) {
    issues.push('package.json script "test:sim" apunta a archivo inexistente (tests/simulate-game.js).');
  }
  if (missingCtas.length > 0) {
    issues.push(`MOBILE_CTAS incompleto en server/rules/gameRulesConfig.js para: ${missingCtas.join(', ')}`);
  }

  addCheck(
    'PARTY_TUTORIAL_CTA_PARITY',
    'Integridad de package.json y cobertura de MOBILE_CTAS por juego',
    issues.length === 0 ? 'PASS' : 'WARN',
    issues.length === 0 ? 'Configuración consistente.' : issues
  );
}

fs.writeFileSync(path.join(__dirname, 'last-validator-report.json'), JSON.stringify(report, null, 2));

console.log('\n=== OPENGAME PROACTIVE PROTOCOL VALIDATOR ===');
for (const c of report.checks) {
  const icon = c.status === 'PASS' ? '✅' : (c.status === 'WARN' ? '⚠️' : '❌');
  console.log(`\n${icon} [${c.status}] ${c.id}: ${c.title}`);
  console.log(typeof c.details === 'string' ? `   ${c.details}` : JSON.stringify(c.details, null, 2));
}
console.log(`\nResumen: PASS=${report.summary.pass}, WARN=${report.summary.warn}, FAIL=${report.summary.fail}`);
