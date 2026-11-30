/**
 * Single source of truth for the 7 Jackbox-inspired Party Games,
 * Sculpted Cast Roster, Audiences, and Host Personalities.
 */

export const PLAY_MODES = [
  { id: 'FFA', label: 'Todos vs Todos', short: 'FFA', icon: '👑' },
  { id: 'TEAMS', label: 'Equipos Rojo vs Azul', short: 'EQUIPOS', icon: '⚔️' },
  { id: '1V1', label: 'Duelo 1 vs 1', short: '1V1', icon: '⚡' }
];

export const GAME_CATALOG = [
  {
    id: 'duelo-ocurrencias',
    title: 'Duelo de Ocurrencias',
    shortTag: 'CHISTES 3+',
    tagline: 'Respuestas absurdas cara a cara. Todo el salón vota por la mejor.',
    poster: '/assets/posters/duelo-ocurrencias.jpg',
    minPlayers: 3,
    modes: ['FFA', 'TEAMS'],
    recommended: '3-10 jug.',
    accent: '#FF6B1A',
    accentAlt: '#00B4D8',
    stageClass: 'theme-duelo'
  },
  {
    id: 'impostor-silicio',
    title: 'El Impostor de Silicio',
    shortTag: 'DEDUCCIÓN 3+',
    tagline: 'Todos conocen la palabra secreta menos uno. Pistas crípticas y juicio.',
    poster: '/assets/posters/impostor-silicio.jpg',
    minPlayers: 3,
    modes: ['FFA'],
    recommended: '3-10 jug.',
    accent: '#C1121F',
    accentAlt: '#F4A261',
    stageClass: 'theme-impostor'
  },
  {
    id: 'dilemas-extremos',
    title: 'Dilemas Extremos',
    shortTag: 'CONSENSOS 3+',
    tagline: 'Decisiones imposibles, apuestas secretas y el implacable Votómetro.',
    poster: '/assets/posters/dilemas-extremos.jpg',
    minPlayers: 3,
    modes: ['FFA', 'TEAMS'],
    recommended: '3-10 jug.',
    accent: '#FF5400',
    accentAlt: '#0096C7',
    stageClass: 'theme-dilemas'
  },
  {
    id: 'falso-sabio',
    title: 'Falso Sabio',
    shortTag: 'ENGAÑOS 3+',
    tagline: 'Inventa mentiras tan creíbles como una enciclopedia y cobra por cada víctima.',
    poster: '/assets/posters/falso-sabio.jpg',
    minPlayers: 3,
    modes: ['FFA', 'TEAMS'],
    recommended: '3-10 jug.',
    accent: '#D62828',
    accentAlt: '#F5EFE0',
    stageClass: 'theme-falso'
  },
  {
    id: 'bomba-palabras',
    title: 'Bomba de Palabras',
    shortTag: '1V1 / EQUIPOS',
    tagline: 'Completa una palabra con la sílaba activa antes de que estalle en tus manos.',
    poster: '/assets/posters/bomba-palabras.jpg',
    minPlayers: 2,
    modes: ['1V1', 'TEAMS', 'FFA'],
    recommended: '2-10 jug.',
    accent: '#FFBE0B',
    accentAlt: '#FB5607',
    stageClass: 'theme-bomba'
  },
  {
    id: 'trivia-caotica',
    title: 'Trivia Caótica',
    shortTag: '1V1 / EQUIPOS',
    tagline: 'Trivia macabra de cultura pop con asaltos 1v1, rachas y Muerte Súbita X2.',
    poster: '/assets/posters/trivia-caotica.jpg',
    minPlayers: 2,
    modes: ['1V1', 'TEAMS', 'FFA'],
    recommended: '2-10 jug.',
    accent: '#9B1D20',
    accentAlt: '#00E5FF',
    stageClass: 'theme-trivia'
  },
  {
    id: 'telepatia-fiesta',
    title: 'Telepatía de Fiesta',
    shortTag: '1V1 / EQUIPOS',
    tagline: 'El Emisor lanza la señal secreta y los demás sintonizan su dial mental.',
    poster: '/assets/posters/telepatia-fiesta.jpg',
    minPlayers: 2,
    modes: ['1V1', 'TEAMS', 'FFA'],
    recommended: '2-10 jug.',
    accent: '#06D6A0',
    accentAlt: '#FF2E93',
    stageClass: 'theme-telepatia'
  },
  {
    id: 'trazo-expres',
    title: 'Trazo Exprés',
    shortTag: '1V1 / EQUIPOS',
    tagline: 'Dibuja en vivo desde tu celular mientras tu equipo o rivales intentan adivinar.',
    poster: '/assets/posters/trazo-expres.jpg',
    minPlayers: 2,
    modes: ['1V1', 'TEAMS', 'FFA'],
    recommended: '2-10 jug.',
    accent: '#00D4FF',
    accentAlt: '#FFD60A',
    stageClass: 'theme-trazo'
  },
  {
    id: 'pacto-traicion',
    title: 'Pacto y Traición',
    shortTag: '1V1 / EQUIPOS',
    tagline: '¿Divides el botín o apuñalas por la espalda? Pura teoría de juegos en vivo.',
    poster: '/assets/posters/pacto-traicion.jpg',
    minPlayers: 2,
    modes: ['1V1', 'TEAMS', 'FFA'],
    recommended: '2-10 jug.',
    accent: '#10B981',
    accentAlt: '#EF4444',
    stageClass: 'theme-pacto'
  },
  {
    id: 'subasta-caotica',
    title: 'Subasta Trampa',
    shortTag: '1V1 / EQUIPOS',
    tagline: 'Puja en secreto por cofres misteriosos, pistas espía y bombas disfrazadas.',
    poster: '/assets/posters/subasta-caotica.jpg',
    minPlayers: 2,
    modes: ['1V1', 'TEAMS', 'FFA'],
    recommended: '2-10 jug.',
    accent: '#7C3AED',
    accentAlt: '#F59E0B',
    stageClass: 'theme-subasta'
  }
];

