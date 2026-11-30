/**
 * Character-Specific Cartoon Emoji Sticker Generator
 * Produces bespoke SVG reaction stickers tailored to each of the 8 sculpted cast members:
 *   crimson (Brutus Arcilla), tangerine (Chispita Naranja), lemon (Ojo Limón), mint (Rex Menta),
 *   cyan (Cubo Pop), cobalt (Dino Azul), violet (Mora Imp), magenta (Lila Spark)
 */

export const REACTION_CATALOG = [
  { id: 'laugh', emoji: '😂', label: 'Jaja' },
  { id: 'fire', emoji: '🔥', label: 'Brutal' },
  { id: 'clap', emoji: '👏', label: 'Crack' },
  { id: 'shock', emoji: '🤯', label: 'Impactado' },
  { id: 'dead', emoji: '💀', label: 'Morí' },
  { id: 'sus', emoji: '🧐', label: 'Sospecho' }
];

const CHARACTER_TRAITS = {
  crimson: {
    name: 'Brutus Arcilla',
    signatureEmoji: '🧱',
    fill: '#E63946',
    shade: '#B72330',
    accent: '#FFD60A',
    shape: 'square',
    eyes: 'two'
  },
  tangerine: {
    name: 'Chispita Naranja',
    signatureEmoji: '🔥',
    fill: '#FF7B1C',
    shade: '#C95400',
    accent: '#FFD60A',
    shape: 'flame',
    eyes: 'two'
  },
  lemon: {
    name: 'Ojo Limón',
    signatureEmoji: '👁️',
    fill: '#FFD60A',
    shade: '#D9AE00',
    accent: '#12101D',
    shape: 'cyclops',
    eyes: 'one'
  },
  mint: {
    name: 'Rex Menta',
    signatureEmoji: '🦖',
    fill: '#06D6A0',
    shade: '#049A73',
    accent: '#FFD60A',
    shape: 'dino',
    eyes: 'two'
  },
  cyan: {
    name: 'Cubo Pop',
    signatureEmoji: '🕶️',
    fill: '#00D4FF',
    shade: '#009BBF',
    accent: '#FFD60A',
    shape: 'visor',
    eyes: 'visor'
  },
  cobalt: {
    name: 'Dino Azul',
    signatureEmoji: '⚡',
    fill: '#3B82F6',
    shade: '#1D4ED8',
    accent: '#FF2E93',
    shape: 'dino',
    eyes: 'two'
  },
  violet: {
    name: 'Mora Imp',
    signatureEmoji: '😈',
    fill: '#9B5DE5',
    shade: '#6E32B8',
    accent: '#FFF3D6',
    shape: 'horns',
    eyes: 'two'
  },
  magenta: {
    name: 'Lila Spark',
    signatureEmoji: '🎀',
    fill: '#FF2E93',
    shade: '#BF1668',
    accent: '#FFD60A',
    shape: 'bowtie',
    eyes: 'one'
  }
};

function renderAura(emoteId, trait) {
  if (emoteId === 'fire') {
    return `
      <path d="M12 52 C4 36, 14 20, 22 28 C20 12, 34 4, 38 18 C46 4, 58 14, 54 28 C62 20, 68 38, 56 54 Z"
        fill="#FF5400" stroke="#12101D" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M18 52 C14 38, 22 26, 28 32 C28 18, 36 14, 40 26 C44 16, 52 24, 50 34 C56 28, 58 42, 50 54 Z"
        fill="#FFD60A"/>
    `;
  }
  if (emoteId === 'shock') {
    return `
      <path d="M7 22 L15 26 M5 34 L13 34 M59 22 L51 26 M61 34 L53 34 M32 4 L32 12"
        stroke="#FFD60A" stroke-width="3.5" stroke-linecap="round"/>
    `;
  }
  if (emoteId === 'clap') {
    return `
      <path d="M10 16 L13 10 L16 16 L22 18 L16 20 L13 26 L10 20 L4 18 Z" fill="#FFD60A" stroke="#12101D" stroke-width="1.5"/>
      <path d="M54 14 L56 9 L58 14 L63 16 L58 18 L56 23 L54 18 L49 16 Z" fill="#06D6A0" stroke="#12101D" stroke-width="1.5"/>
    `;
  }
  if (emoteId === 'dead') {
    return `
      <text x="8" y="20" font-size="11" font-weight="900" fill="#FFD60A" stroke="#12101D" stroke-width="0.6">★</text>
      <text x="48" y="18" font-size="10" font-weight="900" fill="#00D4FF" stroke="#12101D" stroke-width="0.6">★</text>
    `;
  }
  if (emoteId === 'sus') {
    return `
      <circle cx="54" cy="16" r="6" fill="#00D4FF" stroke="#12101D" stroke-width="2.2"/>
      <line x1="58" y1="20" x2="63" y2="25" stroke="#12101D" stroke-width="3" stroke-linecap="round"/>
    `;
  }
  return `
    <circle cx="11" cy="20" r="3.5" fill="${trait.accent}" stroke="#12101D" stroke-width="1.5"/>
    <circle cx="55" cy="18" r="3" fill="${trait.accent}" stroke="#12101D" stroke-width="1.5"/>
  `;
}

