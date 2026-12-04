import { escapeHtml } from '/shared/cast.js';
import { partyAudio } from '/shared/audio.js';

const cleanEdgeLabel = (s) => String(s || '').replace(/\s*\(\s*(0|100)%\s*\)/g, '').trim();

export function renderTelepatiaController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  if (g.phase === 'INTRO') {
    const sig = `INTRO:${g.currentRound}:${g.isSender}`;
    if (shouldSkipRedraw(sig)) return;
    const coopHint = g.isCoopMode
      ? 'Modo Cooperativo (2 jug.): si aciertan cerca, ¡ambos suman los mismos puntos!'
      : 'Entre más cerca adivinen tu porcentaje, más puntos ganas tú y los demás.';
    stage.innerHTML = renderWaitCard(
      g.isSender ? '🔮 ¡ERES EL PSÍQUICO DE ESTA RONDA!' : `📡 El Psíquico es ${g.senderName || 'alguien'}`,
      g.isSender
        ? `Enseguida elegirás qué porcentaje (0% a 100%) fijar y darás 1 pista. ${coopHint}`
        : `Prepárate para leer la pista de ${g.senderName || 'tu amigo'} y adivinar el porcentaje que eligió.`
    );
    return;
  }

  if (g.phase === 'CLUE_WRITING') {
    const sig = `CLUEW:${g.currentRound}:${g.isSender}`;
    if (shouldSkipRedraw(sig)) return;
    if (!g.isSender) {
      stage.innerHTML = renderWaitCard(
        `🔮 ${g.senderName || 'El Psíquico'} está eligiendo porcentaje y pista...`,
        `Tema: ${g.topic || ''}`
      );
      return;
    }

    const startTarget = g.secretTarget ?? 50;
    stage.innerHTML = `
      <form id="teleClueForm" class="pad-card" style="background:#ecfdf5;border-color:#059669;">
        <span class="pad-kicker" style="background:#059669;color:#fff;">
          🔮 ${g.isCoopMode ? 'COOPERATIVO 2P • ' : ''}ELIGE TU PORCENTAJE Y PISTA
        </span>
        <h2 class="pad-prompt-title">${escapeHtml(g.topic || '')}</h2>

        <div style="display:flex;flex-direction:column;gap:6px;background:#fff;border:var(--jb-border-thin);border-radius:14px;padding:10px 12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:0.78rem;font-weight:900;color:#065f46;">1° FIJA TU PORCENTAJE SECRETO:</span>
            <strong id="teleTargetVal" style="font-family:var(--font-display);font-size:1.55rem;color:#059669;">${startTarget}%</strong>
          </div>
          <input id="teleTargetSlider" type="range" min="0" max="100" value="${startTarget}" style="width:100%;accent-color:#059669;height:36px;cursor:pointer;" />
          <div style="display:flex;justify-content:space-between;gap:10px;font-size:0.74rem;font-weight:900;color:#475569;">
            <span style="text-align:left;">0% • ${escapeHtml(cleanEdgeLabel(g.leftLabel))}</span>
            <span style="text-align:right;">100% • ${escapeHtml(cleanEdgeLabel(g.rightLabel))}</span>
          </div>
        </div>

        <label for="teleClueInput" style="font-size:0.78rem;font-weight:900;color:#065f46;">2° ESCRIBE UNA PISTA COHERENTE CON ESE %:</label>
        <input id="teleClueInput" class="pad-text-input" maxlength="55" placeholder="Ej. Pista sin poner números..." required />
        <p id="teleClueErr" class="join-error hidden" style="margin:0;"></p>
        <button type="submit" class="jb-btn jb-btn-primary" style="min-height:50px;padding:12px;font-size:1.02rem;">🔮 FIJAR % Y ENVIAR PISTA</button>
      </form>
    `;

    const targetSlider = stage.querySelector('#teleTargetSlider');
    const targetReadout = stage.querySelector('#teleTargetVal');
    const errEl = stage.querySelector('#teleClueErr');
    targetSlider.addEventListener('input', () => {
      targetReadout.textContent = `${targetSlider.value}%`;
    });

    stage.querySelector('#teleClueForm').addEventListener('submit', (e) => {
      e.preventDefault();
      errEl?.classList.add('hidden');
      const clue = stage.querySelector('#teleClueInput').value.trim();
      const targetValue = parseInt(targetSlider.value, 10);
      if (!clue) return;
      socket.emit('player:submit_telepatia_clue', { clue, targetValue }, (res) => {
        if (res && res.success === false && errEl) {
          partyAudio.playSfx('wrong');
          errEl.textContent = res.error || 'Pista inválida.';
          errEl.classList.remove('hidden');
        } else {
          partyAudio.playSfx('pop');
        }
      });
    });
    return;
  }

  if (g.phase === 'SPECTRUM') {
    const sig = `SPEC:${g.currentRound}:${g.isSender}:${g.hasSubmitted}`;
    if (shouldSkipRedraw(sig)) return;
    if (g.isSender) {
      stage.innerHTML = renderWaitCard(
        `Tu pista: “${g.emitterClue || ''}” (${g.secretTarget}%)`,
        g.isCoopMode
          ? 'Tu compañero está intentando adivinar exactamente el % que fijaste.'
          : 'Los demás intentan adivinar tu porcentaje. ¡Entre más cerca queden, más puntos ganas tú también!'
      );
      return;
    }
    if (g.hasSubmitted) {
      stage.innerHTML = renderWaitCard('📡 Porcentaje enviado', 'Mira la pantalla TV para descubrir qué porcentaje eligió el Psíquico.');
      return;
    }

    const startVal = g.myValue ?? 50;
    stage.innerHTML = `
      <form id="teleForm" class="pad-card">
        <span class="pad-kicker">PISTA DE ${escapeHtml((g.senderName || 'PSÍQUICO').toUpperCase())}: “${escapeHtml(g.emitterClue || '')}”</span>
        <h2 class="pad-prompt-title">${escapeHtml(g.topic || '')}</h2>
        <div style="display:flex;justify-content:space-between;gap:12px;font-size:0.8rem;font-weight:900;color:#475569;">
          <span style="text-align:left;">0% • ${escapeHtml(cleanEdgeLabel(g.leftLabel))}</span>
          <span style="text-align:right;">100% • ${escapeHtml(cleanEdgeLabel(g.rightLabel))}</span>
        </div>
        <div style="text-align:center;font-family:var(--font-display);font-size:2.4rem;color:var(--jb-connect-accent);" id="teleDialVal">${startVal}%</div>
        <input id="teleSlider" type="range" min="0" max="100" value="${startVal}" style="width:100%;accent-color:#06d6a0;height:40px;cursor:pointer;" />
        <button type="submit" class="jb-btn jb-btn-mint" style="min-height:50px;padding:12px;font-size:1.06rem;">📡 ADIVINAR PORCENTAJE</button>
      </form>
    `;

    const slider = stage.querySelector('#teleSlider');
    const valReadout = stage.querySelector('#teleDialVal');
    slider.addEventListener('input', () => { valReadout.textContent = `${slider.value}%`; });
    stage.querySelector('#teleForm').addEventListener('submit', (e) => {
      e.preventDefault();
      partyAudio.playSfx('pop');
      socket.emit('player:submit_telepatia_value', { value: parseInt(slider.value, 10) });
    });
    return;
  }

  if (g.phase === 'REVEAL' || g.phase === 'RESULTS') {
    const sig = `RES:${g.phase}:${g.currentRound}:${g.roundDelta}`;
    if (shouldSkipRedraw(sig)) return;
    const gainText = g.roundDelta > 0 ? ` (+${g.roundDelta} PTS)` : ' (0 PTS esta ronda)';
    stage.innerHTML = renderWaitCard(
      g.phase === 'REVEAL' ? `🎯 El Psíquico eligió ${g.secretTarget}%` : `🏆 Total: ${g.totalScore || 0} PTS`,
      `${g.isCoopMode ? 'Puntaje cooperativo' : 'Resultado'}${gainText}. Mira los detalles en la TV.`
    );
    return;
  }

  const sig = `WAIT:${g.phase}:${g.currentRound}`;
  if (shouldSkipRedraw(sig)) return;
  stage.innerHTML = renderWaitCard('Telepatía en vivo', 'Observa el espectro en la pantalla del salón.');
}
