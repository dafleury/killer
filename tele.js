// Killer — écran télé
const app = $('#app');
const URLJ = lien('index.html');
let T = null, dernierEv = null, cle = '';
const heure = a => new Date(a).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function phrase(e) {
  if (e.type === 'elimination') return { t: esc(e.victime) + ' est éliminé·e' + (e.tueur ? ' par ' + esc(e.tueur) : ''), m: e.mission ? 'Mission : ' + esc(e.mission) : '' };
  if (e.type === 'accusation_juste') return { t: esc(e.accusateur) + ' a démasqué son tueur : ' + esc(e.victime) + ' est éliminé·e', m: '' };
  if (e.type === 'accusation_fausse') return { t: esc(e.victime) + ' s\'est trompé·e d\'accusation et est éliminé·e', m: e.tueur ? 'Son tueur était ' + esc(e.tueur) : '' };
  if (e.type === 'depart') return { t: esc(e.victime) + ' quitte la partie', m: '' };
  return { t: esc(e.victime), m: '' };
}

function flash(e) {
  if (e.type === 'depart') return;
  const f = document.createElement('div'); f.className = 'flash';
  const titre = e.type === 'accusation_juste' ? 'DÉMASQUÉ·E !' : e.type === 'accusation_fausse' ? 'MAUVAISE PIOCHE' : 'ÉLIMINÉ·E';
  f.innerHTML = '<div class="b" style="font-size:3vh;opacity:.85">' + titre + '</div><div class="a">' + esc(e.victime) + '</div><div class="b">' + (phrase(e).m || phrase(e).t) + '</div>';
  document.body.appendChild(f); setTimeout(() => f.remove(), 7200);
}

function dessiner() {
  const t = T, k = JSON.stringify(t); if (k === cle) return; cle = k;
  const qr = taille => '<div class="qr">' + qrSvg(URLJ, taille) + '</div><div class="url">' + esc(URLJ) + '</div>';
  const fil = '<div class="fil">' + (t.fil.length ? t.fil.slice(0, 12).map(e => { const p = phrase(e); return '<div class="ev"><div class="h">' + heure(e.a) + '</div><div class="t">' + p.t + '</div>' + (p.m ? '<div class="m">' + p.m + '</div>' : '') + '</div>'; }).join('')
    : '<p class="muted">Aucune élimination pour l\'instant…</p>') + '</div>';
  if (t.etat === 'inscription') {
    app.innerHTML = '<div class="ecran" style="grid-template-columns:1fr 1fr"><div class="col"><div class="logo-t">KILL<span>ER</span></div>' +
      '<p style="font-size:3.4vh;margin:2vh 0 4vh">Inscris-toi : scanne le code, choisis ton nom et un code secret.</p>' +
      '<h2>Inscrits (' + t.inscrits.length + ')</h2><div class="puces">' + t.inscrits.map(n => '<span class="puce">' + esc(n) + '</span>').join('') + '</div></div>' +
      '<div class="col" style="align-items:center;justify-content:center">' + qr('52vh') + '</div></div>';
  } else if (t.etat === 'finie') {
    const b = t.bilan || { survivants: [], classement: [] }, top = b.classement[0];
    const n = b.survivants.length;
    const surv = n <= 2 ? '<div class="gagnant">' + (b.survivants.map(esc).join('<br>') || '—') + '</div>'
      : '<div class="puces" style="justify-content:center">' + b.survivants.map(s => '<span class="puce" style="border-color:var(--or);color:var(--or)">' + esc(s) + '</span>').join('') + '</div>';
    app.innerHTML = '<div class="ecran"><div class="col podium" style="justify-content:center"><h2>' + (n > 1 ? 'Survivants' : 'Dernier survivant') + '</h2>' + surv +
      (top && top.kills ? '<h2 style="margin-top:6vh">Meilleur tueur</h2><div class="gagnant" style="font-size:8vh;color:var(--rouge2)">' + esc(top.nom) + '</div><div style="font-size:3vh">' + top.kills + ' élimination' + (top.kills > 1 ? 's' : '') + '</div>' : '') + '</div>' +
      '<div class="col"><h2>Classement des tueurs</h2><ol class="classement">' + b.classement.slice(0, 10).map(c => '<li><span>' + esc(c.nom) + (c.vivant ? ' 🏆' : '') + '</span><span>' + c.kills + '</span></li>').join('') + '</ol></div>' +
      '<div class="col"><h2>Ce qui s\'est passé</h2>' + fil + '</div></div>';
  } else {
    const viv = new Set(t.survivants);
    app.innerHTML = '<div class="ecran"><div class="col"><div class="logo-t" style="font-size:5vh">KILL<span>ER</span></div><div class="gros">' + t.survivants.length + '</div>' +
      '<h2>survivant' + (t.survivants.length > 1 ? 's' : '') + '</h2><div class="puces">' +
      t.inscrits.slice().sort((a, b) => (viv.has(b) - viv.has(a)) || a.localeCompare(b)).map(n => '<span class="puce ' + (viv.has(n) ? '' : 'mort') + '">' + esc(n) + '</span>').join('') + '</div></div>' +
      '<div class="col"><h2>Le fil</h2>' + fil + '</div>' +
      '<div class="col" style="align-items:center;justify-content:flex-end;text-align:center"><p class="muted">Pas encore inscrit·e ?</p>' + qr('26vh') + '</div></div>';
  }
}

async function charger() {
  try {
    const t = await rpc('killer_tele', { p_partie: PARTIE });
    const premier = t.fil[0];
    if (T && premier && dernierEv !== null && premier.a !== dernierEv && t.etat === 'en_cours') flash(premier);
    dernierEv = premier ? premier.a : '';
    T = t; dessiner();
  } catch (e) { if (!T) app.innerHTML = '<p class="centre muted" style="margin-top:40vh">Connexion…</p>'; }
}
charger(); setInterval(charger, 3000);
