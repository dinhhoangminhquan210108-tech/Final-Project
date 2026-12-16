// Morning Oven: add ingredients in recipe order, then bake, before time runs out.
(() => {
  const root = document.querySelector('.game');
  const dataEl = document.getElementById('game-data');
  if (!root || !dataEl) return;

  const data = JSON.parse(dataEl.textContent);
  const ingredientById = Object.fromEntries(data.ingredients.map((i) => [i.id, i]));
  const vnd = new Intl.NumberFormat('vi-VN');
  const money = (n) => `${vnd.format(n)} ₫`;
  const BEST_KEY = 'cb-oven-best';
  const BAKE_MS = 900;

  const $ = (name) => root.querySelector(`[data-out="${name}"]`);
  const intro = root.querySelector('.game__intro');
  const board = root.querySelector('.game__board');
  const over = root.querySelector('.game__over');
  const bakeButton = root.querySelector('[data-action="bake"]');
  const emptyButton = root.querySelector('[data-action="empty"]');
  const bowlBox = $('bowl-box');
  const bowlArt = root.querySelector('.game__bowl-art');
  const orderCard = root.querySelector('.game__order');
  const earnedBox = $('earned').parentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const SVG_NS = 'http://www.w3.org/2000/svg';

  let state = null;
  let timer = null;

  // Pantry buttons, built once.
  const pantryButtons = data.ingredients.map((ing, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'game__ingredient';
    button.dataset.id = ing.id;
    button.innerHTML = `<span class="game__swatch" aria-hidden="true"></span><span class="game__ingredient-name"></span><kbd aria-hidden="true">${index + 1}</kbd>`;
    button.querySelector('.game__swatch').style.background = ing.color;
    button.querySelector('.game__ingredient-name').textContent = ing.name;
    button.addEventListener('click', () => add(ing.id));
    $('pantry').append(button);
    return button;
  });

  // Restarts a CSS animation class on an element.
  function replay(el, className) {
    el.classList.remove(className);
    void el.getBoundingClientRect();
    el.classList.add(className);
  }

  // A dot in the ingredient's colour that arcs from the pantry into the bowl.
  function fly(id) {
    if (reduceMotion.matches) return;
    const button = pantryButtons.find((b) => b.dataset.id === id);
    const from = button.querySelector('.game__swatch').getBoundingClientRect();
    const to = bowlArt.getBoundingClientRect();
    const x = from.left + from.width / 2;
    const y = from.top + from.height / 2;
    const dx = to.left + to.width / 2 - x;
    const dy = to.top + to.height * 0.3 - y;
    const dot = document.createElement('span');
    dot.className = 'game__fly';
    dot.style.background = ingredientById[id].color;
    dot.style.left = `${x}px`;
    dot.style.top = `${y}px`;
    document.body.append(dot);
    dot
      .animate(
        [
          { transform: 'translate(-50%, -50%) scale(1)' },
          { transform: `translate(calc(-50% + ${dx / 2}px), calc(-50% + ${dy / 2 - 70}px)) scale(1.15)`, offset: 0.5 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.5)`, opacity: 0.4 },
        ],
        { duration: 420, easing: 'cubic-bezier(.45,.05,.55,.95)' }
      )
      .finished.finally(() => dot.remove());
  }

  // "+45.000 ₫" rising out of the Earned box.
  function floatMoney(amount) {
    const tag = document.createElement('span');
    tag.className = 'game__float';
    tag.textContent = `+${money(amount)}`;
    earnedBox.append(tag);
    setTimeout(() => tag.remove(), 1400);
  }

  function show(panel) {
    for (const el of [intro, board, over]) el.hidden = el !== panel;
    root.dataset.state = panel === board ? 'playing' : panel === over ? 'over' : 'intro';
  }

  function start() {
    clearInterval(timer);
    state = {
      endsAt: Date.now() + data.seconds * 1000,
      earned: 0,
      served: 0,
      order: null,
      lastId: null,
      bowl: [],
      spills: 0,
      baking: false,
    };
    show(board);
    updateStats();
    say('');
    nextOrder();
    tick();
    timer = setInterval(tick, 100);
    pantryButtons[0].focus();
  }

  function nextOrder() {
    const choices = data.orders.filter((o) => o.id !== state.lastId);
    state.order = choices[Math.floor(Math.random() * choices.length)];
    state.lastId = state.order.id;
    state.bowl = [];
    state.spills = 0;

    const { order } = state;
    $('name').textContent = order.name;
    $('country').textContent = order.country;
    $('price').textContent = money(order.price);
    const photo = $('photo');
    if (order.image) {
      photo.src = order.image.url;
      photo.alt = order.image.alt;
      photo.hidden = false;
    } else {
      photo.hidden = true;
    }
    renderBowl();
    replay(orderCard, 'is-arriving');
  }

  function renderBowl(justAdded = false) {
    const { order, bowl } = state;
    const recipe = $('recipe');
    recipe.replaceChildren(
      ...order.steps.map((id, i) => {
        const li = document.createElement('li');
        li.textContent = ingredientById[id].name;
        if (i < bowl.length) li.className = 'is-done';
        else if (i === bowl.length) li.className = 'is-next';
        return li;
      })
    );
    $('bowl').replaceChildren(
      ...bowl.map((id) => {
        const li = document.createElement('li');
        li.style.setProperty('--swatch', ingredientById[id].color);
        li.textContent = ingredientById[id].name;
        return li;
      })
    );
    // Coloured layers inside the glass bowl, one per ingredient.
    const layer = 52 / order.steps.length;
    $('fill').replaceChildren(
      ...bowl.map((id, i) => {
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', '0');
        rect.setAttribute('y', String(90 - (i + 1) * layer));
        rect.setAttribute('width', '140');
        rect.setAttribute('height', String(layer + 0.5));
        rect.setAttribute('fill', ingredientById[id].color);
        rect.setAttribute('class', justAdded && i === bowl.length - 1 ? 'game__layer is-new' : 'game__layer');
        return rect;
      })
    );
    bakeButton.disabled = state.baking || bowl.length !== order.steps.length;
  }

  function add(id) {
    if (!state || state.baking || root.dataset.state !== 'playing') return;
    const { order, bowl } = state;
    if (bowl.length >= order.steps.length) {
      say('The bowl is ready. Put it in the oven.');
      return;
    }
    const wanted = order.steps[bowl.length];
    if (id === wanted) {
      bowl.push(id);
      say(bowl.length === order.steps.length ? 'Ready for the oven.' : '');
      fly(id);
      renderBowl(true);
      replay(bowlBox, 'is-stirring');
      return;
    }
    // Wrong ingredient: spill and lose a little time.
    state.spills += 1;
    state.bowl = [];
    state.endsAt -= data.mistakePenalty * 1000;
    say(`Oops, that needed ${ingredientById[wanted].name}, not ${ingredientById[id].name}. The bowl spilled (−${data.mistakePenalty}s).`, true);
    replay(bowlBox, 'is-spilling');
    renderBowl();
    tick();
  }

  function bake() {
    if (!state || state.baking || bakeButton.disabled) return;
    state.baking = true;
    bowlBox.classList.add('is-baking');
    setPantry(false);
    renderBowl();
    say('In the oven…');
    setTimeout(() => {
      if (!state || root.dataset.state !== 'playing') return;
      const tip = state.spills === 0 ? data.perfectTip : 0;
      state.earned += state.order.price + tip;
      floatMoney(state.order.price + tip);
      replay(bowlBox, 'is-served');
      state.served += 1;
      say(tip ? `${state.order.name} served, plus a ${money(tip)} tip for a clean bowl.` : `${state.order.name} served.`);
      state.baking = false;
      bowlBox.classList.remove('is-baking');
      setPantry(true);
      updateStats();
      nextOrder();
    }, BAKE_MS);
  }

  function emptyBowl() {
    if (!state || state.baking || !state.bowl.length) return;
    state.bowl = [];
    say('Bowl emptied.');
    renderBowl();
  }

  function setPantry(enabled) {
    for (const b of pantryButtons) b.disabled = !enabled;
    emptyButton.disabled = !enabled;
  }

  function updateStats() {
    $('earned').textContent = money(state.earned);
    $('served').textContent = state.served;
  }

  function tick() {
    const left = Math.max(0, state.endsAt - Date.now());
    $('time').textContent = Math.ceil(left / 1000);
    $('timebar').style.transform = `scaleX(${left / (data.seconds * 1000)})`;
    root.classList.toggle('is-hurry', left < 10000);
    if (left <= 0) finish();
  }

  function finish() {
    clearInterval(timer);
    state.baking = false;
    bowlBox.classList.remove('is-baking', 'is-spilling', 'is-stirring', 'is-served');
    setPantry(true);
    root.classList.remove('is-hurry');

    const best = Number(localStorage.getItem(BEST_KEY)) || 0;
    const isBest = state.earned > best;
    if (isBest) localStorage.setItem(BEST_KEY, String(state.earned));

    $('result').textContent = state.served
      ? `You served ${state.served} ${state.served === 1 ? 'bake' : 'bakes'} and earned ${money(state.earned)}.`
      : 'No bakes left the kitchen this time. Try again?';
    $('best').textContent = isBest && state.served
      ? 'A new best for this browser!'
      : best ? `Your best: ${money(best)}.` : '';
    show(over);
    over.querySelector('[data-action="start"]').focus();
  }

  let clearMessage = null;
  function say(text, isError = false) {
    const el = $('message');
    el.textContent = text;
    el.classList.toggle('is-error', isError);
    clearTimeout(clearMessage);
    if (text) clearMessage = setTimeout(() => { el.textContent = ''; }, 3500);
  }

  root.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'start') start();
    else if (action === 'bake') bake();
    else if (action === 'empty') emptyBowl();
  });

  document.addEventListener('keydown', (event) => {
    if (root.dataset.state !== 'playing' || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, select, .chat')) return;
    const n = Number(event.key);
    if (n >= 1 && n <= pantryButtons.length) {
      event.preventDefault();
      add(data.ingredients[n - 1].id);
    } else if (event.key === 'Enter' && !target?.closest('button, a')) {
      event.preventDefault();
      bake();
    }
  });

  // Enter on a focused pantry button would re-add it, so bake from there instead when the bowl is full.
  $('pantry').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !bakeButton.disabled) {
      event.preventDefault();
      bake();
    }
  });
})();
