import { resolveCast, renderCastImg, escapeHtml } from '/shared/cast.js';

function renderStrokesSvg(strokes = []) {
  const polylines = strokes.map(s => {
    const pts = (s.points || []).map(pt => `${(pt.x * 640).toFixed(1)},${(pt.y * 400).toFixed(1)}`).join(' ');
    if (!pts) return '';
    return `<polyline fill="none" stroke="${escapeHtml(s.color || '#12101d')}" stroke-width="${Number(s.width) || 5}" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />`;
  }).join('');

  return `
    <svg viewBox="0 0 640 400" style="width:100%;max-width:660px;height:360px;background:#fffdf7;border:4px solid #12101d;border-radius:20px;box-shadow:0 8px 0 #12101d;">
      ${strokes.length === 0 ? `<text x="320" y="205" text-anchor="middle" fill="#94a3b8" font-size="22" font-weight="800">Esperando primer trazo...</text>` : ''}
      ${polylines}
    </svg>
  `;
}

export function renderTrazoTv(g, { renderSharedPodiumOrResults }) {
  if (g.phase === 'RESULTS' || g.phase === 'PODIUM') {
    return renderSharedPodiumOrResults(g);
  }

  const isIntro = g.phase === 'INTRO';
  const isDrawing = g.phase === 'DRAWING';
  const isGuessing = g.phase === 'GUESSING';
  const isReveal = g.phase === 'REVEAL';
  const players = g.leaderboard || [];

  return `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:12px;">
      <div class="game-banner-pill" style="background:#0096c7;">
        🎨 ${escapeHtml(g.category || 'ARTE')} • ${isIntro ? `ARTISTA: ${escapeHtml(g.drawerName || '')}` : (isDrawing ? `${escapeHtml(g.drawerName || '')} ESTÁ DIBUJANDO...` : (isGuessing ? '¡ADIVINEN EL GARABATO!' : '¡OBRA REVELADA!'))}
      </div>

      ${isIntro ? `
        <article class="jb-card big-prompt-card" style="background:#fffdf7;padding:28px 36px;text-align:center;">
          <h2>✏️ ${escapeHtml(g.drawerName || 'Artista')} toma el pincel</h2>
          <p style="margin-top:8px;font-weight:700;color:#475569;">Mira su palabra secreta en tu móvil...</p>
        </article>
      ` : `
        ${renderStrokesSvg(g.strokes || [])}
      `}

      ${isReveal ? `
        <div class="jb-card" style="padding:14px 24px;background:var(--jb-gold);text-align:center;">
          <strong style="font-family:var(--font-display);font-size:1.5rem;">🖼️ ERA: ${escapeHtml(g.secretWord || '')}</strong>
        </div>
      ` : `
        <div class="progress-cast-strip">
          ${players.map(p => {
            const c = resolveCast(p.avatar);
            const tag = p.isDrawer ? '🎨' : (p.hasGuessed ? '✅' : (p.isEligibleGuesser ? '⏳' : '👀'));
            return `
              <div class="cast-status-chip ${p.hasGuessed || p.isDrawer ? 'done' : ''}">
                ${renderCastImg(c)}
                <span>${escapeHtml(p.name)}</span>
                <strong>${tag}</strong>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}
