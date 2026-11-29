import { resolveCast, renderCastImg, escapeHtml } from '/shared/cast.js';

export function renderBombaTv(g, { renderSharedPodiumOrResults }) {
  if (g.phase === 'ROUND_RESULTS' || g.phase === 'RESULTS' || g.phase === 'PODIUM') {
    return renderSharedPodiumOrResults(g);
  }

  const players = g.leaderboard || [];
  const activePlayer = players.find(p => p.id === g.activePlayerId);

  if (g.phase === 'EXPLOSION') {
    const victimCast = resolveCast(g.explodedPlayerAvatar);
    return `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:16px;">
        <div class="game-banner-pill" style="background:#dc2626;">💥 ¡KABOOOOOM! ESTALLÓ LA BOMBA</div>
        <article class="jb-card big-prompt-card" style="background:#fee2e2;">
          <div style="display:flex;align-items:center;justify-content:center;gap:16px;margin-bottom:10px;">
            ${renderCastImg(victimCast, 'podium-cast-img')}
          </div>
          <h2 style="color:#991b1b;">¡La mecha explotó en manos de ${escapeHtml(g.explodedPlayerName || 'alguien')}!</h2>
          <p style="margin-top:8px;font-weight:800;color:#7f1d1d;">Los supervivientes ganan puntos de supervivencia.</p>
        </article>
      </div>
    `;
  }

  const activeCast = resolveCast(activePlayer?.avatar);
  const words = g.wordsAccepted || [];
  const maxT = g.maxTurnTimer || 10;
  const pct = g.phase === 'TICKING' ? Math.max(8, Math.min(100, Math.round(((g.timer || 0) / maxT) * 100))) : 100;
  const fuseColor = pct > 50 ? '#ffbe0b' : (pct > 25 ? '#fb5607' : '#dc2626');

  return `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:14px;">
      <div class="game-banner-pill">${g.phase === 'INTRO' ? '💣 PREPARADOS — ARRANCA LA MECHA' : `💣 PASES: ${g.bombPassCount || 0} • ${g.isDoublePoints ? '¡FINAL X2!' : 'CONTRARRELOJ'}`}</div>
      <article class="jb-card big-prompt-card" style="background:#fffbeb;border-color:#d97706;">
        ${g.filter ? `<span class="jb-pill" style="background:#fb5607;color:#fff;font-size:1.15rem;margin-bottom:8px;">CONTENER: ${escapeHtml(g.filter)}</span>` : '<span class="jb-pill" style="background:#12101d;color:#ffd60a;margin-bottom:8px;">CATEGORÍA ABIERTA (SUJETO A VETO DEL SALÓN)</span>'}
        <h2>${escapeHtml(g.prompt || '¡Escribe rápido!')}</h2>
        <div style="margin-top:14px;height:18px;width:100%;background:#12101d;border-radius:999px;padding:3px;">
          <div style="height:100%;width:${pct}%;background:${fuseColor};border-radius:999px;transition:width 0.35s ease;"></div>
        </div>
      </article>

      <article class="jb-card" style="padding:18px 28px;display:flex;align-items:center;gap:18px;background:${activeCast.color};color:#fff;">
        ${renderCastImg(activeCast, 'cast-seat-img')}
        <div>
          <div style="font-size:0.82rem;font-weight:900;letter-spacing:0.08em;">TIENE LA BOMBA AHORA MISMO:</div>
          <div style="font-family:var(--font-display);font-size:2rem;text-shadow:0 3px 0 var(--jb-ink);">${escapeHtml(g.activePlayerName || '...')}</div>
        </div>
      </article>

      ${g.lastAcceptedWord ? `<div class="jb-pill" style="background:#dcfce7;">Última palabra: <strong>${escapeHtml(g.lastAcceptedWord)}</strong> (${escapeHtml(g.lastAcceptedByName)})</div>` : ''}

      ${words.length > 0 ? `
        <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;max-width:860px;">
          ${words.slice(-7).map(w => `<span class="jb-pill" style="background:var(--jb-paper);">✅ ${escapeHtml(w)}</span>`).join('')}
        </div>
      ` : ''}
    </div>
  `;
}
