(() => {
  const STORAGE_KEY = 'pcg_web_state_v1';
  const RULE_CANCELLATION_THRESHOLD = 40;
  const COVER_COLORS = ['#FF8A00', '#2F6FED', '#FFD23F', '#FF2E63', '#1FAA59'];

  const state = {
    screen: 'players', // players | collections | packDetail | newCard | newPack | setup | play
    players: [],
    packs: [],
    useNames: true,
    activePackId: null,
    playMode: 'random', // random | single
    singlePackId: null,
    seenCardIds: new Set(),
    showGameSwitcher: false,
    deck: [],
    currentCard: null,
    currentText: '',
    currentNames: [],
    recentPlayerIds: [],
    activeRule: null,
    drawsSinceRuleActivated: 0,
    newPackCoverDataUrl: null,
  };

  function uid(prefix = 'id') {
    return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
  }

  function defaultBreakSelected(name) {
    const u = name.toUpperCase();
    return u.includes('CHISMOSEO') || u.includes('DEBATIENDO');
  }

  function cleanText(text) {
    return text.replace(/^\s*[-*•]\s*/, '').trim();
  }

  function parseDefaultCollections(md) {
    if (!md) return [];
    const lines = md.split(/\r?\n/);
    const packs = [];
    let currentPack = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      const colMatch = line.match(/^[-*]\s*\*\*Colección:\s*(.+?)\*\*/i);
      if (colMatch) {
        const name = colMatch[1].trim();
        currentPack = {
          id: uid('pack'),
          name,
          description: 'Colección incluida',
          coverImage: null,
          selected: true,
          breakSelected: defaultBreakSelected(name),
          isDefault: true,
          ruleMechanic: false,
          cards: [],
        };
        packs.push(currentPack);
        continue;
      }

      if (currentPack && /^[-*•]\s+/.test(line)) {
        const text = cleanText(line);
        if (!text) continue;
        const isProbable = currentPack.name.toUpperCase().includes('PROBABLE');
        const hasPlayers = /\{jugador|\{\}/i.test(text) || currentPack.name.toUpperCase().includes('AMIGO');
        currentPack.cards.push({
          id: uid('card'),
          text,
          type: hasPlayers && /\{/.test(text) ? 'players' : 'general',
          mode: isProbable ? 'probable' : 'nunca',
          slots: 2,
          active: true,
          isDefault: true,
          isRuleCancellation: false,
          cancelsCardId: null,
        });
      }
    }

    return packs.filter((p) => p.cards.length > 0);
  }

  function reglasPack() {
    const rules = [
      ['REGLA: Hablar en tercera persona hasta que se anule.', 'ANULACIÓN: Ya pueden volver a hablar normal.'],
      ['REGLA: Prohibido decir "sí" o "no". Quien lo diga toma.', 'ANULACIÓN: Ya pueden decir "sí" y "no".'],
      ['REGLA: Todos deben hablar con acento extranjero.', 'ANULACIÓN: Se acaba el acento extranjero.'],
      ['REGLA: Nadie puede usar el celular en la mesa.', 'ANULACIÓN: Ya pueden usar el celular.'],
      ['REGLA: Antes de tomar, debes brindar mirando a los ojos.', 'ANULACIÓN: Se anula la regla del brindis.'],
    ];

    const cards = [];
    rules.forEach(([ruleText, cancelText], idx) => {
      const ruleId = `rule_${idx + 1}`;
      cards.push({
        id: ruleId,
        text: ruleText,
        type: 'general',
        mode: 'nunca',
        slots: 2,
        active: true,
        isDefault: true,
        isRuleCancellation: false,
        cancelsCardId: null,
      });
      cards.push({
        id: `cancel_${idx + 1}`,
        text: cancelText,
        type: 'general',
        mode: 'nunca',
        slots: 2,
        active: true,
        isDefault: true,
        isRuleCancellation: true,
        cancelsCardId: ruleId,
      });
    });

    return {
      id: 'pack_reglas',
      name: 'REGLAS',
      description: 'Reglas activas durante la partida hasta que salga su anulación.',
      coverImage: null,
      selected: true,
      breakSelected: false,
      isDefault: true,
      ruleMechanic: true,
      cards,
    };
  }

  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          players: state.players,
          packs: state.packs,
          useNames: state.useNames,
          screen: state.screen,
          activePackId: state.activePackId,
          playMode: state.playMode,
          singlePackId: state.singlePackId,
          seenCardIds: Array.from(state.seenCardIds),
          deck: state.deck,
          currentCard: state.currentCard,
          currentText: state.currentText,
          currentNames: state.currentNames,
          activeRule: state.activeRule,
          drawsSinceRuleActivated: state.drawsSinceRuleActivated,
        })
      );
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function bootstrap() {
    let loaded = false;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.packs) && parsed.packs.length > 0) {
          state.players = Array.isArray(parsed.players) ? parsed.players : [];
          state.packs = parsed.packs;
          if (typeof parsed.useNames === 'boolean') state.useNames = parsed.useNames;
          if (parsed.screen) state.screen = parsed.screen;
          if (parsed.activePackId !== undefined) state.activePackId = parsed.activePackId;
          if (parsed.playMode) state.playMode = parsed.playMode;
          if (parsed.singlePackId !== undefined) state.singlePackId = parsed.singlePackId;
          if (Array.isArray(parsed.seenCardIds)) state.seenCardIds = new Set(parsed.seenCardIds);
          if (Array.isArray(parsed.deck)) state.deck = parsed.deck;
          if (parsed.currentCard !== undefined) state.currentCard = parsed.currentCard;
          if (typeof parsed.currentText === 'string') state.currentText = parsed.currentText;
          if (Array.isArray(parsed.currentNames)) state.currentNames = parsed.currentNames;
          if (parsed.activeRule !== undefined) state.activeRule = parsed.activeRule;
          if (typeof parsed.drawsSinceRuleActivated === 'number') {
            state.drawsSinceRuleActivated = parsed.drawsSinceRuleActivated;
          }
          loaded = true;
        }
      }
    } catch (_) {}

    if (!loaded) {
      const rawMd =
        typeof window.PCG_COLECCION_MD === 'string'
          ? window.PCG_COLECCION_MD
          : (window.PCG_COLECCION_MD && window.PCG_COLECCION_MD.value) || '';
      const defaultPacks = parseDefaultCollections(rawMd);
      state.packs = [...defaultPacks, reglasPack()];
      persist();
    }
    render();
  }

  function findPack(id) {
    return state.packs.find((p) => p.id === id) || null;
  }

  function buildDeck({ previousPackId = null, excludeRulePackId = null } = {}) {
    const bag = [];
    const targetPacks =
      state.playMode === 'single'
        ? state.packs.filter((p) => p.id === state.singlePackId)
        : state.packs.filter((p) => p.selected);

    for (const pack of targetPacks) {
      if (excludeRulePackId && pack.id === excludeRulePackId) continue;
      let activeCards = pack.cards.filter(
        (c) => c.active && !c.isRuleCancellation && !state.seenCardIds.has(c.id)
      );
      if (activeCards.length === 0) {
        // If all cards in this pack were seen, allow repeating them
        const allActive = pack.cards.filter((c) => c.active && !c.isRuleCancellation);
        if (allActive.length === 0) continue;
        allActive.forEach((c) => state.seenCardIds.delete(c.id));
        activeCards = allActive;
      }
      bag.push({
        id: pack.id,
        cards: activeCards.map((c) => ({
          packId: pack.id,
          packName: pack.name,
          cardId: c.id,
          text: c.text,
          type: c.type,
          mode: c.mode,
          slots: c.slots || 2,
          isRuleCancellation: false,
        })),
      });
    }

    const deck = [];
    let lastPackId = previousPackId;

    while (bag.some((p) => p.cards.length > 0)) {
      let candidates = bag.filter((p) => p.cards.length > 0 && p.id !== lastPackId);
      if (candidates.length === 0) candidates = bag.filter((p) => p.cards.length > 0);
      if (candidates.length === 0) break;

      const totalWeight = candidates.reduce((s, p) => s + p.cards.length, 0);
      let roll = Math.random() * totalWeight;
      let chosen = candidates[0];
      for (const p of candidates) {
        roll -= p.cards.length;
        if (roll < 0) {
          chosen = p;
          break;
        }
      }

      const idx = Math.floor(Math.random() * chosen.cards.length);
      const card = chosen.cards.splice(idx, 1)[0];
      deck.push(card);
      lastPackId = chosen.id;
    }

    return deck;
  }

  function pickPlayers(n) {
    const pool = [...state.players];
    const avoid = 0.7;
    const picks = [];

    for (let i = 0; i < n && pool.length > 0; i++) {
      const weights = pool.map((p) => {
        const idx = state.recentPlayerIds.indexOf(p.id);
        if (idx === 0) return Math.max(0.05, 1 - avoid);
        if (idx === 1) return Math.max(0.2, 1 - avoid * 0.7);
        if (idx === 2) return Math.max(0.4, 1 - avoid * 0.45);
        return 1.0;
      });
      const total = weights.reduce((a, b) => a + b, 0);
      const r = Math.random() * total;
      let chosenIdx = 0;
      let acc = 0;
      for (let j = 0; j < weights.length; j++) {
        acc += weights[j];
        if (r <= acc) {
          chosenIdx = j;
          break;
        }
      }
      picks.push(pool.splice(chosenIdx, 1)[0]);
    }
    return picks;
  }

  function resolveCard(ref) {
    let names = [];
    if (ref.type === 'players' && state.players.length > 0) {
      const n = Math.min(ref.slots || 2, state.players.length);
      const picks = pickPlayers(n);
      names = picks.map((p) => p.name);
      const dedup = [];
      for (const id of [...picks.map((p) => p.id), ...state.recentPlayerIds]) {
        if (!dedup.includes(id)) dedup.push(id);
      }
      state.recentPlayerIds = dedup.slice(0, 4);
    }
    return { text: cleanText(ref.text), names };
  }

  function pullNextCard({ mode, deck, activeRule, drawsSinceActivated, previousPackId = null }) {
    let workingDeck = [...deck];
    let rule = activeRule;
    let counter = drawsSinceActivated;

    if (rule && counter >= RULE_CANCELLATION_THRESHOLD) {
      const pack = findPack(rule.packId);
      const cancelCard = pack ? pack.cards.find((c) => c.cancelsCardId === rule.cardId) : null;
      if (pack && cancelCard) {
        return {
          card: {
            packId: pack.id,
            packName: pack.name,
            cardId: cancelCard.id,
            text: cancelCard.text,
            type: cancelCard.type,
            mode: cancelCard.mode,
            slots: cancelCard.slots || 2,
            isRuleCancellation: true,
          },
          deck: workingDeck,
          activeRule: null,
          drawsSinceActivated: 0,
        };
      }
      rule = null;
      counter = 0;
    }

    let next = null;
    while (true) {
      if (workingDeck.length === 0) {
        workingDeck = buildDeck({ previousPackId, excludeRulePackId: rule ? rule.packId : null });
      }
      if (workingDeck.length === 0) {
        next = null;
        break;
      }
      const popped = workingDeck.shift();
      if (rule) {
        const poppedPack = findPack(popped.packId);
        if (poppedPack && poppedPack.ruleMechanic && !popped.isRuleCancellation) continue;
      }
      next = popped;
      break;
    }

    if (!next) return { card: null, deck: workingDeck, activeRule: rule, drawsSinceActivated: counter };

    if (!rule) {
      const sourcePack = findPack(next.packId);
      if (sourcePack && sourcePack.ruleMechanic && !next.isRuleCancellation) {
        return { card: next, deck: workingDeck, activeRule: next, drawsSinceActivated: 0 };
      }
      return { card: next, deck: workingDeck, activeRule: null, drawsSinceActivated: 0 };
    }

    return { card: next, deck: workingDeck, activeRule: rule, drawsSinceActivated: counter + 1 };
  }

  function captureSnapshot() {
    return {
      deck: [...state.deck],
      currentCard: state.currentCard,
      currentText: state.currentText,
      currentNames: [...state.currentNames],
      recentPlayerIds: [...state.recentPlayerIds],
      activeRule: state.activeRule,
      drawsSinceRuleActivated: state.drawsSinceRuleActivated,
    };
  }

  function applySnapshot(snap, mode) {
    state.gameMode = mode;
    state.deck = [...snap.deck];
    state.currentCard = snap.currentCard;
    state.currentText = snap.currentText;
    state.currentNames = [...snap.currentNames];
    state.recentPlayerIds = [...snap.recentPlayerIds];
    state.activeRule = snap.activeRule;
    state.drawsSinceRuleActivated = snap.drawsSinceRuleActivated;
  }

  function startGame(playMode = 'random', packId = null) {
    state.playMode = playMode;
    state.singlePackId = playMode === 'single' ? packId : null;
    state.showGameSwitcher = false;
    state.seenCardIds = new Set();

    const res = pullNextCard({ mode: 'normal', deck: [], activeRule: null, drawsSinceActivated: 0 });
    if (!res.card) {
      alert('No hay cartas activas en la selección.');
      return;
    }
    if (res.card.cardId) state.seenCardIds.add(res.card.cardId);
    const resolved = resolveCard(res.card);
    state.screen = 'play';
    state.deck = res.deck;
    state.activeRule = res.activeRule;
    state.drawsSinceRuleActivated = res.drawsSinceActivated;
    state.currentCard = res.card;
    state.currentText = resolved.text;
    state.currentNames = resolved.names;
    render();
  }

  function switchGameInProgress(playMode, packId = null) {
    state.playMode = playMode;
    state.singlePackId = playMode === 'single' ? packId : null;
    state.showGameSwitcher = false;
    state.deck = buildDeck({
      previousPackId: state.currentCard ? state.currentCard.packId : null,
      excludeRulePackId: state.activeRule ? state.activeRule.packId : null,
    });
    nextCard();
  }

  function nextCard() {
    const res = pullNextCard({
      mode: 'normal',
      deck: state.deck,
      activeRule: state.activeRule,
      drawsSinceActivated: state.drawsSinceRuleActivated,
      previousPackId: state.currentCard ? state.currentCard.packId : null,
    });
    if (!res.card) {
      state.screen = 'collections';
      render();
      return;
    }
    if (res.card.cardId) state.seenCardIds.add(res.card.cardId);
    const resolved = resolveCard(res.card);
    state.deck = res.deck;
    state.activeRule = res.activeRule;
    state.drawsSinceRuleActivated = res.drawsSinceActivated;
    state.currentCard = res.card;
    state.currentText = resolved.text;
    state.currentNames = resolved.names;
    render();
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function render() {
    persist();
    const app = document.getElementById('app');
    if (state.screen === 'players') return renderPlayers(app);
    if (state.screen === 'collections') return renderCollections(app);
    if (state.screen === 'packDetail') return renderPackDetail(app);
    if (state.screen === 'newCard') return renderNewCard(app);
    if (state.screen === 'newPack') return renderNewPack(app);
    if (state.screen === 'setup') return renderSetup(app);
    if (state.screen === 'play') return renderPlay(app);
  }

  function renderPlayers(app) {
    app.innerHTML = `
      <div class="screen anim-slide">
        <div class="players-title">
          <h1>¿Cómo quieren jugar?</h1>
          <p>Elige si usarán nombres o prefieren jugar sin nombres</p>
        </div>
        <div class="mode-choice-row">
          <button type="button" id="mode-with-names" class="pill-btn ${state.useNames ? '' : 'tertiary no-shadow'}">Con nombres</button>
          <button type="button" id="mode-without-names" class="pill-btn ${!state.useNames ? '' : 'tertiary no-shadow'}">Sin nombres</button>
        </div>
        ${
          state.useNames
            ? `
          <form id="add-player-form" class="add-row">
            <input id="player-input" class="input-box" type="text" placeholder="Nombre del jugador..." autocomplete="off" />
            <button type="submit" class="pill-btn secondary no-shadow">+ Agregar</button>
          </form>
          <div class="player-chips">
            ${
              state.players.length === 0
                ? `<div class="empty-dashed">Aún no hay jugadores.<br/>Agrega nombres para personalizar las cartas.</div>`
                : state.players
                    .map(
                      (p) => `
                  <div class="player-chip anim-pop">
                    <span>${esc(p.name)}</span>
                    <button type="button" data-remove-player="${esc(p.id)}">✕</button>
                  </div>`
                    )
                    .join('')
            }
          </div>
        `
            : `<div class="empty-dashed" style="margin-top:16px;">Se jugará sin nombres.<br/>Puedes cambiar esto cuando quieras.</div>`
        }
        <div class="sticky-bottom">
          <button id="go-collections" class="pill-btn">Continuar →</button>
        </div>
      </div>
    `;

    document.getElementById('mode-with-names').addEventListener('click', () => {
      state.useNames = true;
      render();
    });
    document.getElementById('mode-without-names').addEventListener('click', () => {
      state.useNames = false;
      render();
    });

    const form = document.getElementById('add-player-form');
    const input = document.getElementById('player-input');
    if (form && input) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        state.players.push({ id: uid('pl'), name });
        render();
        document.getElementById('player-input')?.focus();
      });
    }

    app.querySelectorAll('[data-remove-player]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-remove-player');
        state.players = state.players.filter((p) => p.id !== id);
        persist();
        render();
      });
    });

    document.getElementById('go-collections').addEventListener('click', () => {
      state.screen = 'collections';
      render();
    });
  }

  function renderPackCard(pack, idx) {
    const color = COVER_COLORS[idx % COVER_COLORS.length];
    const activeCount = pack.cards.filter((c) => c.active && !c.isRuleCancellation).length;
    const coverStyle = pack.coverImage
      ? `background-image: url('${pack.coverImage}');`
      : `background: ${color};`;
    const coverLabel = pack.coverImage ? '' : esc(pack.name.slice(0, 2).toUpperCase());

    return `
      <div class="pack-card">
        <div class="pack-cover" style="${coverStyle}">${coverLabel}</div>
        <div class="pack-body" data-open-pack="${esc(pack.id)}">
          <div class="pack-name">${esc(pack.name)}</div>
          <div class="pack-meta">${activeCount} cartas activas</div>
        </div>
        <div class="pack-actions">
          <button type="button" class="mini-toggle play-direct" data-play-pack="${esc(pack.id)}" title="Jugar este juego" ${activeCount === 0 ? 'disabled' : ''}>▶</button>
          <button type="button" class="mini-toggle ${pack.selected ? 'active' : ''}" data-toggle-pack="${esc(pack.id)}" title="Incluir en Aleatorio">✓</button>
        </div>
      </div>
    `;
  }

  function renderCollections(app) {
    const randomPacks = state.packs.filter((p) => p.selected);
    const otherPacks = state.packs.filter((p) => !p.selected);
    const canPlayRandom = randomPacks.some((p) => p.cards.some((c) => c.active && !c.isRuleCancellation));

    app.innerHTML = `
      <div class="screen anim-slide">
        <div class="screen-header">
          <button id="back-players" class="round-btn">←</button>
          <h2 style="flex:1; font-size:24px;">Colecciones</h2>
          <button id="go-new-pack" class="round-btn" title="Nueva colección">+</button>
        </div>

        ${randomPacks.length ? `<div class="section-label">En Aleatorio 🎲 (${randomPacks.length})</div><div class="pack-list">${randomPacks.map((p, i) => renderPackCard(p, i)).join('')}</div>` : ''}
        ${otherPacks.length ? `<div class="section-label">Otros juegos (${otherPacks.length})</div><div class="pack-list">${otherPacks.map((p, i) => renderPackCard(p, i)).join('')}</div>` : ''}

        <div class="sticky-bottom">
          <button id="go-random" class="pill-btn" ${canPlayRandom ? '' : 'disabled'}>Jugar Aleatorio 🎲</button>
        </div>
      </div>
    `;

    document.getElementById('back-players').addEventListener('click', () => {
      state.screen = 'players';
      render();
    });
    document.getElementById('go-new-pack').addEventListener('click', () => {
      state.newPackCoverDataUrl = null;
      state.screen = 'newPack';
      render();
    });
    document.getElementById('go-random').addEventListener('click', () => {
      if (!canPlayRandom) return;
      startGame('random');
    });

    app.querySelectorAll('[data-open-pack]').forEach((el) => {
      el.addEventListener('click', () => {
        state.activePackId = el.getAttribute('data-open-pack');
        state.screen = 'packDetail';
        render();
      });
    });
    app.querySelectorAll('[data-play-pack]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-play-pack');
        startGame('single', id);
      });
    });
    app.querySelectorAll('[data-toggle-pack]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-toggle-pack');
        const p = findPack(id);
        if (p) p.selected = !p.selected;
        persist();
        render();
      });
    });
  }

  function renderPackDetail(app) {
    const pack = findPack(state.activePackId);
    if (!pack) {
      state.screen = 'collections';
      return render();
    }

    app.innerHTML = `
      <div class="screen anim-slide">
        <div class="screen-header">
          <button id="back-col" class="round-btn">←</button>
          <h2 style="flex:1; font-size:21px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(pack.name)}</h2>
          <button id="go-new-card" class="round-btn" title="Nueva carta">+</button>
        </div>

        <div style="flex:1; overflow-y:auto; margin-bottom:14px;">
          ${pack.cards
            .filter((c) => !c.isRuleCancellation)
            .map(
              (c) => `
              <div class="card-item ${c.active ? '' : 'inactive'}">
                <div class="card-item-text">
                  ${c.type === 'players' ? `<span class="badge">Jugadores</span>` : ''}
                  ${esc(c.text)}
                </div>
                <button type="button" class="mini-toggle ${c.active ? 'active' : ''}" data-toggle-card="${esc(c.id)}">✓</button>
                ${!c.isDefault ? `<button type="button" class="mini-toggle" data-del-card="${esc(c.id)}">🗑</button>` : ''}
              </div>
            `
            )
            .join('')}
        </div>

        ${
          !pack.isDefault
            ? `<button id="delete-pack" class="pill-btn cream no-shadow" style="color:var(--primary);">Eliminar colección</button>`
            : ''
        }
      </div>
    `;

    document.getElementById('back-col').addEventListener('click', () => {
      state.screen = 'collections';
      render();
    });
    document.getElementById('go-new-card').addEventListener('click', () => {
      state.screen = 'newCard';
      render();
    });

    app.querySelectorAll('[data-toggle-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.getAttribute('data-toggle-card');
        const card = pack.cards.find((c) => c.id === cid);
        if (card) card.active = !card.active;
        persist();
        render();
      });
    });

    app.querySelectorAll('[data-del-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.getAttribute('data-del-card');
        pack.cards = pack.cards.filter((c) => c.id !== cid);
        persist();
        render();
      });
    });

    const delBtn = document.getElementById('delete-pack');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        state.packs = state.packs.filter((p) => p.id !== pack.id);
        persist();
        state.screen = 'collections';
        render();
      });
    }
  }

  function renderNewCard(app) {
    const pack = findPack(state.activePackId);
    if (!pack) {
      state.screen = 'collections';
      return render();
    }

    app.innerHTML = `
      <div class="screen anim-slide">
        <div class="screen-header">
          <button id="back-detail" class="round-btn">←</button>
          <h2 style="font-size:22px;">Nueva carta</h2>
        </div>

        <form id="new-card-form" style="display:flex; flex-direction:column; flex:1;">
          <div class="form-group">
            <label>Texto de la carta</label>
            <textarea id="card-text" class="input-box" rows="4" placeholder="Escribe el reto o pregunta..." required></textarea>
          </div>

          <div class="form-group">
            <label>Tipo</label>
            <select id="card-type" class="input-box">
              <option value="general">General</option>
              <option value="players">Con jugadores al azar</option>
            </select>
          </div>

          <div class="sticky-bottom">
            <button type="submit" class="pill-btn success">Guardar carta</button>
          </div>
        </form>
      </div>
    `;

    document.getElementById('back-detail').addEventListener('click', () => {
      state.screen = 'packDetail';
      render();
    });

    document.getElementById('new-card-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = document.getElementById('card-text').value.trim();
      const type = document.getElementById('card-type').value;
      if (!text) return;
      pack.cards.push({
        id: uid('card'),
        text,
        type,
        mode: 'nunca',
        slots: 2,
        active: true,
        isDefault: false,
        isRuleCancellation: false,
        cancelsCardId: null,
      });
      persist();
      state.screen = 'packDetail';
      render();
    });
  }

  function renderNewPack(app) {
    app.innerHTML = `
      <div class="screen anim-slide">
        <div class="screen-header">
          <button id="back-col" class="round-btn">←</button>
          <h2 style="font-size:22px;">Nueva colección</h2>
        </div>

        <form id="new-pack-form" style="display:flex; flex-direction:column; flex:1;">
          <div class="form-group">
            <label>Nombre</label>
            <input id="pack-name" class="input-box" type="text" placeholder="Ej: Previa extrema" required />
          </div>

          <div class="form-group">
            <label>Descripción</label>
            <input id="pack-desc" class="input-box" type="text" placeholder="Opcional..." />
          </div>

          <div class="form-group">
            <label>Portada (opcional)</label>
            <input id="pack-cover-input" class="input-box" type="file" accept="image/*" />
          </div>

          <div class="sticky-bottom">
            <button type="submit" class="pill-btn success">Crear colección</button>
          </div>
        </form>
      </div>
    `;

    document.getElementById('back-col').addEventListener('click', () => {
      state.screen = 'collections';
      render();
    });

    document.getElementById('pack-cover-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        state.newPackCoverDataUrl = reader.result;
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('new-pack-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('pack-name').value.trim();
      const description = document.getElementById('pack-desc').value.trim();
      if (!name) return;
      const newPack = {
        id: uid('pack'),
        name,
        description,
        coverImage: state.newPackCoverDataUrl,
        selected: true,
        breakSelected: false,
        isDefault: false,
        ruleMechanic: false,
        cards: [],
      };
      state.packs.unshift(newPack);
      persist();
      state.activePackId = newPack.id;
      state.screen = 'packDetail';
      render();
    });
  }

  function renderSetup(app) {
    const activeCount = state.packs.filter((p) => p.selected && !p.breakSelected).length;
    app.innerHTML = `
      <div class="screen anim-slide">
        <div class="screen-header">
          <button id="back-col" class="round-btn">←</button>
          <h2 style="font-size:22px;">Listos para jugar</h2>
        </div>

        <div class="play-card" style="min-height:240px; margin:auto 0;">
          <div class="play-card-pack">Resumen</div>
          <div class="play-card-text" style="font-size:20px;">
            ${state.players.length} jugadores<br/>
            ${activeCount} colecciones activas
          </div>
          <div style="text-align:center; font-size:13px; opacity:0.65;">
            Toca "Empezar" para sacar la primera carta
          </div>
        </div>

        <div class="sticky-bottom">
          <button id="start-btn" class="pill-btn">Empezar partida 🚀</button>
        </div>
      </div>
    `;

    document.getElementById('back-col').addEventListener('click', () => {
      state.screen = 'collections';
      render();
    });
    document.getElementById('start-btn').addEventListener('click', startGame);
  }

  function renderPlay(app) {
    const isProbable = state.currentCard && state.currentCard.mode === 'probable';
    const bg = isProbable ? 'var(--probable-bg)' : 'var(--normal-bg)';
    const activeSinglePack = state.playMode === 'single' ? findPack(state.singlePackId) : null;
    const modeLabel =
      state.playMode === 'random'
        ? '🎲 Aleatorio'
        : `🎯 ${activeSinglePack ? activeSinglePack.name : 'Juego'}`;
    const canPlayRandom = state.packs.some(
      (p) => p.selected && p.cards.some((c) => c.active && !c.isRuleCancellation)
    );

    app.innerHTML = `
      <div class="play-screen" style="background:${bg};">
        <div class="play-topbar">
          <button id="end-game" class="round-btn" title="Salir">✕</button>
          <button id="open-switcher-pill" class="mode-pill mode-pill-btn">${esc(modeLabel)}</button>
          ${state.activeRule ? `<div class="mode-pill" style="background:var(--quaternary);">📜 Regla activa</div>` : '<div></div>'}
        </div>

        <div class="play-card-wrap">
          <div class="play-card anim-pop">
            <div class="play-card-pack">${esc(state.currentCard ? state.currentCard.packName : '')}</div>
            <div class="play-card-text">${esc(state.currentText)}</div>
            <div class="play-card-players">
              ${state.currentNames.map((n) => `<span class="play-player-tag">${esc(n)}</span>`).join('')}
            </div>
          </div>
        </div>

        <div class="play-actions">
          <button id="next-card" class="pill-btn">Siguiente carta →</button>
          <button id="open-switcher" class="pill-btn tertiary no-shadow">Cambiar juego / Playlist 🎵</button>
        </div>

        ${
          state.showGameSwitcher
            ? `
          <div id="switcher-backdrop" class="switcher-backdrop">
            <div class="switcher-sheet anim-pop">
              <div class="switcher-header">
                <h3>Cambiar juego</h3>
                <button id="close-switcher" class="round-btn">✕</button>
              </div>

              <div class="switcher-section">
                <div class="switcher-section-head">
                  <span>Playlist Aleatorio 🎲</span>
                  <button id="switch-to-random" class="mini-pill-btn" ${canPlayRandom ? '' : 'disabled'}>
                    ${state.playMode === 'random' ? 'Activo ✓' : 'Activar 🎲'}
                  </button>
                </div>
                <div class="switcher-list">
                  ${state.packs
                    .map((p) => {
                      const count = p.cards.filter((c) => c.active && !c.isRuleCancellation).length;
                      return `
                      <div class="switcher-row">
                        <button type="button" class="mini-toggle ${p.selected ? 'active' : ''}" data-sw-toggle="${esc(p.id)}" title="Incluir en Aleatorio">✓</button>
                        <div class="switcher-row-info">
                          <div class="switcher-row-name">${esc(p.name)}</div>
                          <div class="switcher-row-meta">${count} cartas</div>
                        </div>
                        <button type="button" class="mini-toggle play-direct" data-sw-play="${esc(p.id)}" title="Jugar solo este" ${count === 0 ? 'disabled' : ''}>▶</button>
                      </div>
                    `;
                    })
                    .join('')}
                </div>
              </div>
            </div>
          </div>
        `
            : ''
        }
      </div>
    `;

    document.getElementById('end-game').addEventListener('click', () => {
      state.showGameSwitcher = false;
      state.screen = 'collections';
      render();
    });
    document.getElementById('next-card').addEventListener('click', nextCard);

    const openSwitcher = () => {
      state.showGameSwitcher = true;
      render();
    };
    document.getElementById('open-switcher').addEventListener('click', openSwitcher);
    document.getElementById('open-switcher-pill').addEventListener('click', openSwitcher);

    if (state.showGameSwitcher) {
      document.getElementById('close-switcher').addEventListener('click', () => {
        state.showGameSwitcher = false;
        render();
      });
      document.getElementById('switcher-backdrop').addEventListener('click', (e) => {
        if (e.target.id === 'switcher-backdrop') {
          state.showGameSwitcher = false;
          render();
        }
      });
      document.getElementById('switch-to-random').addEventListener('click', () => {
        if (!canPlayRandom) return;
        switchGameInProgress('random');
      });
      app.querySelectorAll('[data-sw-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-sw-toggle');
          const p = findPack(id);
          if (p) p.selected = !p.selected;
          persist();
          if (state.playMode === 'random') {
            state.deck = buildDeck({
              previousPackId: state.currentCard ? state.currentCard.packId : null,
              excludeRulePackId: state.activeRule ? state.activeRule.packId : null,
            });
          }
          render();
        });
      });
      app.querySelectorAll('[data-sw-play]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-sw-play');
          switchGameInProgress('single', id);
        });
      });
    }
  }

  bootstrap();
})();
