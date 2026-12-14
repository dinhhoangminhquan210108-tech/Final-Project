// Chat with the bakery's assistant. The conversation is kept for this
// browser tab only (sessionStorage) and sent to /api/chat with each message.
(() => {
  const root = document.querySelector('[data-chat]');
  if (!root) return;

  const toggle = root.querySelector('[data-chat-toggle]');
  const panel = root.querySelector('[data-chat-panel]');
  const closeBtn = root.querySelector('[data-chat-close]');
  const log = root.querySelector('[data-chat-log]');
  const form = root.querySelector('[data-chat-form]');
  const input = root.querySelector('[data-chat-input]');
  const sendBtn = root.querySelector('[data-chat-send]');

  const STORE_KEY = 'cb-chat';
  let history = load();
  let busy = false;

  history.forEach((m) => addMessage(m.role, m.content));

  function load() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE_KEY));
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  function save() {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(history.slice(-40)));
    } catch {
      /* storage full or blocked: the chat still works for this page */
    }
  }

  function addMessage(role, text, extraClass) {
    const p = document.createElement('p');
    p.className = `chat__msg chat__msg--${role}${extraClass ? ` ${extraClass}` : ''}`;
    p.textContent = text;
    log.appendChild(p);
    log.scrollTop = log.scrollHeight;
    return p;
  }

  function open() {
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    root.classList.add('is-open');
    log.scrollTop = log.scrollHeight;
    input.focus();
  }

  function close() {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    root.classList.remove('is-open');
    toggle.focus();
  }

  toggle.addEventListener('click', () => (panel.hidden ? open() : close()));
  closeBtn.addEventListener('click', close);
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) close();
  });

  // Enter sends; Shift+Enter starts a new line.
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || busy) return;

    busy = true;
    sendBtn.disabled = true;
    input.value = '';
    addMessage('user', text);
    history.push({ role: 'user', content: text });

    const bubble = addMessage('assistant', '', 'is-typing');
    bubble.setAttribute('aria-busy', 'true');
    let reply = '';
    let error = null;

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        error = data.error || 'Sorry, something went wrong. Please try again.';
      } else {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split('\n');
          buffer = lines.pop();
          for (const line of lines) {
            if (!line) continue;
            const msg = JSON.parse(line);
            if (msg.text) {
              reply += msg.text;
              bubble.classList.remove('is-typing');
              bubble.textContent = reply;
              log.scrollTop = log.scrollHeight;
            }
            if (msg.error) error = msg.error;
          }
        }
      }
    } catch {
      error = 'Could not reach the bakery. Check your connection and try again.';
    }

    bubble.removeAttribute('aria-busy');
    bubble.classList.remove('is-typing');

    if (!reply) {
      error = error || 'Sorry, something went wrong. Please try again.';
      // Take the question back out, so it can be asked again.
      history.pop();
      bubble.remove();
      addMessage('assistant', error, 'chat__msg--error');
      input.value = text;
    } else {
      if (error) bubble.textContent = `${reply}\n\n${error}`;
      history.push({ role: 'assistant', content: reply.slice(0, 4000) });
    }

    save();
    busy = false;
    sendBtn.disabled = false;
    input.focus();
  });
})();
