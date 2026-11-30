/**
 * Agente Generador de Contenido para Anfitrión de Fiestas
 * Usa Ollama (modelo local ej. qwen2.5:3b en GTX 1650) + semillas aleatorias
 * + API pública de Wikipedia en español para fundamentar Trivia y Falso Sabio sin alucinar.
 */

import { extractJsonObject } from './contentVerifier.js';
import { getPrimaryItemKey } from '../core/contentLoader.js';

const DEFAULT_OLLAMA_HOST = () => process.env.CONTENT_OLLAMA_HOST || process.env.OLLAMA_HOST || 'http://localhost:11434';
const DEFAULT_GEN_MODEL = () => process.env.CONTENT_GENERATOR_MODEL || process.env.OLLAMA_MODEL || 'qwen2.5:3b';
const GEN_TIMEOUT_MS = parseInt(process.env.CONTENT_AI_TIMEOUT_MS || '22000', 10);

const TOPIC_SEEDS = [
  'viajes en avión o aeropuertos', 'compras nocturnas en internet', 'mascotas traviesas', 'citas incómodas',
  'vecinos ruidosos', 'reuniones de oficina por videollamada', 'comida callejera picante', 'suegros y cenas navideñas',
  'supermercados y quincena', 'gimnasio el 2 de enero', 'grupos de WhatsApp familiares', 'bodas y fiestas',
  'películas de terror', 'música de los 90s y karaoke', 'inventos históricos raros', 'animales marinos extraños',
  'transporte público y tráfico', 'roomies desordenados', 'errores tecnológicos absurdos', 'moda ridícula',
  'parques de diversiones', 'hospitales y dentistas', 'redes sociales e influencers', 'vacaciones en la playa',
  'dormir y alarmas del celular', 'cocinar sin receta', 'exámenes escolares', 'superpoderes inútiles',
  'robots y futuro cotidiano', 'leyes curiosas del mundo', 'deportes extremos', 'museos y arte moderno'
];

