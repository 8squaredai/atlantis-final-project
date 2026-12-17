/* Atlantis sales dashboard: call queue, pipeline, weekly requests, sell-out ranking, request list. */
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const INTEREST = { 'not-sure': 'Not sure yet', '01-03': 'Open loft', '02-06': '1-bed N/S', '04-08': '1-bed E/W', '05-07': '2-bed corner', penthouse: 'Penthouse' };
  const STATUSES = ['new', 'contacted', 'booked', 'visited', 'lost'];
  const STATUS_LABEL = { new: 'New', contacted: 'Contacted', booked: 'Booked', visited: 'Visited', lost: 'Lost' };
  const STATUS_COLOR = { new: 'var(--s-new)', contacted: 'var(--s-contacted)', booked: 'var(--s-booked)', visited: 'var(--s-visited)', lost: 'var(--s-lost)' };
  const ON_DARK = { booked: true, visited: true };
  const PROMISE_MS = 2 * 3600 * 1000;
  let data = null, tab = 'open';

  const api = (url, init) => fetch(url, { credentials: 'same-origin', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  // ---------- time helpers ----------
  const fmtDur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); if (m < 60) return `${m} min`; const h = Math.floor(m / 60); return m % 60 && h < 10 ? `${h} h ${m % 60} min` : h < 48 ? `${h} h` : `${Math.round(h / 24)} days`; };
  const ago = (iso) => { const ms = Date.now() - Date.parse(iso); return ms < 60000 ? 'just now' : `${fmtDur(ms)} ago`; };
  const shortDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const received = (iso) => (Date.now() - Date.parse(iso) < 36 * 3600 * 1000 ? ago(iso) : shortDate(iso));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // ---------- sign in / out ----------
  function showLogin(msg) { $('#app').hidden = true; $('#login').hidden = false; $('#loginMsg').textContent = msg || ''; $('#loginForm [name=username]').focus(); }
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), btn = e.target.querySelector('button');
    btn.disabled = true; $('#loginMsg').textContent = '';
    const r = await api('/api/sales-login', { method: 'POST', body: JSON.stringify({ username: f.get('username'), password: f.get('password') }) });
    btn.disabled = false;
    if (r.status !== 200) { $('#loginMsg').textContent = r.body.error || 'Sign-in failed.'; return; }
    e.target.reset();
    load();
  });
  $('#logout').addEventListener('click', async () => { await api('/api/sales-login', { method: 'DELETE' }); showLogin('Signed out.'); });

  async function load() {
    const r = await api('/api/sales');
    if (r.status === 401) return showLogin();
    if (r.status !== 200) return showLogin(r.body.error || 'Could not load the dashboard.');
    data = r.body;
    $('#login').hidden = true; $('#app').hidden = false;
    $('#who').textContent = data.user;
    $('#updated').textContent = `Updated ${new Date(data.now).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`;
    renderAll();
    loadAI();
  }
  function renderAll() { renderIntro(); renderQueue(); renderPipeline(); renderWeeks(); renderSellout(); renderRows(); }

  // ---------- intro sentence ----------
  function renderIntro() {
    const q = data.queue, waiting = data.requests.filter((r) => r.status === 'new').length;
    const over = q.filter((r) => Date.now() - Date.parse(r.created_at) > PROMISE_MS).length;
    let s;
    if (!waiting) s = 'Every visit request has been answered. Nothing is waiting.';
    else if (!q.length) s = `<strong>${plural(waiting, 'request is', 'requests are')}</strong> waiting for a first contact. None of them is priority.`;
    else s = `<strong>${plural(q.length, 'priority visitor', 'priority visitors')}</strong> ${q.length === 1 ? 'is' : 'are'} waiting for a call${over ? `, <strong>${over} past the 2-hour promise</strong>` : ''}. ${waiting - q.length ? `${plural(waiting - q.length, 'more request waits', 'more requests wait')} for an email.` : ''}`;
    $('#lede').innerHTML = s;
  }

  // ---------- call queue ----------
  function renderQueue() {
    const q = data.queue;
    $('#queue').innerHTML = q.length ? q.map((r) => {
      const left = PROMISE_MS - (Date.now() - Date.parse(r.created_at)), over = left < 0;
      const meta = [INTEREST[r.interest] || r.interest, r.unit_id ? `residence ${r.unit_id}` : null, r.preferred_day ? `prefers ${r.preferred_day}` : null].filter(Boolean).join(' · ');
      return `<li class="q-item">
        <div class="q-time"><span class="q-due${over ? ' over' : ''}">${over ? `Overdue ${fmtDur(-left)}` : `${fmtDur(left)} left`}</span><span class="q-ago">Asked ${ago(r.created_at)}</span></div>
        <div class="q-who"><span class="q-name">${esc(r.name)}</span> · <a class="q-phone" href="tel:${esc(String(r.phone || '').replace(/[^\d+]/g, ''))}">${esc(r.phone || 'no phone')}</a><p class="q-meta">${esc(meta)}</p></div>
        <button type="button" class="q-done" data-contacted="${r.id}">Mark contacted</button>
      </li>`;
    }).join('') : '<li class="q-empty">Nobody is waiting for a call. New priority requests appear here.</li>';
  }
  $('#queue').addEventListener('click', (e) => {
    const b = e.target.closest('[data-contacted]'); if (!b) return;
    setStatus(Number(b.dataset.contacted), 'contacted', b);
  });

  // ---------- hero + pipeline (tall segmented bar) ----------
  function renderPipeline() {
    const p = data.pipeline, total = p.reduce((s, x) => s + x.count, 0) || 1;
    const waiting = p.find((x) => x.status === 'new').count;
    $('#heroValue').textContent = waiting.toLocaleString('en-US');
    $('#heroNote').textContent = data.queue.length ? `${data.queue.length} of them priority (call), ${waiting - data.queue.length} standard (email)` : 'none of them priority';
    const reached = p.filter((x) => x.status === 'booked' || x.status === 'visited').reduce((s, x) => s + x.count, 0);
    const closed = total - p.find((x) => x.status === 'new').count - p.find((x) => x.status === 'contacted').count;
    $('#pipeNote').textContent = `${reached} of ${total} requests reached a booked or completed visit${closed ? ` (${Math.round((reached / closed) * 100)}% of those already decided)` : ''}.`;
    const bar = $('#segbar');
    bar.setAttribute('aria-label', p.map((x) => `${STATUS_LABEL[x.status]}: ${x.count}`).join(', '));
    bar.innerHTML = p.filter((x) => x.count > 0).map((x) => {
      const share = Math.round((x.count / total) * 100);
      return `<div class="seg ${ON_DARK[x.status] ? 'on-dark' : 'on-light'}" style="flex:${x.count} 1 0;background:${STATUS_COLOR[x.status]}" tabindex="0" data-tip="${STATUS_LABEL[x.status]}: ${x.count} requests (${share}%)" aria-label="${STATUS_LABEL[x.status]} ${x.count}"><span class="seg-label">${x.count}</span></div>`;
    }).join('');
    // Print a number only where it fits inside its block.
    bar.querySelectorAll('.seg').forEach((s) => { const l = $('.seg-label', s); if (l.offsetWidth + 14 > s.offsetWidth) l.classList.add('hide'); });
    $('#pipeLegend').innerHTML = p.map((x) => `<li><i style="background:${STATUS_COLOR[x.status]}"></i>${STATUS_LABEL[x.status]}</li>`).join('');
    $('#pipeTable').innerHTML = `<tr><th>Stage</th><th>Requests</th><th>Share</th></tr>` + p.map((x) => `<tr><td>${STATUS_LABEL[x.status]}</td><td>${x.count}</td><td>${Math.round((x.count / total) * 100)}%</td></tr>`).join('');
  }

  // ---------- requests per week (columns) ----------
  function renderWeeks() {
    const w = data.weeks, cur = w[w.length - 1], avg = data.kpis.avgPrevWeek;
    const diff = Math.round(((cur.total - avg) / (avg || 1)) * 100);
    $('#weekNote').textContent = `This week ${cur.total} requests, ${diff === 0 ? 'the same as' : `${Math.abs(diff)}% ${diff > 0 ? 'above' : 'below'}`} the average of the 7 weeks before (${avg}).`;
    const W = 520, H = 230, L = 30, R = 8, T = 18, B = 30, plotW = W - L - R, band = plotW / w.length, bw = Math.min(24, band * 0.5);
    const max = Math.max(...w.map((x) => x.total), avg) * 1.15 || 1;
    const step = max > 40 ? 20 : max > 20 ? 10 : 5;
    const y = (v) => T + (H - T - B) * (1 - v / max);
    let s = '';
    for (let v = 0; v <= max; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    w.forEach((x, i) => {
      const cx = L + band * i + band / 2, top = y(x.total), base = y(0), r = Math.min(4, base - top);
      const path = x.total ? `M${cx - bw / 2},${base} V${top + r} Q${cx - bw / 2},${top} ${cx - bw / 2 + r},${top} H${cx + bw / 2 - r} Q${cx + bw / 2},${top} ${cx + bw / 2},${top + r} V${base} Z` : '';
      const tip = `${shortDate(x.start + 'T12:00:00Z')} – ${shortDate(x.end + 'T12:00:00Z')}: ${x.total} requests, ${x.priority} priority`;
      s += `<rect class="hit" x="${L + band * i}" y="${T}" width="${band}" height="${H - T - B}" tabindex="0" data-tip="${tip}" aria-label="${tip}"/>`;
      s += `<path class="mark" d="${path}" fill="${x.current ? 'var(--bar-now)' : 'var(--bar-past)'}"/>`;
      if (x.current) s += `<text class="ink" x="${cx}" y="${top - 6}" text-anchor="middle">${x.total}</text>`;
      s += `<text x="${cx}" y="${H - 10}" text-anchor="middle">${x.current ? 'This week' : shortDate(x.start + 'T12:00:00Z')}</text>`;
    });
    // 7-week average as a reference line (name and number at its end).
    s += `<line x1="${L}" x2="${W - R}" y1="${y(avg)}" y2="${y(avg)}" stroke="var(--ink-2)" stroke-width="1.5" stroke-dasharray="6 4" pointer-events="none"/>`;
    s += `<text x="${L + 4}" y="${y(avg) - 6}">7-week average ${avg}</text>`;
    $('#weekChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visit requests per week, last 8 weeks">${s}</svg>`;
    $('#weekTable').innerHTML = `<tr><th>Week</th><th>Requests</th><th>Priority</th></tr>` + w.map((x) => `<tr><td>${shortDate(x.start + 'T12:00:00Z')} – ${shortDate(x.end + 'T12:00:00Z')}</td><td>${x.total}</td><td>${x.priority}</td></tr>`).join('');
  }

  // ---------- what sells out first (horizontal bars, sorted) ----------
  function renderSellout() {
    const rows = data.sellout.filter((r) => r.ratio !== null), top = rows[0];
    const sold = data.sellout.filter((r) => r.ratio === null);
    $('#selloutNote').innerHTML = top
      ? `<strong>${esc(top.label.replace(/ \(.*\)/, ''))}</strong> get ${top.ratio} requests for every residence still available — the likeliest to sell out first.`
      : 'No layout has residences left.';
    const W = 520, rowH = 50, L = 0, R = 46, H = rows.length * rowH + 4;
    const max = Math.max(...rows.map((r) => r.ratio), 0.1);
    const x = (v) => L + (W - L - R) * (v / max);
    let s = '';
    rows.forEach((r, i) => {
      const t = i * rowH, bx = x(r.ratio), rr = Math.min(4, bx - L);
      const tip = `${r.label}: ${r.requests} requests in 8 weeks, ${r.available} residences available`;
      s += `<text class="${i === 0 ? 'ink' : ''}" x="${L}" y="${t + 14}" style="fill:var(--ink)">${esc(r.label)}</text>`;
      s += `<rect class="hit" x="${L}" y="${t}" width="${W}" height="${rowH - 6}" tabindex="0" data-tip="${tip}" aria-label="${tip}"/>`;
      s += `<path class="mark" d="M${L},${t + 22} H${bx - rr} Q${bx},${t + 22} ${bx},${t + 22 + rr} V${t + 38 - rr} Q${bx},${t + 38} ${bx - rr},${t + 38} H${L} Z" fill="${i === 0 ? 'var(--bar-now)' : 'var(--bar-past)'}"/>`;
      s += `<text class="ink" x="${bx + 8}" y="${t + 34}">${r.ratio}</text>`;
    });
    $('#selloutChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Requests per available residence, by layout">${s}</svg>`;
    const ph = data.penthouse;
    $('#penthouseNote').textContent = `Requests per available residence, last 8 weeks. Penthouse floors (${ph.residences} residences) are sold by appointment: ${ph.requests} requests.${sold.length ? ` Sold out: ${sold.map((r) => r.label).join(', ')}.` : ''}`;
    $('#selloutTable').innerHTML = `<tr><th>Layout</th><th>Requests (8 weeks)</th><th>Available</th><th>Requests per residence</th></tr>` + data.sellout.map((r) => `<tr><td>${esc(r.label)}</td><td>${r.requests}</td><td>${r.available}</td><td>${r.ratio ?? 'sold out'}</td></tr>`).join('');
  }

  // ---------- request list ----------
  const TABS = { open: ['new', 'contacted'], won: ['booked', 'visited'], lost: ['lost'], all: STATUSES };
  function renderRows() {
    const list = data.requests.filter((r) => TABS[tab].includes(r.status));
    $('#rows').innerHTML = list.length ? list.map((r) => `
      <tr class="row" data-id="${r.id}" tabindex="0" aria-expanded="false">
        <td class="when">${esc(received(r.created_at))}</td>
        <td>${esc(r.name)}${r.phone ? `<span class="phone">${esc(r.phone)}</span>` : ''}</td>
        <td>${esc(INTEREST[r.interest] || r.interest || '–')}${r.unit_id ? `<span class="unit">${esc(r.unit_id)}</span>` : ''}</td>
        <td>${r.route === 'priority' ? '<span class="route-p">Priority</span>' : r.route ? '<span class="route-s">Standard</span>' : '<span class="route-s">Not routed</span>'}</td>
        <td><span class="status"><i style="background:${STATUS_COLOR[r.status]}"></i><select data-id="${r.id}" aria-label="Status of ${esc(r.name)}">${STATUSES.map((s) => `<option value="${s}"${s === r.status ? ' selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select></span></td>
      </tr>`).join('') : '<tr><td colspan="5" class="empty">No requests here.</td></tr>';
    const samples = data.requests.filter((r) => r.source === 'sample').length;
    $('#tableNote').textContent = `${plural(list.length, 'request', 'requests')}. Click a row for details.${samples ? ` ${samples} of all requests are sample data for the demo.` : ''}`;
  }
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    tab = b.dataset.tab;
    document.querySelectorAll('#tabs [data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderRows();
  });
  function toggleDetail(tr) {
    const next = tr.nextElementSibling;
    if (next && next.classList.contains('detail')) { next.remove(); tr.classList.remove('open'); tr.setAttribute('aria-expanded', 'false'); return; }
    const r = data.requests.find((x) => x.id === Number(tr.dataset.id)); if (!r) return;
    const d = document.createElement('tr');
    d.className = 'detail';
    d.innerHTML = `<td colspan="5"><dl>
      <dt>Request</dt><dd>#${r.id} · ${esc(new Date(r.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }))}</dd>
      <dt>Email</dt><dd>${esc(r.email)}</dd>
      <dt>Preferred day</dt><dd>${esc(r.preferred_day || '–')}</dd>
      <dt>Handled by</dt><dd>${esc(r.assigned_to || 'Not routed yet')}</dd>
      <dt>Agent's reason</dt><dd>${esc(r.agent_reason || '–')}</dd>
      <dt>Promised to visitor</dt><dd>${esc(r.next_step || '–')}</dd>
    </dl></td>`;
    tr.after(d); tr.classList.add('open'); tr.setAttribute('aria-expanded', 'true');
  }
  $('#rows').addEventListener('click', (e) => { if (e.target.closest('select')) return; const tr = e.target.closest('tr.row'); if (tr) toggleDetail(tr); });
  $('#rows').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.row')) { e.preventDefault(); toggleDetail(e.target); } });
  $('#rows').addEventListener('change', (e) => { const sel = e.target.closest('select[data-id]'); if (sel) setStatus(Number(sel.dataset.id), sel.value, sel); });

  // ---------- save a status change, then redraw what depends on it ----------
  async function setStatus(id, status, el) {
    const row = data.requests.find((r) => r.id === id); if (!row) return;
    const before = row.status; el.disabled = true;
    const r = await api('/api/sales', { method: 'PATCH', body: JSON.stringify({ id, status }) });
    el.disabled = false;
    if (r.status === 401) return showLogin('Your session ended. Please sign in again.');
    if (r.status !== 200) { if (el.tagName === 'SELECT') el.value = before; alert(r.body.error || 'Could not save the status.'); return; }
    row.status = r.body.status;
    data.queue = data.queue.filter((q) => !(q.id === id && row.status !== 'new'));
    data.pipeline = STATUSES.map((s) => ({ status: s, count: data.requests.filter((x) => x.status === s).length }));
    renderIntro(); renderQueue(); renderPipeline(); renderRows();
  }

  // ---------- tooltip for every mark with data-tip ----------
  const tip = $('#tip');
  const showTip = (el, x, y) => { tip.textContent = el.dataset.tip; tip.hidden = false; const w = tip.offsetWidth; tip.style.left = `${Math.min(x + 14, innerWidth - w - 8)}px`; tip.style.top = `${y + 14}px`; };
  document.addEventListener('mousemove', (e) => { const el = e.target.closest('[data-tip]'); if (el) showTip(el, e.clientX, e.clientY); else tip.hidden = true; });
  document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) { const b = el.getBoundingClientRect(); showTip(el, b.left + b.width / 2, b.top); } });
  document.addEventListener('focusout', () => { tip.hidden = true; });

  // ---------- Explain with AI ----------
  $('#explainBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget, out = $('#explainOut');
    btn.disabled = true; btn.textContent = 'Explaining…'; out.className = 'ai-out'; out.textContent = '';
    const r = await api('/api/sales-explain', { method: 'POST', body: '{}' });
    btn.disabled = false; btn.textContent = 'Explain again';
    if (r.status === 401) return showLogin();
    if (r.status !== 200) { out.className = 'ai-out error'; out.textContent = r.body.error || 'Could not get an explanation.'; return; }
    out.innerHTML = r.body.explanation.split(/(?<=[.!?])\s+(?=(?:Hypothesis|Check):)/).map((t) => `<p>${esc(t)}</p>`).join('')
      + '<p class="muted small">AI-written from the figures above. Check it against the charts before acting on it.</p>';
  });

  // ---------- AI proposes, you approve ----------
  const ACTION_LABEL = { email: 'Email to the sales manager', trello: 'Trello card for the sales team' };
  const CHANNEL = {
    email: { title: 'Subject', body: 'Email text', approve: 'Approve &amp; send email' },
    trello: { title: 'Card title', body: 'Card description', approve: 'Approve &amp; create card' },
  };
  const RESULT_LABEL = { approved: 'Approved and sent', rejected: 'Rejected', failed: 'Approved, but sending failed' };
  let labKey = ''; // kept only in this page's memory, never stored

  async function loadAI() {
    const r = await api('/api/sales-propose');
    if (r.status === 200) renderAI(r.body);
    else $('#proposal').innerHTML = `<p class="ai-msg error">${esc(r.body.error || 'Could not load AI suggestions.')}</p>`;
  }

  function renderAI({ signals = [], pending, history = [], message, error }) {
    const box = $('#proposal');
    const note = error || message ? `<p class="ai-msg ${error ? 'error' : ''}">${esc(error || message)}</p>` : '';
    if (pending && pending.status === 'pending') {
      const chosen = pending.signals?.chosen;
      box.innerHTML = `${note}
        <form class="proposal" id="proposalForm" data-id="${pending.id}">
          <p class="prop-kind"><span class="muted small">Proposal #${pending.id} · ${esc(ago(pending.created_at))} · AI suggests: ${esc(ACTION_LABEL[pending.action])}</span></p>
          <fieldset class="channel"><legend>Send as</legend>
            ${['trello', 'email'].map((a) => `<label><input type="radio" name="action" value="${a}"${a === pending.action ? ' checked' : ''}> ${a === 'email' ? 'Email to the sales manager' : 'Trello card'}</label>`).join('')}
          </fieldset>
          ${chosen ? `<p class="small"><strong>Rule triggered:</strong> ${esc(chosen.rule)}</p>` : ''}
          <p class="small"><strong>Why this action:</strong> ${esc(pending.why)}</p>
          <label><span id="titleLabel">${CHANNEL[pending.action].title}</span><input name="title" maxlength="200" value="${esc(pending.title)}" required></label>
          <label><span id="bodyLabel">${CHANNEL[pending.action].body}</span><textarea name="body" rows="8" maxlength="4000" required>${esc(pending.body)}</textarea></label>
          <p class="muted small">You can edit the draft before approving. The final text records who approved it.</p>
          <label>Lab access key <span class="muted">(needed to send; not stored)</span><input name="key" type="password" autocomplete="off" spellcheck="false" value="${esc(labKey)}"></label>
          <div class="prop-actions">
            <button class="btn" type="submit" data-decision="approved" id="approveBtn">${CHANNEL[pending.action].approve}</button>
            <button class="btn btn-quiet" type="submit" data-decision="rejected">Reject</button>
          </div>
          <p class="ai-msg" id="decideMsg" role="status"></p>
        </form>`;
    } else if (pending && pending.status === 'sending') {
      box.innerHTML = `${note}<p class="ai-msg">Proposal #${pending.id} is being sent right now. Reload in a moment.</p>`;
    } else if (signals.length) {
      box.innerHTML = `${note}
        <p class="small"><strong>${plural(signals.length, 'rule is', 'rules are')} triggered:</strong></p>
        <ul class="signals">${signals.map((s) => `<li>${esc(s.rule)}</li>`).join('')}</ul>
        <button class="btn" type="button" id="proposeBtn">Ask AI for a suggestion</button>`;
    } else {
      box.innerHTML = `${note}<p class="ai-msg">No rule is triggered right now, so there is nothing to act on.</p>`;
    }
    $('#history').innerHTML = history.length ? history.map((h) => `
      <li><span class="tag tag-${h.sent_action || h.action}">${esc((h.sent_action || h.action) === 'email' ? 'Email' : 'Trello')}</span>
        <strong>${esc(RESULT_LABEL[h.status] || h.status)}</strong> by ${esc(h.decided_by || '–')}, ${esc(h.decided_at ? received(h.decided_at) : '')}${h.edited ? ' · edited' : ''}${h.sent_action && h.sent_action !== h.action ? ' · channel switched' : ''}<br>
        <span class="muted small">#${h.id} · ${esc(h.sent_title || h.title)}</span></li>`).join('') : '<li class="muted small">No decisions yet.</li>';
  }

  $('#proposal').addEventListener('click', async (e) => {
    if (e.target.id !== 'proposeBtn') return;
    const btn = e.target; btn.disabled = true; btn.textContent = 'Claude is drafting…';
    const r = await api('/api/sales-propose', { method: 'POST', body: '{}' });
    if (r.status === 401) return showLogin();
    renderAI(r.status === 201 || r.status === 200 || r.status === 409 ? r.body : { ...r.body, signals: [], error: r.body.error || 'Could not get a suggestion.' });
  });

  $('#proposal').addEventListener('change', (e) => {
    if (e.target.name !== 'action') return;
    const c = CHANNEL[e.target.value];
    $('#titleLabel').textContent = c.title; $('#bodyLabel').textContent = c.body; $('#approveBtn').innerHTML = c.approve;
  });

  $('#proposal').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target, decision = e.submitter?.dataset.decision;
    if (!decision) return;
    const f = new FormData(form), msg = $('#decideMsg');
    labKey = String(f.get('key') || '');
    if (decision === 'approved' && labKey.trim().length < 32) { msg.className = 'ai-msg error'; msg.textContent = 'Enter your lab access key to approve.'; return; }
    form.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    msg.className = 'ai-msg'; msg.textContent = decision === 'approved' ? 'Sending through the Action Lab…' : 'Recording the rejection…';
    const r = await api('/api/sales-decide', { method: 'POST', body: JSON.stringify({ id: Number(form.dataset.id), decision, accessKey: decision === 'approved' ? labKey : undefined, action: f.get('action'), title: f.get('title'), body: f.get('body') }) });
    if (r.status === 401 && !r.body.error?.startsWith('Access key')) return showLogin();
    if (r.status === 200) { await loadAI(); const done = document.createElement('p'); done.className = 'ai-msg ok'; done.textContent = r.body.message + (r.body.result?.url ? ` ${r.body.result.url}` : ''); $('#proposal').prepend(done); return; }
    form.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    msg.className = 'ai-msg error'; msg.textContent = r.body.error || r.body.message || 'That did not work.';
    if (r.status === 409 || r.body.state === 'failed') loadAI();
  });

  load();
})();
