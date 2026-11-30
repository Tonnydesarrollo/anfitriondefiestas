/**
 * Agente Verificador Dual (Capa 1 Determinista + Capa 2 Crítico LLM)
 * Vigila coherencia lógica, formato JSON, balance jugable, no-clonación semántica
 * y soporte factual contra fuente Wikipedia en Trivia / Falso Sabio.
 */

import { normalizeSpanish, spanishSimilarity } from '../core/contracts.js';
import { getPrimaryItemKey } from '../core/contentLoader.js';

const DEFAULT_OLLAMA_HOST = () => process.env.CONTENT_OLLAMA_HOST || process.env.OLLAMA_HOST || 'http://localhost:11434';
const DEFAULT_CRITIC_MODEL = () => process.env.CONTENT_VERIFIER_MODEL || process.env.OLLAMA_MODEL || 'qwen2.5:3b';
const VERIFIER_TIMEOUT_MS = parseInt(process.env.CONTENT_AI_TIMEOUT_MS || '18000', 10);

const VALID_AUDIENCES = new Set(['familia', 'amigos', 'parejas', 'cerebritos']);
const BANNED_PLACEHOLDERS = /(\btodo\b|\bejemplo\b|\blorem\b|\bplaceholder\b|\bn\/a\b|<\|)/i;

function isCleanText(str, minLen, maxLen) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  if (s.length < minLen || s.length > maxLen) return false;
  if (BANNED_PLACEHOLDERS.test(s)) return false;
  if (/[{}]/.test(s)) return false;
  return /[A-ZÁÉÍÓÚÜÑ]/i.test(s);
}

function hasUniqueNormalizedList(arr, minLen, maxLen, exactCount) {
  if (!Array.isArray(arr) || arr.length !== exactCount) return false;
  const norms = new Set();
  for (const x of arr) {
    if (!isCleanText(x, minLen, maxLen)) return false;
    const n = normalizeSpanish(x);
    if (!n || norms.has(n)) return false;
    norms.add(n);
  }
  return norms.size === exactCount;
}

export function extractJsonObject(rawText) {
  const s = String(rawText || '').trim();
  try {
    return JSON.parse(s);
  } catch (_) {
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(s.slice(start, end + 1));
    }
    throw new Error('JSON inválido devuelto por el agente LLM');
  }
}

/**
 * Capa 1: Validación determinista instantánea de esquema, coherencia y anti-duplicados.
 */