export const CAST_ROSTER = [
  { id: 'crimson', image: '/assets/cast/crimson.png', color: '#E63946', accentDark: '#9E1C26', label: 'Brutus Arcilla' },
  { id: 'tangerine', image: '/assets/cast/tangerine.png', color: '#FF7B1C', accentDark: '#B34400', label: 'Chispita Naranja' },
  { id: 'lemon', image: '/assets/cast/lemon.png', color: '#FFD60A', accentDark: '#9E7E00', label: 'Ojo Limón' },
  { id: 'mint', image: '/assets/cast/mint.png', color: '#06D6A0', accentDark: '#047A5B', label: 'Rex Menta' },
  { id: 'cyan', image: '/assets/cast/cyan.png', color: '#00D4FF', accentDark: '#007799', label: 'Cubo Pop' },
  { id: 'cobalt', image: '/assets/cast/cobalt.png', color: '#3B82F6', accentDark: '#1D4ED8', label: 'Dino Azul' },
  { id: 'violet', image: '/assets/cast/violet.png', color: '#9B5DE5', accentDark: '#5B21B6', label: 'Mora Imp' },
  { id: 'magenta', image: '/assets/cast/magenta.png', color: '#FF2E93', accentDark: '#9D174D', label: 'Lila Spark' }
];

export const AUDIENCE_MODES = [
  { id: 'familia', label: 'Familia (Todos)', short: 'FAMILIA' },
  { id: 'amigos', label: 'Amigos (Fiesta)', short: 'AMIGOS' },
  { id: 'parejas', label: 'Parejas (Salseo)', short: 'PAREJAS' },
  { id: 'cerebritos', label: 'Cerebritos (Ingenio)', short: 'INGENIO' }
];

export const PERSONALITIES = [
  { id: 'FAMILIAR_SARCASTICO', label: 'Modo Familiar Sarcástico' },
  { id: 'FIESTA_PICANTE', label: 'Modo Fiesta Picante' },
  { id: 'JUEZ_TIRANO', label: 'Modo Juez Tirano' },
  { id: 'ZEN_PASIVO_AGRESIVO', label: 'Modo Zen Pasivo-Agresivo' }
];