function renderHeadShape(trait) {
  switch (trait.shape) {
    case 'square':
    case 'visor':
      return `
        <rect x="14" y="14" width="36" height="36" rx="9" fill="${trait.fill}" stroke="#12101D" stroke-width="3"/>
        <path d="M17 18 H47" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="2.5" stroke-linecap="round"/>
      `;
    case 'flame':
      return `
        <path d="M13 26 L6 22 L14 33 Z M51 26 L58 22 L50 33 Z" fill="${trait.fill}" stroke="#12101D" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M20 20 L22 9 L28 16 L32 6 L37 16 L43 9 L44 20 Z" fill="#FFBE0B" stroke="#12101D" stroke-width="2.5" stroke-linejoin="round"/>
        <circle cx="32" cy="34" r="18" fill="${trait.fill}" stroke="#12101D" stroke-width="3"/>
      `;
    case 'dino':
      return `
        <path d="M44 18 L53 15 L48 25 L55 28 L49 35 L54 41 L46 44 Z" fill="${trait.accent}" stroke="#12101D" stroke-width="2.2" stroke-linejoin="round"/>
        <ellipse cx="31" cy="34" rx="18" ry="17" fill="${trait.fill}" stroke="#12101D" stroke-width="3"/>
      `;
    case 'horns':
      return `
        <path d="M21 20 C15 15, 14 7, 20 5 C19 10, 22 14, 26 16 Z" fill="${trait.accent}" stroke="#12101D" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M43 20 C49 15, 50 7, 44 5 C45 10, 42 14, 38 16 Z" fill="${trait.accent}" stroke="#12101D" stroke-width="2.5" stroke-linejoin="round"/>
        <ellipse cx="32" cy="34" rx="18" ry="17.5" fill="${trait.fill}" stroke="#12101D" stroke-width="3"/>
      `;
    case 'cyclops':
    case 'bowtie':
    default:
      return `
        <path d="M32 16 C30 9, 38 9, 34 5" fill="none" stroke="#12101D" stroke-width="2.8" stroke-linecap="round"/>
        <circle cx="34.5" cy="5" r="2.8" fill="${trait.fill}" stroke="#12101D" stroke-width="2"/>
        <path d="M16 36 C16 21, 22 15, 32 15 C42 15, 48 21, 48 36 C48 47, 41 51, 32 51 C23 51, 16 47, 16 36 Z"
          fill="${trait.fill}" stroke="#12101D" stroke-width="3"/>
        ${trait.shape === 'bowtie' ? `
          <path d="M23 47 L31 50.5 L23 54 Z M41 47 L33 50.5 L41 54 Z" fill="#FFD60A" stroke="#12101D" stroke-width="2" stroke-linejoin="round"/>
          <circle cx="32" cy="50.5" r="2.8" fill="#00D4FF" stroke="#12101D" stroke-width="2"/>
        ` : ''}
      `;
  }
}

