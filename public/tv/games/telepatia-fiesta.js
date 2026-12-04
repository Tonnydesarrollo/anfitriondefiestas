import { resolveCast, renderCastImg, escapeHtml } from '/shared/cast.js';

const cleanEdgeLabel = (s) => String(s || '').replace(/\s*\(\s*(0|100)%\s*\)/g, '').trim();

export function renderTelepatiaTv(g, { renderSharedPodiumOrResults }) {
  if (g.phase === 'RESULTS' || g.phase === 'PODIUM') {
    return renderSharedPodiumOrResults(g);
  }

  const isReveal = g.phase === 'REVEAL';
  const isClue = g.phase === 'CLUE_WRITING' || g.phase === 'INTRO';
  const players = g.players || g.leaderboard || [];
  const target = g.secretTarget ?? g.groupResult?.median ?? 50;

  return `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:14px;">
      <div class="game-banner-pill" style="background:#06d6a0;color:#12101d;">
        ${g.isCoopMode ? '🤝 COOPERATIVO 2P • ' : ''}📡 PSÍQUICO: ${escapeHtml((g.senderName || 'ALGUIEN').toUpperCase())}${g.isDoublePoints ? ' • ¡X2!' : ''}
      </div>

      <article class="jb-card big-prompt-card" style="padding:18px 26px;margin-bottom:0;">
        <h2>${escapeHtml(g.topic || '')}</h2>
        ${g.phase === 'SPECTRUM' && g.emitterClue ? `
          <div style="margin-top:12px;display:inline-block;padding:8px 22px;background:var(--jb-gold);border:var(--jb-border);border-radius:14px;font-family:var(--font-display);font-size:1.55rem;">
            🔮 PISTA DE ${escapeHtml(g.senderName)}: “${escapeHtml(g.emitterClue)}”
          </div>
        ` : (isClue ? `
          <div style="margin-top:12px;display:inline-block;padding:8px 20px;background:var(--jb-paper);border:var(--jb-border-thin);border-radius:14px;font-weight:900;">
            ⏳ ${escapeHtml(g.senderName)} está fijando su porcentaje y escribiendo una pista...
          </div>
        ` : '')}
      </article>

      <article class="jb-card" style="width:100%;max-width:940px;padding:22px 26px;background:#fffdf7;">
        <div style="display:flex;justify-content:space-between;font-family:var(--font-display);font-size:1.1rem;margin-bottom:14px;">
          <span class="jb-pill" style="background:#ffbe0b;">0% • ${escapeHtml(cleanEdgeLabel(g.leftLabel) || 'Cero')}</span>
          <span class="jb-pill" style="background:#ff2e93;color:#fff;">100% • ${escapeHtml(cleanEdgeLabel(g.rightLabel) || 'Máximo')}</span>
        </div>

        <div style="position:relative;height:44px;border-radius:999px;border:var(--jb-border);background:linear-gradient(90deg,#ffd60a 0%,#06d6a0 50%,#ff2e93 100%);box-shadow:0 5px 0 var(--jb-ink);margin:24px 0 12px;">
          ${isReveal ? `
            <div style="position:absolute;left:${target}%;top:-28px;transform:translateX(-50%);background:#12101d;color:#ffd60a;border:2.5px solid #fff;border-radius:999px;padding:2px 12px;font-family:var(--font-mono);font-size:0.9rem;font-weight:800;white-space:nowrap;z-index:6;">
              🎯 ELIGIÓ ${target}%
            </div>
          ` : ''}
          ${isReveal ? players.filter(p => !p.isSender).map(p => {
            const val = p.value ?? 50;
            const c = resolveCast(p.avatar);
            return `
              <div style="position:absolute;left:${val}%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;z-index:4;">
                <div style="width:42px;height:42px;border-radius:50%;background:${c.color};border:3px solid #12101d;padding:2px;box-shadow:0 3px 0 #12101d;">
                  ${renderCastImg(c)}
                </div>
                <span style="margin-top:4px;background:#12101d;color:#fff;border-radius:999px;padding:1px 7px;font-size:0.7rem;font-weight:800;white-space:nowrap;">${escapeHtml(p.name)} (${val}%)</span>
              </div>
            `;
          }).join('') : ''}
        </div>
      </article>

      ${isReveal && g.aiCommentary ? `
        <div class="jb-card" style="padding:10px 18px;max-width:860px;background:var(--jb-gold);">
          <strong>🎙️ SINTONÍA:</strong> <span style="font-weight:800;">${escapeHtml(g.aiCommentary)}</span>
        </div>
      ` : `
        <div class="progress-cast-strip">
          ${players.filter(p => !p.isSender).map(p => {
            const c = resolveCast(p.avatar);
            return `
              <div class="cast-status-chip ${p.hasSubmitted ? 'done' : ''}">
                ${renderCastImg(c)}
                <span>${escapeHtml(p.name)}</span>
                <strong>${p.hasSubmitted ? '📡' : '🎚️'}</strong>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}