export async function checkOllamaHealth(ollamaHost = DEFAULT_OLLAMA_HOST()) {
  try {
    const resp = await fetch(`${ollamaHost}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!resp.ok) return { online: false, models: [], host: ollamaHost };
    const data = await resp.json();
    const models = Array.isArray(data.models) ? data.models.map(m => m.name) : [];
    return { online: true, models, host: ollamaHost };
  } catch (_) {
    return { online: false, models: [], host: ollamaHost };
  }
}

/**
 * Obtiene un resumen verídico de Wikipedia en español para evitar alucinaciones en Trivia y Falso Sabio.
 */
export async function fetchRandomWikipediaSummary() {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const resp = await fetch('https://es.wikipedia.org/api/rest_v1/page/random/summary', {
        headers: { 'User-Agent': 'AnfitrionDeFiestas-ContentForge/1.0' },
        signal: AbortSignal.timeout(5000)
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      if (data?.type === 'standard' && typeof data.extract === 'string' && data.extract.length >= 180) {
        return {
          title: String(data.title || '').trim(),
          extract: String(data.extract || '').trim().slice(0, 1200)
        };
      }
    } catch (_) {
      // Retry next random page
    }
  }
  return null;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickAudience(gameId) {
  if (gameId === 'pacto-traicion') return 'amigos';
  return pickRandom(['familia', 'amigos', 'parejas', 'cerebritos']);
}

function buildPromptForGame(gameId, audience, existingItems, wikiSource) {
  const seed = pickRandom(TOPIC_SEEDS);
  const sampleAvoid = [...existingItems]
    .sort(() => Math.random() - 0.5)
    .slice(0, 5)
    .map(it => `- ${getPrimaryItemKey(gameId, it).slice(0, 70)}`)
    .join('\n');

  const avoidBlock = sampleAvoid ? `\nNO repitas ni recicles ninguno de estos temas existentes:\n${sampleAvoid}` : '';

  switch (gameId) {
    case 'trivia-caotica': {
      return `Eres guionista de Trivia Caótica (cultura general sorprendente en español).
Usa EXCLUSIVAMENTE este artículo verificado de Wikipedia para crear UNA pregunta de opción múltiple (sin inventar datos externos):
TÍTULO: ${wikiSource.title}
TEXTO REAL: """${wikiSource.extract}"""

Responde SOLO JSON exacto:
{
  "category": "Categoría corta (ej. Historia Curiosa, Naturaleza, Ciencia, Cultura)",
  "question": "Pregunta clara de 25 a 140 caracteres cuya respuesta salga del texto",
  "options": ["RESPUESTA CORRECTA exactísima en índice 0", "Distractor plausible 1", "Distractor plausible 2", "Distractor plausible 3"],
  "correctIndex": 0,
  "explanation": "Explicación breve en 1 oración basada en el texto.",
  "audiences": ["${audience}", "familia"]
}${avoidBlock}`;
    }

    case 'falso-sabio': {
      return `Eres guionista de Falso Sabio (datos reales increíbles donde falta el remate final).
Usa EXCLUSIVAMENTE este artículo real de Wikipedia para redactar 1 dato verídico asombroso que termine en "..." y 4 mentiras creíbles pero falsas:
TÍTULO: ${wikiSource.title}
TEXTO REAL: """${wikiSource.extract}"""

Responde SOLO JSON exacto:
{
  "fact": "Oración verdadera basada en el texto que termina exactamente con puntos suspensivos...",
  "truth": "Remate corto verídico (1 a 5 palabras)",
  "decoys": ["Mentira creíble 1", "Mentira creíble 2", "Mentira creíble 3", "Mentira creíble 4"]
}${avoidBlock}`;
    }

    case 'dilemas-extremos': {
      return `Crea UN dilema absurdo o socialmente difícil tipo "¿Qué preferirías?" en español latinoamericano.
Audiencia objetivo: "${audience}". Semilla creativa: "${seed}".
Responde SOLO JSON exacto:
{
  "question": "Pregunta breve de 20 a 110 caracteres",
  "optionA": "Opción A divertida o incómoda (15-80 chars + 1 emoji)",
  "optionB": "Opción B igualmente tentadora o difícil (15-80 chars + 1 emoji)"
}${avoidBlock}`;
    }

    case 'duelo-ocurrencias': {
      return `Crea UNA consigna cómica de Quiplash para que los jugadores inventen respuestas graciosas en español.
Audiencia: "${audience}". Semilla creativa: "${seed}".
Responde SOLO JSON exacto:
{
  "audience": "${audience}",
  "text": "Consigna ingeniosa de 25 a 130 caracteres (sin punto vacío)"
}${avoidBlock}`;
    }

    case 'impostor-silicio': {
      return `Crea UNA tarjeta secreta para El Impostor de Silicio en español.
Audiencia: "${audience}". Semilla temática: "${seed}".
La "hint" ayuda al impostor solo un poco y JAMÁS puede incluir la palabra secreta "word".
Responde SOLO JSON exacto:
{
  "category": "Categoría clara (ej. Comida, Lugares, Tecnología)",
  "word": "Palabra o concepto de 1 a 3 palabras",
  "hint": "Pista vaga de 3 a 7 palabras sin mencionar la palabra",
  "decoys": ["Palabra relacionada 1", "Palabra relacionada 2", "Palabra relacionada 3", "Palabra relacionada 4"]
}${avoidBlock}`;
    }

    case 'telepatia-fiesta': {
      return `Crea UNA escala subjetiva de 0% a 100% (estilo Wavelength) graciosa en español para debatir.
Audiencia: "${audience}". Semilla: "${seed}".
PROHIBIDO poner "(0%)" o "(100%)" dentro de leftLabel o rightLabel.
Responde SOLO JSON exacto:
{
  "topic": "Pregunta "¿Qué tan ...?" de 25 a 120 chars",
  "leftLabel": "Extremo mínimo corto (2-4 palabras)",
  "rightLabel": "Extremo máximo opuesto corto (2-4 palabras)",
  "audiences": ["${audience}", "amigos"]
}${avoidBlock}`;
    }

    case 'trazo-expres': {
      return `Crea UN concepto visual muy fácil y cómico de dibujar en 20 segundos en celular para Trazo Exprés.
Audiencia: "${audience}". Semilla: "${seed}".
Responde SOLO JSON exacto:
{
  "word": "Escena u objeto gracioso (2 a 5 palabras)",
  "category": "Categoría de 1 palabra",
  "audiences": ["${audience}", "familia"],
  "decoys": ["Dibujo similar falso 1", "Dibujo similar falso 2", "Dibujo similar falso 3"]
}${avoidBlock}`;
    }

    case 'subasta-caotica': {
      const makeTrap = Math.random() < 0.5;
      const val = makeTrap ? -Math.floor(220 + Math.random() * 260) : Math.floor(550 + Math.random() * 550);
      return `Crea UN lote misterioso de subasta cómica en español para Subasta Trampa.
El nombre público NO puede revelar si es bueno o malo. Todos tienen publicRange solapado negativo-a-positivo.
isTrap DEBE ser ${makeTrap} y value DEBE ser ${val}.
Si isTrap es true, spyClue advierte peligro secreto; si es false, spyClue confirma gran tesoro real.
Responde SOLO JSON exacto:
{
  "name": "Nombre intrigante neutral (2-5 palabras, sin mencionar Oro ni Trampa)",
  "emoji": "1 emoji acorde al objeto",
  "value": ${val},
  "isTrap": ${makeTrap},
  "audiences": ["${audience}", "amigos"],
  "spyClue": "Pista secreta del Espía coherente con isTrap=${makeTrap}",
  "publicRange": "-400 a +950 PTS"
}${avoidBlock}`;
    }

    case 'pacto-traicion': {
      const round = pickRandom([1, 2, 3, 4]);
      const pots = { 1: [800, 250], 2: [1200, 375], 3: [1600, 500], 4: [2400, 750] };
      const [basePot, trapPenalty] = pots[round];
      return `Crea UNA bóveda temática nueva de negociación psicológica para Pacto y Traición (Ronda ${round}, bote ${basePot}).
Semilla: "${seed}".
Responde SOLO JSON exacto:
{
  "round": ${round},
  "title": "Nombre temático llamativo (2-5 palabras)",
  "basePot": ${basePot},
  "trapPenalty": ${trapPenalty},
  "flavor": "Frase tensa corta de máximo 95 caracteres sobre Pacto, Escudo o Traición"
}${avoidBlock}`;
    }

    default:
      throw new Error(`Juego no soportado en Generador: ${gameId}`);
  }
}

/**
 * Genera 1 candidato usando Ollama (y Wikipedia si es Trivia o Falso Sabio).
 */
export async function generateCandidateForGame(gameId, existingItems = [], options = {}) {
  const ollamaHost = options.ollamaHost || DEFAULT_OLLAMA_HOST();
  const model = options.model || DEFAULT_GEN_MODEL();
  const audience = options.audience || pickAudience(gameId);

  let wikiSource = null;
  if (gameId === 'trivia-caotica' || gameId === 'falso-sabio') {
    wikiSource = await fetchRandomWikipediaSummary();
    if (!wikiSource) {
      return { success: false, reason: 'Wikipedia no devolvió artículo válido en este intento.' };
    }
  }

  const prompt = buildPromptForGame(gameId, audience, existingItems, wikiSource);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEN_TIMEOUT_MS);

  try {
    const resp = await fetch(`${ollamaHost}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        prompt: `<|im_start|>system\nEres un creador experto de juegos de fiesta en español latinoamericano. Responde únicamente JSON válido sin comentarios.<|im_end|>\n<|im_start|>user\n${prompt}<|im_end|>\n<|im_start|>assistant\n`,
        stream: false,
        format: 'json',
        options: { temperature: 0.85, num_predict: 320 }
      })
    });
    if (!resp.ok) {
      return { success: false, reason: `Ollama Generator HTTP ${resp.status}` };
    }
    const data = await resp.json();
    const candidate = extractJsonObject(data.response);
    return {
      success: true,
      candidate,
      audienceBucket: audience,
      sourceContext: wikiSource
    };
  } catch (err) {
    return { success: false, reason: `Fallo en Generador Ollama: ${err.message}` };
  } finally {
    clearTimeout(timer);
  }
}