export const HOST_VOICE_PERSONAS = [
  {
    id: 'host-cookie-jackbox',
    pattern: /cookie|jackbox|showman\s*tv|pepe|locutor/i,
    displayTitle: '🎩 Cookie Jackbox',
    hostImage: '/assets/host/cookie-host.png',
    accentColor: '#14B8A6',
    catchphrase: '¡Bienvenidos al show! Espero que hayan traído su ingenio, porque la piedad se quedó en el camerino.'
  },
  {
    id: 'host-lucha-libre',
    pattern: /lucha|rudisimo|rud[ií]simo|arena/i,
    displayTitle: '🤼 El Rudísimo',
    hostImage: '/assets/host/lucha-host.png',
    accentColor: '#E63946',
    catchphrase: '¡Arrrancan las hostilidades en el cuadrilátero de la fiesta! ¡A darle con todo desde la primera caída!'
  },
  {
    id: 'host-don-showman',
    pattern: /don[-_\s]?showman|sabado|sábado|estelar/i,
    displayTitle: '🎺 Don Showman',
    hostImage: '/assets/host/showman-host.png',
    accentColor: '#3B82F6',
    catchphrase: '¡Qué dice el público! ¡Se encienden las luces del gran estelar y que pase el primer valiente de la noche!'
  },
  {
    id: 'host-ia-sarcastica',
    pattern: /ia[-_\s]?sarcast|silicio|glados|robot|cyber/i,
    displayTitle: '🤖 S.I.L.I.C.I.O. 9000',
    hostImage: '/assets/host/ia-host.png',
    accentColor: '#00D4FF',
    catchphrase: 'Protocolo de entretenimiento humano iniciado. Sus probabilidades de sobrevivir sin hacer el ridículo son del tres por ciento.'
  },
  {
    id: 'host-diva-chisme',
    pattern: /diva|chisme|salome|conductora/i,
    displayTitle: '💃 La Diva del Chisme',
    hostImage: '/assets/host/diva-host.png',
    accentColor: '#FF2E93',
    catchphrase: '¡Ay, mis amores! Prepárense porque hoy vamos a sacar todos los trapitos al sol en esta sala.'
  },
  {
    id: 'host-inspector-noir',
    pattern: /noir|inspector|detective|misterio/i,
    displayTitle: '🕵️ Inspector Noir',
    hostImage: '/assets/host/noir-host.png',
    accentColor: '#94A3B8',
    catchphrase: 'Cierren las puertas. Hay un impostor entre nosotros y nadie saldrá de esta sala hasta encontrar la verdad.'
  },
  {
    id: 'host-pibe-canchero',
    pattern: /pibe|canchero|tomas|argent/i,
    displayTitle: '🧉 El Pibe Canchero',
    hostImage: '/assets/host/pibe-host.png',
    accentColor: '#FF7B1C',
    catchphrase: '¡Pero mirá qué equipazo tenemos esta noche, papá! Agárrense fuerte los celulares que esto se pone bueno.'
  },
  {
    id: 'host-tio-chabelote',
    pattern: /chabel|retro|tio|cuates|catafixia/i,
    displayTitle: '🎪 Tío Chabelote',
    hostImage: '/assets/host/chabelo-host.png',
    accentColor: '#FFD60A',
    catchphrase: '¡Hola cuates! ¿Qué prefieren: los puntos de esta ronda o lo que hay detrás de la catafixia número tres?'
  }
];

export function resolveHostByVoice(voiceInput) {
  const obj = (voiceInput && typeof voiceInput === 'object') ? voiceInput : null;
  const rawId = String(obj?.id || voiceInput || '').replace(/^vs:/, '').trim();
  const rawName = String(obj?.name || obj?.label || '').trim();
  const haystack = `${rawId} ${rawName}`;

  const matched =
    HOST_VOICE_PERSONAS.find(h => h.id === rawId) ||
    HOST_VOICE_PERSONAS.find(h => h.pattern.test(haystack)) ||
    HOST_VOICE_PERSONAS[0];

  return {
    id: rawId || matched.id,
    displayTitle: obj?.displayTitle || (obj?.id && obj?.id === matched.id ? matched.displayTitle : (rawName ? rawName.split('(')[0].trim() : matched.displayTitle)),
    hostImage: obj?.hostImage || matched.hostImage,
    accentColor: obj?.accentColor || matched.accentColor,
    catchphrase: obj?.catchphrase || matched.catchphrase
  };
}

export function getGameMeta(gameId) {
  return GAME_CATALOG.find(g => g.id === gameId) || GAME_CATALOG[0];
}

export function resolveCast(avatar) {
  if (avatar && avatar.image) return avatar;
  if (avatar && avatar.id) {
    const match = CAST_ROSTER.find(c => c.id === avatar.id);
    if (match) return match;
  }
  return CAST_ROSTER[0];
}

export function renderCastImg(avatar, className = 'jb-cast-img') {
  const c = resolveCast(avatar);
  return `<img src="${escapeAttr(c.image)}" alt="${escapeAttr(c.label || 'Jugador')}" class="${escapeAttr(className)}" draggable="false" />`;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeAttr(str) {
  return escapeHtml(str);
}