export function verifyCandidateDeterministic(gameId, candidate, existingItems = [], audienceBucket = null) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { valid: false, reason: 'El candidato no es un objeto JSON válido.' };
  }

  const keyText = getPrimaryItemKey(gameId, candidate);
  if (!isCleanText(keyText, 2, 190)) {
    return { valid: false, reason: 'Texto principal vacío, demasiado corto o demasiado largo.' };
  }

  // Anti-clonación semántica contra todo el banco existente (base + generado)
  const candNorm = normalizeSpanish(keyText);
  for (const existing of existingItems) {
    const exText = getPrimaryItemKey(gameId, existing);
    const exNorm = normalizeSpanish(exText);
    if (!exNorm) continue;
    if (candNorm === exNorm || spanishSimilarity(keyText, exText) >= 0.72) {
      return { valid: false, reason: `Clon o muy similar a elemento existente: "${exText.slice(0, 50)}"` };
    }
  }

  // Reglas de coherencia específicas por juego
  switch (gameId) {
    case 'trivia-caotica': {
      if (!isCleanText(candidate.category, 3, 40)) return { valid: false, reason: 'Categoría inválida.' };
      if (!isCleanText(candidate.question, 18, 175)) return { valid: false, reason: 'Pregunta fuera de rango (18-175 chars).' };
      if (!hasUniqueNormalizedList(candidate.options, 2, 95, 4)) return { valid: false, reason: 'Requiere 4 opciones únicas y legibles.' };
      if (!Number.isInteger(candidate.correctIndex) || candidate.correctIndex < 0 || candidate.correctIndex > 3) {
        return { valid: false, reason: 'correctIndex debe ser entero 0..3.' };
      }
      if (!isCleanText(candidate.explanation, 12, 220)) return { valid: false, reason: 'Falta explicación breve (12-220 chars).' };
      const auds = Array.isArray(candidate.audiences) ? candidate.audiences.filter(a => VALID_AUDIENCES.has(a)) : [];
      if (auds.length === 0) return { valid: false, reason: 'Requiere al menos 1 audiencia válida.' };
      return { valid: true };
    }

    case 'falso-sabio': {
      if (!isCleanText(candidate.fact, 24, 175)) return { valid: false, reason: 'El dato incompleto debe medir 24-175 chars.' };
      if (!isCleanText(candidate.truth, 3, 55)) return { valid: false, reason: 'La verdad debe medir 3-55 chars.' };
      if (!hasUniqueNormalizedList(candidate.decoys, 3, 55, 4)) return { valid: false, reason: 'Requiere 4 mentiras señuelo distintas.' };
      const tNorm = normalizeSpanish(candidate.truth);
      for (const d of candidate.decoys) {
        if (spanishSimilarity(d, candidate.truth) >= 0.72 || normalizeSpanish(d).includes(tNorm)) {
          return { valid: false, reason: 'Un señuelo es demasiado parecido a la verdad.' };
        }
      }
      return { valid: true };
    }

    case 'dilemas-extremos': {
      const aud = audienceBucket || candidate.audience;
      if (!VALID_AUDIENCES.has(aud)) return { valid: false, reason: 'Audiencia inválida para Dilemas.' };
      if (!isCleanText(candidate.question, 14, 145)) return { valid: false, reason: 'Pregunta fuera de rango (14-145 chars).' };
      if (!isCleanText(candidate.optionA, 8, 105) || !isCleanText(candidate.optionB, 8, 105)) {
        return { valid: false, reason: 'optionA y optionB deben medir 8-105 chars.' };
      }
      if (spanishSimilarity(candidate.optionA, candidate.optionB) >= 0.68) {
        return { valid: false, reason: 'Opción A y B son demasiado parecidas.' };
      }
      return { valid: true };
    }

    case 'duelo-ocurrencias': {
      if (!VALID_AUDIENCES.has(candidate.audience)) return { valid: false, reason: 'Audiencia inválida para Duelo.' };
      if (!isCleanText(candidate.text, 16, 155)) return { valid: false, reason: 'Prompt de Duelo fuera de rango (16-155 chars).' };
      return { valid: true };
    }

    case 'impostor-silicio': {
      const aud = audienceBucket || candidate.audience;
      if (!VALID_AUDIENCES.has(aud)) return { valid: false, reason: 'Audiencia inválida para Impostor.' };
      if (!isCleanText(candidate.category, 3, 35)) return { valid: false, reason: 'Categoría inválida.' };
      if (!isCleanText(candidate.word, 2, 32)) return { valid: false, reason: 'Palabra secreta fuera de rango.' };
      if (!isCleanText(candidate.hint, 8, 80)) return { valid: false, reason: 'Pista fuera de rango.' };
      if (normalizeSpanish(candidate.hint).includes(normalizeSpanish(candidate.word))) {
        return { valid: false, reason: 'La pista delata la palabra secreta.' };
      }
      if (!hasUniqueNormalizedList(candidate.decoys, 2, 35, 4)) return { valid: false, reason: 'Requiere 4 decoys únicos.' };
      if (candidate.decoys.some(d => spanishSimilarity(d, candidate.word) >= 0.80)) {
        return { valid: false, reason: 'Un decoy repite la palabra secreta.' };
      }
      return { valid: true };
    }

    case 'telepatia-fiesta': {
      if (!isCleanText(candidate.topic, 14, 140)) return { valid: false, reason: 'Tema fuera de rango (14-140 chars).' };
      if (!isCleanText(candidate.leftLabel, 3, 40) || !isCleanText(candidate.rightLabel, 3, 40)) {
        return { valid: false, reason: 'Etiquetas izquierda/derecha inválidas.' };
      }
      if (/(0%|100%)/.test(candidate.leftLabel) || /(0%|100%)/.test(candidate.rightLabel)) {
        return { valid: false, reason: 'No incluir (0%) o (100%) dentro de leftLabel/rightLabel.' };
      }
      if (spanishSimilarity(candidate.leftLabel, candidate.rightLabel) >= 0.70) {
        return { valid: false, reason: 'Los dos extremos del espectro no contrastan.' };
      }
      const auds = Array.isArray(candidate.audiences) ? candidate.audiences.filter(a => VALID_AUDIENCES.has(a)) : [];
      if (auds.length === 0) return { valid: false, reason: 'Requiere al menos 1 audiencia válida.' };
      return { valid: true };
    }

    case 'trazo-expres': {
      if (!isCleanText(candidate.word, 4, 48)) return { valid: false, reason: 'Concepto dibujable fuera de rango (4-48 chars).' };
      if (!isCleanText(candidate.category, 3, 30)) return { valid: false, reason: 'Categoría inválida.' };
      if (!hasUniqueNormalizedList(candidate.decoys, 3, 42, 3)) return { valid: false, reason: 'Requiere 3 decoys dibujables distintos.' };
      if (candidate.decoys.some(d => spanishSimilarity(d, candidate.word) >= 0.75)) {
        return { valid: false, reason: 'Un decoy repite el concepto.' };
      }
      const auds = Array.isArray(candidate.audiences) ? candidate.audiences.filter(a => VALID_AUDIENCES.has(a)) : [];
      if (auds.length === 0) return { valid: false, reason: 'Requiere al menos 1 audiencia válida.' };
      return { valid: true };
    }

    case 'subasta-caotica': {
      if (!isCleanText(candidate.name, 6, 45)) return { valid: false, reason: 'Nombre de lote inválido.' };
      if (/\((oro|tesoro|trampa|bomba)\)/i.test(candidate.name)) {
        return { valid: false, reason: 'El nombre público del lote delata si es tesoro o trampa.' };
      }
      if (typeof candidate.isTrap !== 'boolean' || typeof candidate.value !== 'number') {
        return { valid: false, reason: 'isTrap y value numéricos obligatorios.' };
      }
      if (candidate.isTrap && (candidate.value >= -150 || candidate.value < -600)) {
        return { valid: false, reason: 'Una trampa debe valer entre -600 y -150.' };
      }
      if (!candidate.isTrap && (candidate.value < 450 || candidate.value > 1300)) {
        return { valid: false, reason: 'Un tesoro debe valer entre +450 y +1300.' };
      }
      if (!isCleanText(candidate.spyClue, 10, 95)) return { valid: false, reason: 'Pista del Espía inválida.' };
      const clueLower = candidate.spyClue.toLowerCase();
      if (candidate.isTrap && /(oro puro|tesoro|joya|gema segura|ganancia segura|sin trampa)/.test(clueLower)) {
        return { valid: false, reason: 'Incoherencia: spyClue dice tesoro aunque isTrap=true.' };
      }
      if (!candidate.isTrap && /(dinamita|explotar|multa|deuda|veneno|trampa|tóxico)/.test(clueLower)) {
        return { valid: false, reason: 'Incoherencia: spyClue dice trampa aunque isTrap=false.' };
      }
      if (typeof candidate.publicRange !== 'string' || !/^-\d+\s+a\s+\+\d+\s*PTS$/i.test(candidate.publicRange.trim())) {
        return { valid: false, reason: 'publicRange debe tener formato neutral "-XXX a +YYY PTS".' };
      }
      return { valid: true };
    }

    case 'pacto-traicion': {
      const potByRound = { 1: 800, 2: 1200, 3: 1600, 4: 2400 };
      if (!potByRound[candidate.round]) return { valid: false, reason: 'round debe ser 1..4.' };
      if (!isCleanText(candidate.title, 6, 42)) return { valid: false, reason: 'Título de bóveda inválido.' };
      if (!isCleanText(candidate.flavor, 12, 110)) return { valid: false, reason: 'Texto flavor inválido.' };
      return { valid: true };
    }

    default:
      return { valid: false, reason: `Juego no soportado en Verificador: ${gameId}` };
  }
}

