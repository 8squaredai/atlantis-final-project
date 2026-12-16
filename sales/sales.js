/* Atlantis sales dashboard: sign in, then KPIs, two charts and the visit-request table. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const INTEREST = { 'not-sure': 'Not sure yet', '01-03': 'Open loft 01/03', '02-06': '1 bed 02/06', '04-08': '1 bed 04/08', '05-07': '2 bed 05/07', penthouse: 'Penthouse' };
  const STATUSES = ['new', 'contacted', 'booked', 'visited', 'lost'];
  let data = null;

  const api = (url, init) => fetch(url, { credentials: 'same-origin', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  // ---------- Sign in / out ----------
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
    $('#who').textContent = `Signed in as ${data.user}`;
    $('#updated').textContent = `Updated ${new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`;
    renderKpis(); renderPerDay(); renderLayouts(); renderRows();
  }

  // ---------- KPI tiles ----------
  function renderKpis() {
    const k = data.kpis, diff = k.requests7 - k.requestsPrev7;
    const tiles = [
      ['Requests, last 7 days', k.requests7, `${diff === 0 ? 'Same as' : `${Math.abs(diff)} ${diff > 0 ? 'more than' : 'fewer than'}`} the 7 days before (${k.requestsPrev7})`, diff > 0 ? 'up' : diff < 0 ? 'down' : ''],
      ['Waiting for first contact', k.waiting, k.waitingPriority ? `${k.waitingPriority} of them priority: call within 2 hours` : 'No priority request waiting', k.waitingPriority ? 'down' : ''],
      ['Priority share', k.priorityShare === null ? '–' : `${k.priorityShare}%`, 'of routed requests (rule R1)', ''],
      ['Booked or visited', k.booked, 'requests that reached a visit', ''],
      ['Residences available', k.available, `of ${k.availableOf} on floors 2–22`, ''],
    ];
    $('#kpis').innerHTML = tiles.map(([label, value, note, cls]) =>
      `<div class="kpi"><p class="kpi-label">${esc(label)}</p><p class="kpi-value">${esc(value)}</p><p class="kpi-note ${cls}">${esc(note)}</p></div>`).join('');
  }

  // ---------- Chart: requests per day (stacked bars) ----------
  function renderPerDay() {
    const days = data.perDay, W = 560, H = 220, L = 28, B = 26, T = 8, bw = (W - L) / days.length;
    const max = Math.max(1, ...days.map((d) => d.priority + d.standard + d.unrouted));
    const step = max > 8 ? Math.ceil(max / 4) : max > 4 ? 2 : 1;
    const y = (v) => T + (H - T - B) * (1 - v / max);
    let s = '';
    for (let v = 0; v <= max; v += step) s += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(20,26,43,.08)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    days.forEach((d, i) => {
      const x = L + i * bw + 2, w = bw - 4;
      let base = 0;
      [['priority', 'var(--priority)'], ['standard', 'var(--standard)'], ['unrouted', 'var(--unrouted)']].forEach(([key, color]) => {
        const v = d[key]; if (!v) return;
        s += `<rect x="${x}" y="${y(base + v)}" width="${w}" height="${y(base) - y(base + v)}" fill="${color}"><title>${d.day}: ${v} ${key}</title></rect>`;
        base += v;
      });
      if (i % 7 === 0 || i === days.length - 1) s += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${new Date(d.day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</text>`;
    });
    $('#perDay').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visit requests per day over the last 28 days">${s}</svg>`;
    $('#dayLegend').innerHTML = '<span><i style="background:var(--priority)"></i>Priority (R1)</span><span><i style="background:var(--standard)"></i>Standard (R2)</span><span><i style="background:var(--unrouted)"></i>Not routed</span>';
  }

  // ---------- Chart: demand vs availability per layout ----------
  function renderLayouts() {
    const rows = data.availability, W = 560, rowH = 46, L = 140, R = 40, H = rows.length * rowH + 30;
    const max = Math.max(1, ...rows.map((r) => Math.max(r.requests, r.available ?? 0)));
    const x = (v) => L + (W - L - R) * (v / max);
    let s = `<g transform="translate(${L},6)"><rect width="10" height="10" fill="var(--demand)"/><text x="16" y="9">Requests</text><rect x="100" width="10" height="10" fill="var(--open)"/><text x="116" y="9">Available</text></g>`;
    rows.forEach((r, i) => {
      const top = 28 + i * rowH;
      s += `<text x="${L - 10}" y="${top + 17}" text-anchor="end" class="value">${esc(r.label)}</text>`;
      s += `<rect x="${L}" y="${top}" width="${Math.max(1, x(r.requests) - L)}" height="14" fill="var(--demand)"><title>${r.requests} requests</title></rect><text x="${x(r.requests) + 6}" y="${top + 11}">${r.requests}</text>`;
      if (r.available === null) s += `<text x="${L}" y="${top + 31}">By private appointment (${r.total} residences)</text>`;
      else s += `<rect x="${L}" y="${top + 18}" width="${Math.max(1, x(r.available) - L)}" height="14" fill="var(--open)"><title>${r.available} of ${r.total} available</title></rect><text x="${x(r.available) + 6}" y="${top + 29}">${r.available} of ${r.total}</text>`;
    });
    $('#layouts').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Requests and available residences per layout">${s}</svg>`;
  }

  // ---------- Table ----------
  function renderRows() {
    const route = $('#fRoute').value, status = $('#fStatus').value;
    const list = data.requests.filter((r) => (!route || r.route === route) && (!status || r.status === status));
    $('#rows').innerHTML = list.length ? list.map((r) => `
      <tr>
        <td class="num">${r.id}</td>
        <td>${esc(new Date(r.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}<span class="sub">${esc(new Date(r.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))}</span></td>
        <td>${esc(r.name)}<span class="sub">${esc(r.email)}${r.phone ? ' · ' + esc(r.phone) : ''}</span></td>
        <td>${esc(INTEREST[r.interest] || r.interest || '–')}${r.unit_id ? `<span class="sub">Residence ${esc(r.unit_id)}</span>` : ''}</td>
        <td>${esc(r.preferred_day || '–')}</td>
        <td>${r.route ? `<span class="badge ${r.route}">${r.route === 'priority' ? 'Priority' : 'Standard'}</span><span class="sub">${esc(r.assigned_to || '')}</span>` : '<span class="badge none">Not routed</span>'}</td>
        <td class="why">${esc(r.agent_reason || '–')}</td>
        <td><select data-id="${r.id}" class="status-${esc(r.status)}" aria-label="Status of request ${r.id}">${STATUSES.map((s) => `<option${s === r.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
      </tr>`).join('') : '<tr><td colspan="8" class="empty">No requests match these filters.</td></tr>';
    const samples = data.requests.filter((r) => r.source === 'sample').length;
    $('#sampleNote').textContent = samples ? `${samples} of these requests are sample data for the demo (names "Sample visitor …").` : '';
  }
  $('#fRoute').addEventListener('change', renderRows);
  $('#fStatus').addEventListener('change', renderRows);

  // Status change → saved in Supabase through /api/sales.
  $('#rows').addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-id]'); if (!sel) return;
    const id = Number(sel.dataset.id), row = data.requests.find((r) => r.id === id), before = row.status;
    sel.classList.add('saving'); sel.disabled = true;
    const r = await api('/api/sales', { method: 'PATCH', body: JSON.stringify({ id, status: sel.value }) });
    sel.classList.remove('saving'); sel.disabled = false;
    if (r.status === 401) return showLogin('Your session ended. Please sign in again.');
    if (r.status !== 200) { sel.value = before; alert(r.body.error || 'Could not save the status.'); return; }
    row.status = r.body.status;
    sel.className = `status-${row.status}`;
    const k = data.kpis;
    k.waiting = data.requests.filter((x) => x.status === 'new').length;
    k.waitingPriority = data.requests.filter((x) => x.status === 'new' && x.route === 'priority').length;
    k.booked = data.requests.filter((x) => x.status === 'booked' || x.status === 'visited').length;
    renderKpis();
  });

  load();
})();
