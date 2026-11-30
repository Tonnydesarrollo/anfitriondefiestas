import { resolveCast, renderCastImg, escapeHtml } from '/shared/cast.js';

export function renderDilemasTv(g, { renderSharedPodiumOrResults }) {
  if (g.phase === 'RESULTS' || g.phase === 'PODIUM') {
    return renderSharedPodiumOrResults(g);
  }

  const d = g.dilemma || {};
  const isReveal = g.phase === 'REVEAL';
  const isIntro = g.phase === 'INTRO';
  const isChoice = g.phase === 'CHOICE';
  const pctA = isReveal ? (g.percentA ?? 50) : 50;
  const pctB = isReveal ? (g.percentB ?? 50) : 50;

  let headerPill = '⚖️ DILEMA IMPOSIBLE — DECIDE EN TU TELÉFONO';
  if (isIntro) headerPill = g.hotSeatPlayerName ? `🔥 RONDA FINAL: SILLA CALIENTE DE ${g.hotSeatPlayerName.toUpperCase()}` : '⚖️ ESCUCHA EL DILEMA EN LA TV';
  if (isChoice && g.hotSeatPlayerName) headerPill = `🔥 ¿QUÉ ELEGIRÁ ${g.hotSeatPlayerName.toUpperCase()}?`;
  if (isReveal) headerPill = '📊 ¡VEREDICTO DEL VOTÓMETRO!';

  return `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:14px;">
      <div class="game-banner-pill">${headerPill}</div>
      <article class="jb-card big-prompt-card" style="padding:20px 28px;margin-bottom:2px;">
        <h2>${escapeHtml(d.question || 'Elige una postura')}</h2>
      </article>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;width:100%;max-width:960px;">
        <article class="jb-card" style="padding:22px;background:#e0f2fe;border-color:#0284c7;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span class="jb-pill" style="background:#0284c7;color:#fff;">PORTAL A</span>
            ${isReveal && g.aiPreferredChoice === 'A' ? '<span class="jb-pill" style="background:var(--jb-gold);">🤖 VOTO IA</span>' : ''}
            ${isReveal ? `<strong style="font-family:var(--font-display);font-size:1.85rem;color:#0369a1;">${pctA}%</strong>` : ''}
          </div>
          <p style="font-family:var(--font-display);font-size:1.45rem;margin-top:12px;line-height:1.2;">${escapeHtml(d.optionA || '')}</p>
          ${isReveal ? `
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;">
              ${(g.players || []).filter(p => p.choice === 'A').map(p => {
                const c = resolveCast(p.avatar);
                return `<span class="jb-pill" style="background:#fff;border-color:#0284c7;display:inline-flex;align-items:center;gap:5px;padding:3px 8px;">
                  <span style="width:20px;height:20px;display:inline-flex;">${renderCastImg(c)}</span>
                  ${escapeHtml(p.playerName || '')}
                </span>`;
              }).join('')}
            </div>
          ` : ''}
        </article>

        <article class="jb-card" style="padding:22px;background:#ffedd5;border-color:#ea580c;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span class="jb-pill" style="background:#ea580c;color:#fff;">PORTAL B</span>
            ${isReveal && g.aiPreferredChoice === 'B' ? '<span class="jb-pill" style="background:var(--jb-gold);">🤖 VOTO IA</span>' : ''}
            ${isReveal ? `<strong style="font-family:var(--font-display);font-size:1.85rem;color:#c2410c;">${pctB}%</strong>` : ''}
          </div>
          <p style="font-family:var(--font-display);font-size:1.45rem;margin-top:12px;line-height:1.2;">${escapeHtml(d.optionB || '')}</p>
          ${isReveal ? `
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;">
              ${(g.players || []).filter(p => p.choice === 'B').map(p => {
                const c = resolveCast(p.avatar);
                return `<span class="jb-pill" style="background:#fff;border-color:#ea580c;display:inline-flex;align-items:center;gap:5px;padding:3px 8px;">
                  <span style="width:20px;height:20px;display:inline-flex;">${renderCastImg(c)}</span>
                  ${escapeHtml(p.playerName || '')}
                </span>`;
              }).join('')}
            </div>
          ` : ''}
        </article>
      </div>

      ${isReveal ? `
        <div style="width:100%;max-width:860px;height:28px;border:var(--jb-border);border-radius:999px;overflow:hidden;display:flex;box-shadow:0 4px 0 var(--jb-ink);">
          <div style="width:${pctA}%;background:#0284c7;transition:width .5s;"></div>
          <div style="width:${pctB}%;background:#ea580c;transition:width .5s;"></div>
        </div>
        ${g.aiCommentary ? `
          <div class="jb-card" style="padding:10px 18px;max-width:860px;background:var(--jb-gold);">
            <strong>🎙️ ANFITRIÓN:</strong> <span style="font-weight:800;">${escapeHtml(g.aiCommentary)}</span>
          </div>
        ` : ''}
      ` : `
        <div class="progress-cast-strip">
          ${(g.leaderboard || []).map(p => {
            const c = resolveCast(p.avatar);
            const chosen = (g.players || []).some(dp => dp.playerId === p.id);
            return `
              <div class="cast-status-chip ${chosen ? 'done' : ''}">
                ${renderCastImg(c)}
                <span>${escapeHtml(p.name)}</span>
                <strong>${chosen ? '✅' : '🤔'}</strong>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}
