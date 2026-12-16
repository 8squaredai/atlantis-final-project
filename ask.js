/* Ask Atlantis: visitor chat. Sends the last few messages to /api/ask (the key stays on the server). */
(() => {
  'use strict';
  const SUGGESTIONS = ['Which 2-bedroom residences are available?', 'What comes with every residence?', 'When can I visit the model residences?'];
  const history = []; // { role: 'user' | 'assistant', content }
  let sending = false;
  let offer = null; // { floor, unit } the last answer offered to show
  const YES = /^(yes|yeah|yep|sure|ok(ay)?|please|show( me)?( it)?|s[ií]|claro|vale|ja|oui)[\s!.,]*(please|por favor)?[\s!.]*$/i;

  const btn = document.createElement('button');
  btn.className = 'ask-fab';
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'askPanel');
  btn.innerHTML = '<span aria-hidden="true">✦</span> Ask Atlantis';

  const panel = document.createElement('section');
  panel.className = 'ask-panel';
  panel.id = 'askPanel';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Ask Atlantis');
  panel.innerHTML = `
    <header class="ask-head">
      <div><p class="ask-title">Ask Atlantis</p><p class="ask-sub">Layouts, availability, offers, visits</p></div>
      <button type="button" class="ask-close" aria-label="Close chat">×</button>
    </header>
    <div class="ask-log" role="log" aria-live="polite">
      <p class="ask-msg bot">Hello! Ask me about the residences, what is available, the current offer or how to visit.</p>
      <div class="ask-chips"></div>
    </div>
    <form class="ask-form">
      <label class="sr-only" for="askInput">Your question</label>
      <input id="askInput" maxlength="500" autocomplete="off" placeholder="Type your question…">
      <button type="submit">Send</button>
    </form>
    <p class="ask-note">AI answers can be wrong. Prices and availability are confirmed by the sales team.</p>`;

  document.body.append(btn, panel);
  const log = panel.querySelector('.ask-log'), chips = panel.querySelector('.ask-chips');
  const form = panel.querySelector('.ask-form'), input = panel.querySelector('#askInput'), send = form.querySelector('button');

  SUGGESTIONS.forEach((q) => {
    const c = document.createElement('button');
    c.type = 'button'; c.className = 'ask-chip'; c.textContent = q;
    c.addEventListener('click', () => ask(q));
    chips.appendChild(c);
  });

  function open(state) {
    panel.hidden = !state;
    btn.setAttribute('aria-expanded', String(state));
    btn.classList.toggle('is-open', state);
    if (state) input.focus();
  }
  btn.addEventListener('click', () => open(panel.hidden));
  panel.querySelector('.ask-close').addEventListener('click', () => { open(false); btn.focus(); });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { open(false); btn.focus(); } });

  function add(role, text) {
    const p = document.createElement('p');
    p.className = `ask-msg ${role}`;
    p.textContent = text; // never inject HTML from answers
    log.appendChild(p);
    log.scrollTop = log.scrollHeight;
    return p;
  }

  // Close the chat and let the site fly to the floor and focus the residence.
  function go(show) {
    if (!window.AtlantisNav || !window.AtlantisNav.showResidence(show.floor, show.unit)) {
      add('bot error', 'That residence can\'t be shown right now. Please choose a floor on the tower.');
      return;
    }
    offer = null;
    open(false);
  }

  function addShowButton(show) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ask-show';
    b.textContent = `Show residence ${show.unit} on floor ${show.floor} →`;
    b.addEventListener('click', () => go(show));
    log.appendChild(b);
    log.scrollTop = log.scrollHeight;
  }

  async function ask(question) {
    question = question.trim();
    if (!question || sending) return;
    chips.remove();
    // "Yes" to an offer: no need to ask the server again.
    if (offer && YES.test(question)) { add('user', question); go(offer); return; }
    sending = true; send.disabled = true;
    add('user', question);
    history.push({ role: 'user', content: question });
    const wait = add('bot pending', 'Thinking…');
    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history.slice(-4) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.answer) throw new Error(data.error || 'The assistant is unavailable right now. Please try again.');
      wait.className = 'ask-msg bot'; wait.textContent = data.answer;
      history.push({ role: 'assistant', content: data.answer });
      offer = data.show && data.show.floor && data.show.unit ? data.show : null;
      if (offer) addShowButton(offer);
    } catch (err) {
      history.pop(); // keep the history valid for the next question
      wait.className = 'ask-msg bot error'; wait.textContent = err.message;
    } finally {
      sending = false; send.disabled = false; input.focus();
      log.scrollTop = log.scrollHeight;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); const q = input.value; input.value = ''; ask(q); });
})();
