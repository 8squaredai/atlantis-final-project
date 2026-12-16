/* Atlantis · Supabase connection (read availability, send visit requests).
   The publishable key is public by design: row-level security only lets visitors
   read residences and add a visit request. Secret keys never go in this file. */
window.AtlantisDB = (() => {
  'use strict';
  const URL = 'https://bfngqqkfqvxhpvsaytdn.supabase.co/rest/v1';
  const KEY = 'sb_publishable_yTJ9vJWyyK9gPGvnZnbPLw__dj5gPmO';
  const headers = { apikey: KEY, 'Content-Type': 'application/json' };

  // Returns a Map like '14-05' → 'available' | 'last' | 'reserved' | 'sold' | 'private'.
  async function loadUnits() {
    const res = await fetch(`${URL}/units?select=id,status`, { headers });
    if (!res.ok) throw new Error(`units ${res.status}`);
    const rows = await res.json();
    return new Map(rows.map((r) => [r.id, r.status]));
  }

  // payload: { name, email, phone, interest, preferred_day, unit_id }
  // Goes through the site's own server (/api/visit): it saves the request, lets the n8n agent
  // route it and returns the stored row { id, route, assigned_to, next_step, ... }.
  async function sendVisit(payload) {
    const res = await fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.id) throw new Error(data.error || `visit ${res.status}`);
    return data;
  }

  return { loadUnits, sendVisit };
})();
