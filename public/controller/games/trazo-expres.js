import { escapeHtml } from '/shared/cast.js';

export function renderTrazoController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  const isDrawing = g.phase === 'DRAWING';
  const isGuessing = g.phase === 'GUESSING';
  const isIntro = g.phase === 'INTRO';
  const isReveal = g.phase === 'REVEAL';

  if (isIntro) {
    if (shouldSkipRedraw(`INTRO:${g.currentRound}:${g.isDrawer}`)) return;
    stage.innerHTML = renderWaitCard(
      g.isDrawer ? `🎨 ¡Eres el Artista!` : `👀 Turno de ${g.drawerName || 'tu rival'}`,
      g.isDrawer
        ? `Prepárate para dibujar: "${g.secretWord || ''}"`
        : 'Mira la pantalla del salón. ¡Prepárate para adivinar su dibujo!'
    );
    return;
  }

  if (isDrawing) {
    if (!g.isDrawer) {
      if (shouldSkipRedraw(`DRAW_WATCH:${g.currentRound}`)) return;
      stage.innerHTML = renderWaitCard(
        `👀 ${g.drawerName || 'El Artista'} está dibujando...`,
        g.isEligibleGuesser
          ? 'Observa los trazos en la TV. ¡En segundos podrás responder!'
          : 'Solo el equipo del dibujante compite en este turno.'
      );
      return;
    }

    if (shouldSkipRedraw(`DRAW_PAD:${g.currentRound}:${g.secretWord}`)) return;
    stage.innerHTML = `
      <div class="ctrl-card" style="text-align:center;">
        <span class="jb-pill" style="background:#00d4ff;color:#12101d;">DIBUJA ESTO EN VIVO</span>
        <h2 style="margin-top:6px;">${escapeHtml(g.secretWord || '')}</h2>
      </div>
      <div class="ctrl-card" style="padding:10px;display:flex;flex-direction:column;gap:8px;align-items:center;">
        <canvas id="trazoCanvas" width="320" height="220" style="width:100%;max-width:340px;height:210px;background:#fff;border:3px solid #12101d;border-radius:14px;touch-action:none;cursor:crosshair;"></canvas>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;width:100%;">
          <button type="button" class="jb-btn trazo-color-btn" data-color="#12101d" style="background:#12101d;color:#fff;min-width:46px;min-height:46px;padding:8px 12px;">⬛</button>
          <button type="button" class="jb-btn trazo-color-btn" data-color="#e63946" style="background:#e63946;color:#fff;min-width:46px;min-height:46px;padding:8px 12px;">🟥</button>
          <button type="button" class="jb-btn trazo-color-btn" data-color="#2563eb" style="background:#2563eb;color:#fff;min-width:46px;min-height:46px;padding:8px 12px;">🟦</button>
          <button type="button" class="jb-btn trazo-color-btn" data-color="#059669" style="background:#059669;color:#fff;min-width:46px;min-height:46px;padding:8px 12px;">🟩</button>
          <button type="button" id="trazoUndoBtn" class="jb-btn jb-btn-paper" style="min-width:46px;min-height:46px;padding:8px 12px;">↩️</button>
          <button type="button" id="trazoClearBtn" class="jb-btn jb-btn-paper" style="min-width:46px;min-height:46px;padding:8px 12px;">🗑️</button>
        </div>
        <p id="trazoErr" class="join-error hidden" style="margin:0;"></p>
        <button type="button" id="trazoDoneBtn" class="jb-btn jb-btn-primary" style="width:100%;min-height:52px;padding:12px 16px;font-size:1.05rem;">✅ ¡LISTO, QUE ADIVINEN!</button>
      </div>
    `;

    const canvas = document.getElementById('trazoCanvas');
    const ctx = canvas.getContext('2d');
    let activeColor = '#12101d';
    let isDrawingStroke = false;
    let currentPts = [];
    let lastFlush = 0;

    stage.querySelectorAll('.trazo-color-btn').forEach(b => {
      b.addEventListener('click', () => { activeColor = b.dataset.color; });
    });

    const getRelPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      };
    };

    canvas.addEventListener('pointerdown', (e) => {
      isDrawingStroke = true;
      canvas.setPointerCapture(e.pointerId);
      const pt = getRelPos(e);
      currentPts = [pt];
      lastFlush = Date.now();
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pt.x * canvas.width, pt.y * canvas.height);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!isDrawingStroke) return;
      const pt = getRelPos(e);
      currentPts.push(pt);
      ctx.lineTo(pt.x * canvas.width, pt.y * canvas.height);
      ctx.stroke();
      const now = Date.now();
      if (currentPts.length >= 6 && now - lastFlush > 140) {
        const tail = currentPts[currentPts.length - 1];
        socket.emit('player:submit_trazo_stroke', { points: currentPts, color: activeColor, width: 5 });
        currentPts = [tail];
        lastFlush = now;
      }
    });

    const endStroke = () => {
      if (!isDrawingStroke) return;
      isDrawingStroke = false;
      if (currentPts.length > 0) {
        socket.emit('player:submit_trazo_stroke', { points: currentPts, color: activeColor, width: 5 });
      }
      currentPts = [];
    };
    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);

    document.getElementById('trazoUndoBtn')?.addEventListener('click', () => {
      socket.emit('player:submit_trazo_stroke', { undo: true });
    });
    document.getElementById('trazoClearBtn')?.addEventListener('click', () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      socket.emit('player:submit_trazo_stroke', { clear: true });
    });
    document.getElementById('trazoDoneBtn')?.addEventListener('click', () => {
      const errEl = document.getElementById('trazoErr');
      errEl?.classList.add('hidden');
      socket.emit('player:submit_trazo_done', {}, (res) => {
        if (res && res.success === false && errEl) {
          errEl.textContent = res.error || 'Dibuja un trazo primero.';
          errEl.classList.remove('hidden');
        }
      });
    });
    return;
  }

  if (isGuessing) {
    if (g.isDrawer) {
      if (shouldSkipRedraw(`GUESS_ARTIST:${g.currentRound}`)) return;
      stage.innerHTML = renderWaitCard('🎨 ¡Obra terminada!', 'Mira quién logra descifrar tu dibujo en la TV.');
      return;
    }
    if (!g.isEligibleGuesser) {
      if (shouldSkipRedraw(`GUESS_SPEC:${g.currentRound}`)) return;
      stage.innerHTML = renderWaitCard('👀 Modo Equipos', 'El equipo contrario está adivinando este trazo.');
      return;
    }
    if (g.hasGuessed) {
      if (shouldSkipRedraw(`GUESSED:${g.currentRound}`)) return;
      stage.innerHTML = renderWaitCard('⚡ Respuesta enviada', `Elegiste "${g.myGuess || ''}". ¡Mira el veredicto en la TV!`);
      return;
    }

    const choices = g.choices || [];
    if (shouldSkipRedraw(`GUESS_OPTS:${g.currentRound}:${choices.length}`)) return;
    stage.innerHTML = `
      <div class="ctrl-card">
        <h2>🔍 ¿Qué dibujó ${escapeHtml(g.drawerName || '')}?</h2>
        <div class="ctrl-options-list" style="margin-top:10px;">
          ${choices.map(opt => `
            <button type="button" class="ctrl-choice-btn trazo-guess-btn" data-guess="${escapeHtml(opt)}">
              <span>${escapeHtml(opt)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
    stage.querySelectorAll('.trazo-guess-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        socket.emit('player:submit_trazo_guess', { guess: btn.dataset.guess });
      });
    });
    return;
  }

  if (isReveal) {
    if (shouldSkipRedraw(`REV:${g.currentRound}:${g.guessedCorrectly}`)) return;
    stage.innerHTML = renderWaitCard(
      g.isDrawer ? '🖼️ ¡Obra revelada!' : (g.guessedCorrectly ? '✅ ¡LO ADIVINASTE!' : '😅 Casi...'),
      `La palabra era "${g.secretWord || ''}".`
    );
    return;
  }

  if (g.phase === 'RESULTS' || shouldSkipRedraw(`RES:${g.phase}:${g.currentRound}`)) {
    if (g.phase === 'RESULTS' && !shouldSkipRedraw(`RESULTS:${g.currentRound}`)) {
      stage.innerHTML = renderWaitCard('🏆 Marcador en TV', 'Preparando el siguiente pincel...');
    }
    return;
  }
  stage.innerHTML = renderWaitCard('🏆 Marcador en TV', 'Preparando el siguiente pincel...');
}