function renderFace(emoteId, trait) {
  const isOneEye = trait.eyes === 'one';
  const isVisor = trait.eyes === 'visor';

  // Eyes layer
  let eyesSvg = '';
  if (isVisor && emoteId !== 'dead' && emoteId !== 'shock') {
    const visorColor = emoteId === 'fire' ? '#FF5400' : '#00E5FF';
    eyesSvg = `
      <rect x="17" y="22" width="30" height="12" rx="5.5" fill="#12101D" stroke="#FFFFFF" stroke-width="2"/>
      <line x1="22" y1="25" x2="27" y2="31" stroke="${visorColor}" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="36" y1="25" x2="41" y2="31" stroke="${visorColor}" stroke-width="2.5" stroke-linecap="round"/>
    `;
  } else if (emoteId === 'laugh') {
    eyesSvg = isOneEye
      ? `<path d="M25 29 Q32 23 39 29" fill="none" stroke="#12101D" stroke-width="3.2" stroke-linecap="round"/>`
      : `<path d="M21 29 L26 26 L21 23 M43 29 L38 26 L43 23" fill="none" stroke="#12101D" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    eyesSvg += `
      <path d="M16 32 C12 35, 13 40, 17 39 C19 38, 18 34, 16 32 Z" fill="#00D4FF" stroke="#12101D" stroke-width="1.5"/>
      <path d="M48 32 C52 35, 51 40, 47 39 C45 38, 46 34, 48 32 Z" fill="#00D4FF" stroke="#12101D" stroke-width="1.5"/>
    `;
  } else if (emoteId === 'dead') {
    eyesSvg = isOneEye
      ? `<circle cx="32" cy="27" r="7.5" fill="#FFFFFF" stroke="#12101D" stroke-width="2.2"/>
         <path d="M29 24 L35 30 M35 24 L29 30" stroke="#12101D" stroke-width="2.4" stroke-linecap="round"/>`
      : `<path d="M20 24 L27 31 M27 24 L20 31 M37 24 L44 31 M44 24 L37 31" stroke="#12101D" stroke-width="2.8" stroke-linecap="round"/>`;
  } else if (emoteId === 'shock') {
    eyesSvg = isOneEye
      ? `<circle cx="32" cy="27" r="9" fill="#FFFFFF" stroke="#12101D" stroke-width="2.5"/><circle cx="32" cy="27" r="2.6" fill="#12101D"/>`
      : `<circle cx="24" cy="27" r="6" fill="#FFFFFF" stroke="#12101D" stroke-width="2.2"/><circle cx="24" cy="27" r="2" fill="#12101D"/>
         <circle cx="40" cy="27" r="6" fill="#FFFFFF" stroke="#12101D" stroke-width="2.2"/><circle cx="40" cy="27" r="2" fill="#12101D"/>`;
  } else if (emoteId === 'sus') {
    eyesSvg = isOneEye
      ? `<circle cx="32" cy="28" r="7.5" fill="#FFFFFF" stroke="#12101D" stroke-width="2.2"/><circle cx="35" cy="28" r="2.8" fill="#12101D"/>
         <line x1="23" y1="22" x2="41" y2="20" stroke="#12101D" stroke-width="3" stroke-linecap="round"/>`
      : `<ellipse cx="24" cy="29" rx="5" ry="3.2" fill="#FFFFFF" stroke="#12101D" stroke-width="2"/><circle cx="25.5" cy="29" r="2" fill="#12101D"/>
         <ellipse cx="40" cy="28" rx="5" ry="4.5" fill="#FFFFFF" stroke="#12101D" stroke-width="2"/><circle cx="41.5" cy="28" r="2" fill="#12101D"/>
         <path d="M19 23 L29 25 M35 22 Q40 18 45 22" fill="none" stroke="#12101D" stroke-width="2.6" stroke-linecap="round"/>`;
  } else if (emoteId === 'clap') {
    eyesSvg = isOneEye
      ? `<circle cx="32" cy="27" r="7.5" fill="#FFFFFF" stroke="#12101D" stroke-width="2.2"/><text x="27.5" y="31" font-size="11" fill="#FFD60A" stroke="#12101D" stroke-width="0.7">★</text>`
      : `<path d="M19 29 Q24 23 29 29 M35 29 Q40 23 45 29" fill="none" stroke="#12101D" stroke-width="2.8" stroke-linecap="round"/>`;
  } else {
    // fire
    eyesSvg = isOneEye
      ? `<circle cx="32" cy="27" r="7.5" fill="#FFFFFF" stroke="#12101D" stroke-width="2.2"/><circle cx="32" cy="27" r="3.4" fill="#FF5400"/>`
      : `<circle cx="24" cy="28" r="4.8" fill="#FFFFFF" stroke="#12101D" stroke-width="2"/><circle cx="24" cy="28" r="2.2" fill="#12101D"/>
         <circle cx="40" cy="28" r="4.8" fill="#FFFFFF" stroke="#12101D" stroke-width="2"/><circle cx="40" cy="28" r="2.2" fill="#12101D"/>
         <path d="M19 21 L28 24 M45 21 L36 24" stroke="#12101D" stroke-width="2.5" stroke-linecap="round"/>`;
  }

  // Mouth layer
  let mouthSvg = '';
  if (emoteId === 'laugh' || emoteId === 'clap') {
    mouthSvg = `
      <path d="M22 36 Q32 48 42 36 Z" fill="#12101D" stroke="#12101D" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M24 37 H40" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M28 42 Q32 39 36 42 Z" fill="#FF4D6D"/>
    `;
  } else if (emoteId === 'shock') {
    mouthSvg = `<ellipse cx="32" cy="41" rx="4.5" ry="5.5" fill="#12101D"/>`;
  } else if (emoteId === 'dead') {
    mouthSvg = `
      <path d="M24 39 H40" stroke="#12101D" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M31 39 C31 46, 37 46, 37 39 Z" fill="#FF4D6D" stroke="#12101D" stroke-width="1.8"/>
    `;
  } else if (emoteId === 'sus') {
    mouthSvg = `<path d="M25 40 Q32 37 39 40" fill="none" stroke="#12101D" stroke-width="2.6" stroke-linecap="round"/>`;
  } else {
    mouthSvg = `
      <path d="M23 37 Q32 45 41 37" fill="none" stroke="#12101D" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M25 38.5 H39" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>
    `;
  }

  return eyesSvg + mouthSvg;
}

export function getCharacterTrait(avatarId) {
  return CHARACTER_TRAITS[avatarId] || CHARACTER_TRAITS.crimson;
}

export function renderCharacterEmoteSvg(avatarId = 'crimson', emoteId = 'laugh', size = 56) {
  const trait = getCharacterTrait(avatarId);
  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" class="char-emote-svg" aria-hidden="true">
      ${renderAura(emoteId, trait)}
      ${renderHeadShape(trait)}
      ${renderFace(emoteId, trait)}
    </svg>
  `.trim();
}
