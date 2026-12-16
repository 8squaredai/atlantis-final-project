/* Atlantis concept demo: tower → floor → residence → inside. */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Videos: 1440p by default; the 4K versions ("-4k.mp4") only on large, high-resolution screens.
  // The HTML only carries data-src, so each video is fetched once, in the chosen quality.
  const HQ_VIDEO = Math.max(innerWidth, innerHeight) * (window.devicePixelRatio || 1) >= 2600 && innerWidth >= 1200;
  document.querySelectorAll('video[data-src]').forEach((v) => {
    const s = v.dataset.src;
    v.src = HQ_VIDEO ? s.replace(/\.mp4$/, '-4k.mp4') : s;
  });

  // ---------- Data ----------
  // Floor geometry, measured on the start image (1672×941 frame): floor 1 bottom at y=800, 24 floors of 31.04 px.
  const FRAME_H = 941, FLOOR_BOTTOM = 800, FLOOR_H = 31.04, FLOORS = 24;
  // Floor boundaries from the supplied lighting prototype, in its 1648 × 928 frame.
  const HOVER_EDGES = [56, 92, 124, 156, 187, 217, 247, 277, 307, 337, 366, 394, 422, 450, 478, 519, 548, 577, 607, 634, 658, 682, 706, 730, 754];
  // Last frames of the two push-in clips (1920×1080): linear mapping of start-frame y to clip y.
  const NIGHT = {
    low: { a: 1.691, b: -272, x0: 29.4, x1: 70.6, img: 'nightLow', vid: 'vidLow' },
    top: { a: 2.47, b: -1.5, x0: 25.5, x1: 74.7, img: 'nightTop', vid: 'vidTop' },
  };

  const UNITS = {
    '01': { pos: 'Northwest corner', type: 'Open loft · 1 bedroom area', photos: ['space-01', 12], desc: 'Loft-style corner residence with the bedroom area set within the open living space.' },
    '02': { pos: 'North side', type: '1 bedroom', sold: true, desc: 'All residences of this type are sold.' },
    '03': { pos: 'Northeast corner', type: 'Open loft · 1 bedroom area', last: true, photos: ['space-01', 12], photoNote: 'shows residence 01, the mirror image of 03', desc: 'Mirror image of residence 01. Only one residence of this type is left in the building.' },
    '04': { pos: 'East side', type: '1 bedroom', photos: ['space-04', 21], desc: 'One-bedroom residence on the east side of the tower.' },
    '05': { pos: 'Southeast corner', type: '2 bedrooms · 2 bathrooms', featured: true, photos: ['space-05', 9], desc: 'Corner residence with windows on two sides and views over San Juan Bay. Both bedrooms open to the living area through sliding glass walls.' },
    '06': { pos: 'South side', type: '1 bedroom', sold: true, desc: 'All residences of this type are sold.' },
    '07': { pos: 'Southwest corner', type: '2 bedrooms · 2 bathrooms', photos: ['space-07', 10], desc: 'Mirror image of residence 05, on the southwest corner.' },
    '08': { pos: 'West side', type: '1 bedroom', photos: ['space-08', 23], desc: 'One-bedroom residence on the west side of the tower.' },
  };
  // Polygons from the developer's building map (spaces.html image map).
  const POLYS = {
    '01': '54,38 74,39 74,36 92,36 92,29 137,28 137,37 173,38 173,108 140,108 140,123 98,124 97,112 52,112',
    '02': '169,34 169,28 266,27 266,35 262,38 262,116 172,117 174,36',
    '03': '265,36 302,38 298,30 342,28 344,38 360,37 383,42 383,113 336,113 337,123 293,124 292,107 262,109',
    '04': '338,112 383,113 383,130 380,131 380,179 383,180 384,186 400,187 401,230 296,230 295,213 289,212 289,205 279,203 278,180 287,180 285,163 275,162 277,138 294,138 292,124 337,123',
    '05': '266,229 403,231 402,308 344,312 345,322 301,322 299,313 264,311',
    '06': '169,228 264,228 262,312 267,312 267,323 164,322 164,312 170,312',
    '07': '32,231 169,229 168,312 134,311 134,321 89,321 89,311 50,312 32,308',
    '08': '51,111 50,186 35,188 33,230 139,229 138,215 147,213 146,205 155,206 155,179 147,180 147,165 157,164 157,138 140,139 138,124 99,122 96,112',
  };
  const TOUR_05 = [['01', 'Living room'], ['02', 'Dining'], ['07', 'Kitchen'], ['08', 'Bedroom 1'], ['09', 'Bedroom 2'], ['03', 'Living & dining'], ['04', 'Living room'], ['05', 'Kitchen counter'], ['06', 'Dining']];

  const pad = (n) => String(n).padStart(2, '0');
  const photoList = (u) => u.photos ? Array.from({ length: u.photos[1] }, (_, i) => `assets/photos/${u.photos[0]}/${pad(i + 1)}.jpg`) : [];

  // Availability comes from Supabase (window.AtlantisDB, see db.js). Until it has loaded, or if it
  // cannot be reached, the sample rule below is used so the page never breaks.
  let LIVE = null; // Map '14-05' → status
  function statusFor(id, floor) {
    const live = LIVE && LIVE.get(`${pad(floor)}-${id}`);
    if (live) return live === 'available' || live === 'last' ? live : 'sold'; // reserved/private are not bookable
    const u = UNITS[id];
    if (u.sold) return 'sold';
    if (u.last) return floor === 15 ? 'last' : 'sold';
    if (u.featured) return 'available';   // keep the 3D tour reachable on every floor in the demo
    const idx = Number(id);
    return (floor * 7 + idx * 3) % 5 === 0 ? 'sold' : 'available';
  }
  const availableOn = (floor) => Object.keys(UNITS).filter((id) => statusFor(id, floor) !== 'sold').length;
  const floorName = (n) => n === 24 ? 'Penthouse' : n === 23 ? 'Sub-Penthouse' : n === 1 ? 'Lobby' : `Floor ${n}`;

  // ---------- Elements ----------
  const stage = $('#stage'), floorsEl = $('#floors'), card = $('#floorCard'), glow = $('#floorGlow'), towerLit = $('#towerLit');
  const floorView = $('#floorView'), resView = $('#resView'), lightbox = $('#lightbox');
  const els = { vidLow: $('#vidLow'), vidTop: $('#vidTop'), nightLow: $('#nightLow'), nightTop: $('#nightTop') };
  const cutaway = $('#cutaway'), vidC = $('#vidC'), livingReal = $('#livingReal');
  let currentRes = null, currentFloor = null, busy = false;
  let pendingFocus = null; // { n, id } set by "Ask Atlantis" → focus that residence once the floor is shown

  // ---------- Hero: floor bands ----------
  function bandLabel(n) {
    if (n === 1) return 'Lobby and amenities';
    if (n >= 23) return `${floorName(n)}, floor ${n}, by private appointment`;
    return `Floor ${n}, ${availableOn(n)} of 8 residences available${LIVE ? '' : ', sample data'}`;
  }
  for (let n = FLOORS; n >= 1; n--) {
    if (n === 1) continue; // The lobby's former amenities section is no longer on the homepage.
    const b = document.createElement('button');
    b.className = 'floor-band';
    const i = FLOORS - n, y = HOVER_EDGES[i], bottom = HOVER_EDGES[i + 1];
    const left = y < 92 ? 629 : y < 478 ? 617 : 597;
    const right = y < 92 ? 1017 : y < 478 ? 1030 : 1049;
    Object.assign(b.style, { top: `${y / 928 * 100}%`, height: `${(bottom - y) / 928 * 100}%`, left: `${left / 1648 * 100}%`, width: `${(right - left) / 1648 * 100}%` });
    b.dataset.floor = n;
    b.setAttribute('aria-label', bandLabel(n));
    b.addEventListener('mouseenter', () => showCard(b));
    b.addEventListener('focus', () => showCard(b));
    b.addEventListener('mouseleave', hideCard);
    b.addEventListener('blur', hideCard);
    b.addEventListener('click', () => selectFloor(n));
    floorsEl.appendChild(b);
  }

  function showCard(b) {
    const n = Number(b.dataset.floor);
    const i = FLOORS - n, y = HOVER_EDGES[i], bottom = HOVER_EDGES[i + 1];
    const left = y < 92 ? 629 : y < 478 ? 617 : 597;
    const right = y < 92 ? 1017 : y < 478 ? 1030 : 1049;
    towerLit.style.clipPath = `inset(${y / 928 * 100}% ${(1648 - right) / 1648 * 100}% ${(928 - bottom) / 928 * 100}% ${left / 1648 * 100}%)`;
    towerLit.classList.add('on');
    floorsEl.querySelectorAll('.active').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    const detail = n === 1 ? 'Amenities' : n >= 23 ? floorName(n) : 'Explore residences';
    card.innerHTML = `<span>Floor ${String(n).padStart(2, '0')}</span><strong>${detail}</strong>`;
    const r = b.getBoundingClientRect(), host = $('#experience').getBoundingClientRect();
    card.style.left = (r.right - host.left + 24) + 'px';
    card.style.top = (r.top - host.top + r.height / 2) + 'px';
    card.classList.remove('hidden');
  }
  function hideCard() { towerLit.classList.remove('on'); card.classList.add('hidden'); floorsEl.querySelectorAll('.active').forEach((x) => x.classList.remove('active')); }

  // ---------- Floor click: push-in, zoom, open floor ----------
  function selectFloor(n) {
    if (busy) return;
    busy = true; hideCard();
    window.scrollTo({ top: 0 });
    document.body.classList.add('zooming', 'immersive');
    // Residential floors: lower push-in, then the MAGI clip where the floor separates (its first frame
    // matches the push-in's last frame). Penthouse levels keep the upper push-in and the appointment panel.
    const use3d = n <= 22;
    // Floors 16+ use the upper push-in (and, up to 22, the "high" split clip that starts on its last frame).
    const cfg = n >= 16 ? NIGHT.top : NIGHT.low;
    const vid = els[cfg.vid];
    const still = els[cfg.img];
    let frameReady;
    const prepareFrame = () => {
      if (!frameReady) {
        if (!still.src) still.src = still.dataset.src;
        frameReady = still.decode().catch(() => {});
      }
      return frameReady;
    };
    const after = () => (use3d ? startFloorClip(n, vid) : prepareFrame().then(() => zoomToFloor(n, cfg, vid)));
    if (reduceMotion) { after(); return; }
    vid.classList.add('video-pending');
    vid.classList.remove('hidden');
    if (vid.currentTime > 0) vid.currentTime = 0;
    vid.playbackRate = 1;
    vid.onplaying = () => { vid.classList.remove('video-pending'); $('#towerDay').classList.add('hidden'); };
    vid.onended = after;
    vid.play().catch(after);
  }

  function zoomToFloor(n, cfg, vid) {
    const still = els[cfg.img];
    still.classList.remove('hidden');
    vid.classList.add('hidden');
    vid.classList.remove('video-pending');
    vid.onplaying = null;
    vid.onended = null;
    const ys = FLOOR_BOTTOM - (n - 0.5) * FLOOR_H;            // floor centre in start frame
    const yc = (cfg.a * ys + cfg.b) / 1080 * 100;              // in clip frame, %
    const h = (FLOOR_H * cfg.a) / 1080 * 100;
    Object.assign(glow.style, { left: cfg.x0 + '%', width: (cfg.x1 - cfg.x0) + '%', top: (yc - h / 2) + '%', height: h + '%' });
    glow.classList.remove('hidden');
    stage.style.transformOrigin = `50% ${yc}%`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      stage.style.transform = 'scale(2.3)';
      glow.classList.add('on');
    }));
    setTimeout(() => openFloor(n), reduceMotion ? 50 : 1700);
  }

  function resetTower() {
    stage.style.transition = 'none';
    stage.style.transform = '';
    Object.values(els).forEach((e) => e.classList.add('hidden'));
    $('#towerDay').classList.remove('hidden');
    [els.vidLow, els.vidTop].forEach((v) => { v.pause(); v.currentTime = 0; });
    glow.classList.add('hidden'); glow.classList.remove('on');
    requestAnimationFrame(() => { stage.style.transition = ''; });
    document.body.classList.remove('zooming');
    busy = false;
  }

  // ---------- Floor in 3D (MAGI clip) ----------
  // Residence outlines projected onto the clip's last frame (1920×1080, camera 40° up, 14° to the side).
  // Fitted to the last frame of the AI-ending clip (assets/video/floor-separate.mp4).
  const F3_POLYS = {
    '01': '347,308 409,301 408,294 464,286 461,273 598,250 602,268 713,254 755,401 649,417 658,450 520,474 511,447 363,470',
    '02': '698,248 695,237 984,192 990,207 981,214 1045,374 758,421 715,249',
    '03': '988,209 1099,197 1081,184 1208,161 1223,179 1269,170 1341,170 1419,310 1273,333 1287,353 1150,377 1131,341 1039,360',
    '04': '1279,329 1419,310 1438,347 1431,350 1489,457 1500,459 1512,472 1566,467 1629,571 1271,629 1249,586 1227,586 1219,570 1184,570 1156,514 1186,509 1163,469 1129,472 1112,416 1166,407 1147,377 1287,353',
    '05': '1167,643 1637,572 1755,783 1551,831 1570,861 1407,890 1387,863 1254,880',
    '06': '826,697 1159,642 1247,884 1266,880 1280,915 885,980 876,947 899,944',
    '07': '332,786 826,699 892,945 760,965 767,997 590,1027 585,995 432,1025 359,1023',
    '08': '359,467 381,652 329,666 335,783 719,717 707,680 736,669 727,648 760,646 742,576 715,583 706,546 739,539 722,477 666,488 651,453 522,468 507,447',
  };
  const F3_POLYS_BLENDER = {
    '01': '345,342 410,335 409,329 467,321 464,309 605,287 609,303 722,289 762,419 654,435 662,465 519,489 511,465 356,488',
    '02': '707,284 704,274 994,232 1000,245 991,251 1055,391 765,437 724,285',
    '03': '998,247 1108,235 1090,224 1215,203 1230,218 1275,210 1345,209 1424,329 1282,351 1296,369 1160,392 1141,360 1049,378',
    '04': '1287,348 1424,329 1444,361 1437,364 1497,457 1508,458 1520,470 1572,464 1638,555 1285,615 1262,576 1240,577 1232,562 1196,563 1168,513 1198,508 1174,473 1140,476 1123,427 1177,418 1157,392 1296,369',
    '05': '1180,630 1646,556 1770,743 1570,792 1590,819 1427,850 1406,826 1272,845',
    '06': '832,687 1172,629 1265,849 1284,845 1299,877 892,951 883,920 907,916',
    '07': '311,783 832,689 899,917 761,940 768,971 580,1006 575,975 410,1009 331,1010',
    '08': '352,486 369,656 313,670 315,780 721,708 709,674 740,663 731,644 765,641 747,578 719,585 710,551 744,544 728,488 670,499 655,468 522,484 507,465',
  };
  const floor3d = $('#floor3d'), f3Frame = $('#f3Frame'), f3End = $('#f3End'), f3Svg = $('#f3Svg'), f3Side = $('#f3Side');
  // Two split clips: "low" starts on the lower push-in's last frame (floor 11 lit), "high" on the upper one's (floor 19 lit).
  // Both end on the same AI floor frame, so one set of click areas serves both.
  const vidFLow = $('#vidF'), vidFHigh = $('#vidFH');
  let vidF = vidFLow;
  let f3Floor = null;

  function setFrameRect(r) { Object.assign(f3Frame.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }); }

  function startFloorClip(n, pushVid) {
    f3Floor = n;
    // Start exactly where the push-in ended: same size and position as the tower stage.
    f3Frame.style.transition = 'none';
    setFrameRect(stage.getBoundingClientRect());
    [f3End, f3Svg, $('#f3Pills'), $('#f3Top'), f3Side, $('#f3Note'), vidFLow, vidFHigh].forEach((e) => e.classList.add('hidden'));
    f3Frame.classList.remove('rest', 'focus', 'focus-sold');
    vidF = n >= 16 ? vidFHigh : vidFLow;
    vidF.classList.remove('hidden');
    floor3d.classList.remove('hidden');
    lockScroll(true);
    const show = () => showFloorModel(n);
    if (reduceMotion) { show(); return; }
    vidF.currentTime = 0;
    vidF.onended = show;
    // Cross-fade from the push-in's last frame (fully lit tower) into the split clip (tower dimmed, one floor glowing).
    floor3d.classList.add('entering');
    vidF.style.transition = 'none';
    vidF.style.opacity = '0';
    vidF.play().then(() => {
      requestAnimationFrame(() => { vidF.style.transition = 'opacity .6s ease'; vidF.style.opacity = '1'; });
      setTimeout(() => {
        floor3d.classList.remove('entering');
        vidF.style.transition = '';
        if (pushVid) pushVid.classList.add('hidden');
      }, 700);
    }).catch(() => { floor3d.classList.remove('entering'); vidF.style.opacity = '1'; show(); });
  }

  function modelRect() {
    // Whole floor visible, leaving room for the side panel on wide screens.
    const vw = innerWidth, vh = innerHeight, wide = vw > 900;
    if (!wide) {                                   // phone / tablet: full width under the header, panel below
      const w = vw * 1.06, h = w * 9 / 16;
      return { left: (vw - w) / 2, top: 128, width: w, height: h };
    }
    const availW = wide ? vw - 380 : vw;
    const availH = wide ? vh - 40 : vh * 0.62;
    let w = Math.min(availW, availH * 16 / 9) * (wide ? 1.12 : 1.25);
    const h = w * 9 / 16;
    return { left: (availW - w) / 2, top: wide ? (vh - h) / 2 + 10 : vh * 0.06, width: w, height: h };
  }

  function showFloorModel(n) {
    vidF.onended = null;
    f3End.classList.remove('hidden');
    vidF.classList.add('hidden');
    $('#f3Title').textContent = floorName(n);
    renderF3(n);
    requestAnimationFrame(() => {
      f3Frame.style.transition = '';
      setFrameRect(modelRect());
      setTimeout(() => {
        [f3Svg, f3Pills, $('#f3Top'), f3Side, $('#f3Note')].forEach((e) => e.classList.remove('hidden'));
        f3Frame.classList.add('rest');            // soft focus on the whole floor until a residence is picked
        $('#f3Top .back').focus({ preventScroll: true });
        // Arrived here from "Ask Atlantis": bring the suggested residence into focus.
        if (pendingFocus && pendingFocus.n === n) {
          const p = f3Svg.querySelector(`[data-id="${pendingFocus.id}"]`);
          pendingFocus = null;
          if (p) p.focus({ preventScroll: true });
        }
      }, reduceMotion ? 0 : 650);
    });
    busy = false;
  }

  const f3Sharp = $('#f3Sharp'), f3Pills = $('#f3Pills');
  const toPct = (pts) => 'polygon(' + pts.map(([x, y]) => `${(x / 19.2).toFixed(2)}% ${(y / 10.8).toFixed(2)}%`).join(', ') + ')';

  function renderF3(n) {
    f3Svg.innerHTML = '';
    f3Pills.innerHTML = '';
    f3Frame.classList.remove('focus');
    f3Side.innerHTML = '<p class="eyebrow light">Choose a residence</p><p class="muted">Eight residences per floor around the central core. Hover or tap a residence to bring it into focus.</p>';
    Object.keys(F3_POLYS).forEach((id) => {
      const st = statusFor(id, n);
      const pts = F3_POLYS[id].split(' ').map((s) => s.split(',').map(Number));
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      p.setAttribute('points', F3_POLYS[id]);
      p.setAttribute('class', `f3-unit ${st}`);
      p.setAttribute('tabindex', '0');
      p.setAttribute('role', 'button');
      p.dataset.id = id;
      p.setAttribute('aria-label', `Residence ${id}, ${UNITS[id].type}, ${st === 'sold' ? 'sold out' : st === 'last' ? 'only 1 left' : 'available'}`);
      p.addEventListener('mouseenter', () => previewF3(id, n, p, pts));
      p.addEventListener('focus', () => previewF3(id, n, p, pts));
      // First tap brings a residence into focus; a tap on the focused one opens it (mouse users: hover already focused it).
      p.addEventListener('click', () => {
        const wasActive = p.classList.contains('active');
        previewF3(id, n, p, pts);
        if (wasActive && st !== 'sold') openResidence(id, n);
      });
      p.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && st !== 'sold') { e.preventDefault(); openResidence(id, n); } });
      f3Svg.appendChild(p);
      const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
      const pill = document.createElement('span');
      pill.className = `f3-pill ${st}`;
      pill.dataset.id = id;
      pill.style.left = (cx / 19.2) + '%';
      pill.style.top = (cy / 10.8) + '%';
      pill.innerHTML = `<i class="dot"></i>${id}${UNITS[id].featured ? '<em>3D</em>' : ''}`;
      f3Pills.appendChild(pill);
    });
  }

  function previewF3(id, n, poly, pts) {
    f3Svg.querySelectorAll('.active').forEach((x) => x.classList.remove('active'));
    f3Pills.querySelectorAll('.active').forEach((x) => x.classList.remove('active'));
    poly.classList.add('active');
    f3Pills.querySelector(`[data-id="${id}"]`).classList.add('active');
    // Focus pull: reveal the sharp frame only inside this residence; sold ones stay frosted.
    const sold = statusFor(id, n) === 'sold';
    f3Sharp.style.clipPath = toPct(pts);
    f3Frame.classList.add('focus');
    f3Frame.classList.toggle('focus-sold', sold);
    const u = UNITS[id], st = statusFor(id, n);
    const badge = st === 'sold' ? '<p class="status-badge sold">Sold out</p>' : st === 'last' ? '<p class="status-badge last">Only 1 left</p>' : `<p class="status-badge available">Available${LIVE ? '' : ' (sample)'}</p>`;
    const cta = st === 'sold' ? '' : `<button class="btn gold" data-open="${id}">${u.featured ? 'Explore in 3D' : 'View residence'}</button>`;
    f3Side.innerHTML = `<p class="eyebrow light">${u.pos}</p><h3>Residence ${id}${u.featured ? '<span class="badge-3d">3D tour</span>' : ''}</h3><p>${u.type}</p>${badge}<img src="assets/plans/${id}.jpg" alt="Floor plan of residence ${id}">${cta}`;
    const b = f3Side.querySelector('[data-open]');
    if (b) b.addEventListener('click', () => openResidence(id, n));
  }

  function closeFloor3d() {
    [vidFLow, vidFHigh].forEach((v) => { v.pause(); v.onended = null; });
    floor3d.classList.add('hidden');
    resetTower();
    document.body.classList.remove('immersive');
    lockScroll(false);
    f3Floor = null;
  }
  window.addEventListener('resize', () => { if (!floor3d.classList.contains('hidden') && !f3End.classList.contains('hidden')) { f3Frame.style.transition = 'none'; setFrameRect(modelRect()); } });

  // ---------- Floor view ----------
  const svg = $('#plateSvg'), side = $('#plateSide');
  function openFloor(n) {
    $('#floorTitle').textContent = floorName(n) + (n >= 23 ? ` · Floor ${n}` : '');
    const ph = n >= 23;
    $('#plateWrap').classList.toggle('hidden', ph);
    $('#penthouse').classList.toggle('hidden', !ph);
    $('.legend').classList.toggle('hidden', ph);
    $('#phEyebrow').textContent = `Floor ${n} · ${floorName(n)} level`;
    if (!ph) renderPlate(n);
    floorView.classList.remove('hidden');
    floorView.scrollTop = 0;
    lockScroll(true);
    busy = false;
    (ph ? $('#penthouse .btn') : $('#floorView .back')).focus({ preventScroll: true });
  }

  function renderPlate(n) {
    svg.innerHTML = '<image class="plate-map" href="assets/img/whole-floor-assembled.svg" x="20" y="18" width="395" height="314" aria-hidden="true"></image>';
    side.innerHTML = '<p class="eyebrow light">Choose a residence</p><p class="muted">Eight residences per floor around a central core. Hover or tap a residence to see it.</p>';
    Object.keys(POLYS).forEach((id) => {
      const st = statusFor(id, n);
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      p.setAttribute('points', POLYS[id]);
      p.setAttribute('class', `unit ${st}`);
      p.setAttribute('tabindex', '0');
      p.setAttribute('role', 'button');
      p.setAttribute('aria-label', `Residence ${id}, ${UNITS[id].type}, ${st === 'sold' ? 'sold out' : st === 'last' ? 'only 1 left' : 'available'}`);
      p.addEventListener('mouseenter', () => preview(id, n, p));
      p.addEventListener('focus', () => preview(id, n, p));
      p.addEventListener('click', () => { preview(id, n, p); if (st !== 'sold') openResidence(id, n); });
      p.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && st !== 'sold') { e.preventDefault(); openResidence(id, n); } });
      svg.appendChild(p);
      const pts = POLYS[id].split(' ').map((s) => s.split(',').map(Number));
      const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', cx); t.setAttribute('y', cy); t.setAttribute('class', 'unit-label');
      t.textContent = id + (UNITS[id].featured ? ' · 3D' : '');
      svg.appendChild(t);
    });
  }

  function preview(id, n, poly) {
    svg.querySelectorAll('.active').forEach((x) => x.classList.remove('active'));
    poly.classList.add('active');
    const u = UNITS[id], st = statusFor(id, n);
    const badge = st === 'sold' ? '<p class="status-badge sold">Sold out</p>' : st === 'last' ? '<p class="status-badge last">Only 1 left</p>' : '<p class="status-badge available">Available</p>';
    const cta = st === 'sold' ? '' : `<button class="btn gold" data-open="${id}">${u.featured ? 'Explore in 3D' : 'View residence'}</button>`;
    side.innerHTML = `<p class="eyebrow light">${u.pos}</p><h3>Residence ${id}${u.featured ? '<span class="badge-3d">3D tour</span>' : ''}</h3><p>${u.type}</p>${badge}<img src="assets/plans/${id}.jpg" alt="Floor plan of residence ${id}">${cta}`;
    const b = side.querySelector('[data-open]');
    if (b) b.addEventListener('click', () => openResidence(id, n));
  }

  function closeFloor() {
    floorView.classList.add('hidden');
    resetTower();
    document.body.classList.remove('immersive');
    lockScroll(false);
  }

  // ---------- Residence view ----------
  function openResidence(id, floor) {
    const u = UNITS[id];
    currentRes = id;
    currentFloor = floor || null;
    $('#resEyebrow').textContent = `${floor ? floorName(floor) : 'Every floor'} · ${u.pos}`;
    $('#resTitle').textContent = `Residence ${id}`;
    $('#resType').textContent = u.type;
    const st = floor ? statusFor(id, floor) : (u.sold ? 'sold' : u.last ? 'last' : 'available');
    const sb = $('#resStatus');
    sb.className = `status-badge ${st}`;
    sb.textContent = st === 'sold' ? 'Sold out' : st === 'last' ? 'Only 1 left' : floor && !LIVE ? 'Available (sample)' : 'Available';
    $('#resDesc').textContent = u.desc;

    const feat = !!u.featured;
    $('#resStage').classList.toggle('hidden', !feat);
    $('#resPlan').classList.toggle('hidden', feat);
    $('#stepInside').classList.toggle('hidden', !feat);
    if (feat) {
      cutaway.classList.remove('hidden'); cutaway.classList.add('drift');
      vidC.preload = 'auto'; vidC.load();
      $('#resLabel').textContent = "Artist's rendering · 3D model based on the developer's floor plan";
    } else {
      const img = $('#resPlanImg');
      img.src = `assets/plans/${id}.jpg`;
      img.alt = `Floor plan of residence ${id}`;
    }
    const photos = photoList(u);
    const thumbs = $('#resPhotos');
    thumbs.innerHTML = '';
    const cap = `Real photo · model residence ${u.photos ? u.photos[0].slice(-2) : ''}${u.photoNote ? ' (' + u.photoNote + ')' : ''}`;
    photos.slice(0, 6).forEach((src, i) => {
      const b = document.createElement('button');
      b.setAttribute('aria-label', `Open photo ${i + 1} of ${photos.length}`);
      b.innerHTML = `<img src="${src}" alt="" loading="lazy">`;
      b.addEventListener('click', () => openLightbox(photos.map((s) => ({ src: s, cap })), i));
      thumbs.appendChild(b);
    });
    resView.classList.remove('hidden');
    document.body.classList.add('immersive');
    lockScroll(true);
    $('.res-back').innerHTML = `<span aria-hidden="true">←</span> ${floor ? 'Floor' : 'Back'}`;
    $('.res-back').focus({ preventScroll: true });
  }

  // ---------- Walkthrough (one continuous film: dive → living → dining …) ----------
  const vidTour = $('#vidTour'), tourHud = $('#tourHud'), tourRoom = $('#tourRoom'), tourPlay = $('#tourPlay');
  // Rooms the camera rests in (seconds in tour-05.mp4). Between them the move is rendered; the rests are real photos.
  // The camera also passes the living room twice (waypoints between kitchen → bedroom 1 → bedroom 2); those brief passes carry no label.
  const TOUR_STOPS = [[0, 1.5, 'Living room'], [6.75, 8.1, 'Dining'], [13.2, 14.55, 'Kitchen'], [25.2, 26.55, 'Bedroom 1'], [37.2, 99, 'Bedroom 2']];
  let tourCurrent = null;

  function roomAt(t) { const s = TOUR_STOPS.find(([a, b]) => t >= a && t < b); return s ? s[2] : ''; }
  vidTour.addEventListener('timeupdate', () => {
    const r = roomAt(vidTour.currentTime);
    const text = r ? `${r} · real photo` : '';
    if (tourRoom.textContent !== text) { tourRoom.textContent = text; tourRoom.classList.toggle('on', !!r); }
  });
  function setPlayIcon(paused) { tourPlay.classList.toggle('paused', paused); tourPlay.setAttribute('aria-label', paused ? 'Play tour' : 'Pause tour'); }
  function toggleTour() {
    if (!tourCurrent) return;
    if (tourCurrent.paused) { tourCurrent.play(); setPlayIcon(false); } else { tourCurrent.pause(); setPlayIcon(true); }
  }

  function endTour() {
    tourCurrent = null;
    tourHud.classList.add('hidden');
    document.body.classList.remove('touring');
    showTour();
  }

  function startWalkthrough() {
    tourCurrent = vidTour;
    vidTour.classList.remove('hidden');
    vidTour.currentTime = 0;
    vidTour.onended = endTour;
    vidTour.play().then(() => { vidC.classList.add('hidden'); cutaway.classList.add('hidden'); }).catch(endTour);
    $('#resLabel').textContent = "Rooms: real photos · moves between them: artist's rendering";
  }

  function stepInside() {
    document.body.classList.add('inside');
    cutaway.classList.remove('drift');
    const finish = () => {          // reduced motion / video failure: the living-room photo and the photo strip
      livingReal.classList.remove('hidden');
      livingReal.classList.add('settle');
      vidC.classList.add('hidden');
      cutaway.classList.add('hidden');
      $('#resLabel').textContent = 'Real photo · model residence 05';
      showTour();
    };
    if (reduceMotion) { finish(); return; }
    vidTour.preload = 'auto'; vidTour.load();          // ready the moment the dive lands
    document.body.classList.add('touring');
    tourHud.classList.remove('hidden');
    setPlayIcon(false);
    tourRoom.textContent = ''; tourRoom.classList.remove('on');
    tourCurrent = vidC;
    vidC.classList.remove('hidden');
    vidC.currentTime = 0;
    vidC.onended = startWalkthrough;
    vidC.play().catch(finish);
  }

  function replayTour() {
    $('#tour').classList.add('hidden');
    document.body.classList.add('touring');
    tourHud.classList.remove('hidden');
    setPlayIcon(false);
    startWalkthrough();
  }

  function showTour() {
    const strip = $('#tourStrip');
    const items = TOUR_05.map(([n, c]) => ({ src: `assets/photos/space-05/${n}.jpg`, cap: `Real photo · residence 05 · ${c}` }));
    strip.innerHTML = '';
    items.forEach((it, i) => {
      const b = document.createElement('button');
      b.innerHTML = `<img src="${it.src}" alt="${it.cap}" loading="lazy"><span>${TOUR_05[i][1]}</span>`;
      b.addEventListener('click', () => openLightbox(items, i));
      strip.appendChild(b);
    });
    $('#tour').classList.remove('hidden');
  }

  function closeResidence() {
    resView.classList.add('hidden');
    document.body.classList.remove('inside');
    vidC.pause(); vidC.onended = null;
    vidTour.pause(); vidTour.onended = null; tourCurrent = null;
    tourHud.classList.add('hidden'); document.body.classList.remove('touring');
    [vidC, livingReal, vidTour].forEach((e) => e.classList.add('hidden'));
    livingReal.classList.remove('settle');
    cutaway.classList.remove('hidden');
    $('#tour').classList.add('hidden');
    currentRes = null;
    if (floorView.classList.contains('hidden') && floor3d.classList.contains('hidden')) { document.body.classList.remove('immersive'); lockScroll(false); }
  }

  // ---------- Lightbox ----------
  let lbItems = [], lbIdx = 0;
  function openLightbox(items, i) { lbItems = items; lbIdx = i; renderLb(); lightbox.classList.remove('hidden'); $('.lb-close').focus(); }
  function renderLb() { const it = lbItems[lbIdx]; $('#lbImg').src = it.src; $('#lbImg').alt = it.cap; $('#lbCap').textContent = `${it.cap} · ${lbIdx + 1} / ${lbItems.length}`; }
  function stepLb(d) { lbIdx = (lbIdx + d + lbItems.length) % lbItems.length; renderLb(); }
  function closeLb() { lightbox.classList.add('hidden'); }

  // ---------- Book ----------
  function book(resId) {
    closeLb();
    if (!resView.classList.contains('hidden')) closeResidence();
    if (!floorView.classList.contains('hidden')) closeFloor();
    if (!floor3d.classList.contains('hidden')) closeFloor3d();
    // Open the visit form, pre-filled with the residence the visitor was looking at.
    const floor = resId ? currentFloor : null;
    const PAIRS = { '01': '01-03', '03': '01-03', '02': '02-06', '06': '02-06', '04': '04-08', '08': '04-08', '05': '05-07', '07': '05-07' };
    $('#interest').value = floor >= 23 ? 'penthouse' : (PAIRS[resId] || 'not-sure');
    visitUnit = resId && floor && floor < 23 ? `${pad(floor)}-${resId}` : null;
    $('#visitFor').textContent = visitUnit ? `For ${floorName(floor)}, residence ${resId}` : '';
    resetVisitMsg();
    openPanel('visit');
  }

  // Show the former page sections as panels, keeping the homepage to one screen.
  const infoDialog = $('#infoDialog'), infoContent = $('#infoContent');
  let panelOrigin = null, panelSection = null;
  function closeInfo() { if (infoDialog.open) infoDialog.close(); }
  function restorePanel() {
    if (panelSection && panelOrigin) { panelOrigin.replaceWith(panelSection); panelSection = null; panelOrigin = null; }
  }
  function openPanel(id) {
    restorePanel();
    const section = document.getElementById(id);
    panelOrigin = document.createComment('Panel returns here');
    section.before(panelOrigin);
    panelSection = section;
    infoContent.appendChild(section);
    if (!infoDialog.open) infoDialog.showModal();
  }
  document.querySelectorAll('[data-panel]').forEach((link) => link.addEventListener('click', (event) => {
    event.preventDefault();
    if (link.dataset.panel === 'visit') { visitUnit = null; $('#visitFor').textContent = ''; resetVisitMsg(); }
    openPanel(link.dataset.panel);
  }));
  $('#closeInfo').addEventListener('click', closeInfo);
  infoDialog.addEventListener('close', restorePanel);

  // ---------- Residence cards ----------
  const grid = $('#resGrid');
  Object.entries(UNITS).forEach(([id, u]) => {
    const st = u.sold ? 'sold' : u.last ? 'last' : 'available';
    const b = document.createElement('button');
    b.className = 'res-card' + (u.sold ? ' is-sold' : '');
    b.innerHTML = `<div class="plan-thumb"><img src="assets/plans/${id}.jpg" alt="Floor plan of residence ${id}" loading="lazy"></div>
      <h3>Residence ${id}${u.featured ? '<span class="badge-3d">3D tour</span>' : ''}</h3>
      <p>${u.type}</p><p>${u.pos}</p>
      <span class="status-badge ${st}">${st === 'sold' ? 'Sold out' : st === 'last' ? 'Only 1 left' : 'Available'}</span>`;
    b.addEventListener('click', () => { closeInfo(); openResidence(id, null); });
    grid.appendChild(b);
  });

  // ---------- Global actions ----------
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]');
    if (!a) return;
    const act = a.dataset.action;
    if (act === 'close-floor') closeFloor();
    else if (act === 'close-f3') closeFloor3d();
    else if (act === 'close-res') closeResidence();
    else if (act === 'step-inside') stepInside();
    else if (act === 'tour-toggle') toggleTour();
    else if (act === 'replay-tour') replayTour();
    else if (act === 'open-plan' && currentRes) openLightbox([{ src: `assets/plans/${currentRes}.jpg`, cap: `Floor plan · residence ${currentRes}` }], 0);
    else if (act === 'book') book(a.dataset.res || currentRes);
    else if (act === 'close-lb') closeLb();
    else if (act === 'lb-prev') stepLb(-1);
    else if (act === 'lb-next') stepLb(1);
  });
  lightbox.addEventListener('click', (e) => { if (e.target === lightbox) closeLb(); });
  document.addEventListener('keydown', (e) => {
    if (!lightbox.classList.contains('hidden')) {
      if (e.key === 'Escape') closeLb();
      if (e.key === 'ArrowLeft') stepLb(-1);
      if (e.key === 'ArrowRight') stepLb(1);
      return;
    }
    if (e.key !== 'Escape') return;
    if (!resView.classList.contains('hidden')) closeResidence();
    else if (!floorView.classList.contains('hidden')) closeFloor();
    else if (!floor3d.classList.contains('hidden')) closeFloor3d();
  });

  function lockScroll(on) { document.documentElement.style.overflow = on ? 'hidden' : ''; }

  // Top bar turns solid after the hero.
  const topbar = $('#topbar');
  const onScroll = () => topbar.classList.toggle('solid', window.scrollY > window.innerHeight * 0.85);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ---------- Visit form → Supabase visit_requests ----------
  let visitUnit = null; // e.g. '14-05' when booked from a residence
  const form = $('#visitForm'), formMsg = $('#formMsg'), submitBtn = form.querySelector('button[type="submit"]');
  function resetVisitMsg() { formMsg.classList.add('hidden'); formMsg.classList.remove('error'); }
  function showVisitMsg(text, isError) {
    formMsg.textContent = text;
    formMsg.classList.toggle('error', !!isError);
    formMsg.classList.remove('hidden');
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const name = String(f.get('name') || '').trim(), email = String(f.get('email') || '').trim();
    if (!name) { showVisitMsg('Please add your name.', true); form.name.focus(); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { showVisitMsg('Please add a valid email address.', true); form.email.focus(); return; }
    if (!window.AtlantisDB) { showVisitMsg('Requests cannot be sent right now. Please call (787) 430-2828.', true); return; }
    submitBtn.disabled = true; // one click, one request
    showVisitMsg('Sending…');
    try {
      const saved = await window.AtlantisDB.sendVisit({
        name, email,
        phone: String(f.get('phone') || '').trim() || null,
        interest: f.get('interest'),
        preferred_day: f.get('day'),
        unit_id: visitUnit,
      });
      form.reset();
      visitUnit = null; $('#visitFor').textContent = '';
      // Shown from the row stored in Supabase (read back by the server).
      showVisitMsg(`Thank you. Request #${saved.id} is saved. ${saved.next_step}`);
    } catch (err) {
      console.error(err);
      showVisitMsg(err.message && /call|valid|name/i.test(err.message) ? err.message : 'Your request could not be sent. Please try again or call (787) 430-2828.', true);
    } finally {
      submitBtn.disabled = false;
    }
  });

  // ---------- Hook for "Ask Atlantis": fly to a floor and focus one residence ----------
  // Only bookable residences on floors 2–22; returns false (and does nothing) otherwise.
  window.AtlantisNav = {
    showResidence(floor, id) {
      floor = Number(floor); id = String(id).padStart(2, '0');
      if (!Number.isInteger(floor) || floor < 2 || floor > 22 || !UNITS[id] || statusFor(id, floor) === 'sold') return false;
      closeLb(); closeInfo();
      if (!resView.classList.contains('hidden')) closeResidence();
      if (!floorView.classList.contains('hidden')) closeFloor();
      if (!floor3d.classList.contains('hidden')) closeFloor3d();
      if (busy) return false;
      pendingFocus = { n: floor, id };
      selectFloor(floor);
      return true;
    },
  };

  // ---------- Live availability ----------
  if (window.AtlantisDB) {
    window.AtlantisDB.loadUnits()
      .then((map) => {
        LIVE = map;
        floorsEl.querySelectorAll('.floor-band').forEach((b) => b.setAttribute('aria-label', bandLabel(Number(b.dataset.floor))));
        document.documentElement.dataset.availability = 'live';
      })
      .catch((err) => console.warn('Live availability unavailable, showing sample data.', err));
  }
})();