/**
 * Capa 2: Agente Crítico LLM en Ollama que verifica sentido común, humor, tono y respaldo factual.
 */
export async function verifyCandidateWithCritic(gameId, candidate, options = {}) {
  const ollamaHost = options.ollamaHost || DEFAULT_OLLAMA_HOST();
  const model = options.model || DEFAULT_CRITIC_MODEL();
  const sourceExtract = options.sourceContext?.extract || null;

  const systemPrompt = [
    'Eres un Agente Verificador estricto para un juego de fiesta en español estilo Jackbox.',
    'Tu ÚNICA tarea es auditar la coherencia, calidad humorística, ortografía en español natural y ausencia de alucinaciones en un elemento candidato.',
    'Responde EXCLUSIVAMENTE en JSON con exactamente este esquema:',
    '{"approved": true/false, "score": 1-10, "coherenceOk": true/false, "factualOk": true/false, "reason": "explicación breve"}'
  ].join('\n');

  const sourceBlock = sourceExtract
    ? `\nFUENTE ENCICLOPÉDICA REAL OBLIGATORIA (verifica si la afirmación/respuesta está respaldada por este texto, de lo contrario pon factualOk=false y approved=false):\n"""${sourceExtract.slice(0, 900)}"""`
    : '';

  const userPrompt = `JUEGO: ${gameId}
CANDIDATO JSON:
${JSON.stringify(candidate, null, 2)}
${sourceBlock}

CRITERIOS PARA APROBAR (approved=true y score >= 8):
1. Español impecable, gracioso o intrigante para una fiesta (sin traducciones raras ni relleno aburrido).
2. Reglas coherentes: en Dilemas ambas opciones están reñidas; en Telepatía los polos son opuestos claros; en Subasta spyClue coincide con isTrap; en Impostor la pista ayuda sin regalar la palabra; en Trazo es visualmente dibujable en 20s.
3. Si hay FUENTE ENCICLOPÉDICA, el dato o respuesta correcta DEBE ser verdadero según esa fuente (si hay contradicción o invento, rechaza con factualOk=false).
4. Apto para las audiencias indicadas (sin insultos graves si incluye "familia").`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFIER_TIMEOUT_MS);
  try {
    const resp = await fetch(`${ollamaHost}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        prompt: `<|im_start|>system\n${systemPrompt}<|im_end|>\n<|im_start|>user\n${userPrompt}<|im_end|>\n<|im_start|>assistant\n`,
        stream: false,
        format: 'json',
        options: { temperature: 0.2, num_predict: 180 }
      })
    });
    if (!resp.ok) {
      throw new Error(`Ollama Critic HTTP ${resp.status}`);
    }
    const payload = await resp.json();
    const verdict = extractJsonObject(payload.response);
    const score = Number(verdict.score) || 0;
    const coherenceOk = verdict.coherenceOk !== false;
    const factualOk = sourceExtract ? (verdict.factualOk !== false) : true;
    const approved = Boolean(verdict.approved) && score >= 8 && coherenceOk && factualOk;
    return {
      approved,
      score,
      coherenceOk,
      factualOk,
      reason: String(verdict.reason || (approved ? 'Aprobado por el crítico' : 'Rechazado por baja calidad/coherencia')).slice(0, 140)
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verificación completa en dos capas: primero determinista, luego crítico LLM.
 */
export async function verifyCandidateFull(gameId, candidate, existingItems = [], options = {}) {
  const det = verifyCandidateDeterministic(gameId, candidate, existingItems, options.audienceBucket);
  if (!det.valid) {
    return { approved: false, stage: 'layer1_deterministic', score: 0, reason: det.reason };
  }

  if (options.skipCritic) {
    return { approved: true, stage: 'layer1_only', score: 8, reason: 'Validado determinísticamente' };
  }

  try {
    const critic = await verifyCandidateWithCritic(gameId, candidate, options);
    return {
      approved: critic.approved,
      stage: 'layer2_llm_critic',
      score: critic.score,
      reason: critic.reason
    };
  } catch (err) {
    return {
      approved: false,
      stage: 'layer2_unavailable',
      score: 0,
      reason: `Error en agente verificador LLM: ${err.message}`
    };
  }
}
