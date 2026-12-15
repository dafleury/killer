// Killer — outils communs (connexion Supabase, partie test/vraie, fenêtres)
const SUPA = 'https://uulxfdsyxdkrjntndpql.supabase.co';
const CLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV1bHhmZHN5eGRrcmpudG5kcHFsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NjQ4MzQsImV4cCI6MjExMjI0MDgzNH0.bQaPva7OjIATJJOIIDeERVTkCxc9tXyvL-0v3aAtq6Q'; // clé publique (anon) : elle ne donne accès qu'aux fonctions du jeu
const PARAMS = new URLSearchParams(location.search);
const TEST = PARAMS.has('test');
const PARTIE = TEST ? 'test' : 'vraie';
const suffixe = (extra) => { const p = new URLSearchParams(extra || ''); if (TEST) p.set('test', '1'); const s = p.toString(); return s ? '?' + s : ''; };
const base = () => location.href.replace(/[^/]*([?#].*)?$/, '');
const lien = (page, extra) => base() + page + suffixe(extra);

async function rpc(fn, args) {
  const r = await fetch(SUPA + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: CLE, Authorization: 'Bearer ' + CLE, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {})
  });
  if (!r.ok) { let m = 'Erreur réseau'; try { m = (await r.json()).message || m; } catch (e) {} throw new Error(m); }
  return r.json();
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);

// Petite fenêtre de dialogue (remplace alert/confirm). boutons : [{t:'Oui', v:true, cls:'rouge'}]
function fenetre(html, boutons) {
  return new Promise(res => {
    const f = document.createElement('div'); f.className = 'voile';
    f.innerHTML = '<div class="fenetre">' + html + '<div class="fen-btns">' +
      (boutons || [{ t: 'OK', v: true }]).map((b, i) => '<button class="btn ' + (b.cls || '') + '" data-i="' + i + '">' + esc(b.t) + '</button>').join('') + '</div></div>';
    f.addEventListener('click', e => {
      if (e.target === f) { f.remove(); res(null); return; }   // toucher à côté ferme sans répondre
      const b = e.target.closest('[data-i]'); if (!b) return;
      const def = (boutons || [{ v: true }])[+b.dataset.i];
      const champ = f.querySelector('input,select,textarea');
      f.remove(); res(def.v === 'champ' ? (champ ? champ.value : null) : def.v);
    });
    document.body.appendChild(f);
    const c = f.querySelector('input,textarea'); if (c) setTimeout(() => c.focus(), 50);
  });
}
function toast(t) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d);
  setTimeout(() => d.remove(), 3200);
}
function qrSvg(texte, taille) {
  if (typeof qrcode !== 'function') return '';
  const q = qrcode(0, 'M'); q.addData(texte); q.make();
  // couleurs de l'ambiance (fond parchemin, modules nuit), marge minimale
  return q.createSvgTag({ cellSize: 4, margin: 1, scalable: true }).replace(/fill="white"/g, 'fill="#e6d6ae"').replace(/fill="black"/g, 'fill="#0d1118"')
    .replace('<svg ', '<svg style="width:' + taille + ';height:' + taille + ';display:block;border-radius:2px" ');
}
// ouverture « au signal » : date très lointaine tant que l'organisateur n'a pas ouvert la chasse
const auSignal = d => !!d && new Date(d).getFullYear() >= 2090;
if (TEST) document.addEventListener('DOMContentLoaded', () => document.body.classList.add('mode-test'));
