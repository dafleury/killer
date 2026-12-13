// Killer — écran télé
const app = $('#app');
const URLJ = lien('index.html');
let T = null, dernierEv = null, cle = '';
const heure = a => new Date(a).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');

// pendant la partie, le fil est anonyme (ni nom, ni mission) : seule la fin révèle tout
const ANONYME = { retour: 'Quelqu\'un revient d\'entre les morts…', elimination: 'Quelqu\'un est tombé', accusation_juste: 'Un tueur a été démasqué', accusation_fausse: 'Une accusation ratée a coûté cher', depart: 'Un joueur a quitté la partie' };
function phrase(e) {
  if (!e.victime) return { t: ANONYME[e.type] || 'Il s\'est passé quelque chose…', m: '', s: '' };
  if (e.type === 'elimination') return { t: esc(e.victime) + ' a été éliminé·e' + (e.tueur ? ' par ' + esc(e.tueur) : ''), m: e.mission ? 'Mission : ' + esc(e.mission) : '', s: 'a été éliminé·e' };
  if (e.type === 'accusation_juste') return { t: esc(e.accusateur) + ' a démasqué son tueur : ' + esc(e.victime) + ' est éliminé·e', m: '', s: 'démasqué·e par ' + esc(e.accusateur) };
  if (e.type === 'accusation_fausse') return { t: esc(e.victime) + ' s\'est trompé·e d\'accusation et est éliminé·e', m: e.tueur ? 'Son tueur était ' + esc(e.tueur) : '', s: 's\'est trompé·e d\'accusation' };
  if (e.type === 'depart') return { t: esc(e.victime) + ' quitte la partie', m: '', s: 'quitte la partie' };
  if (e.type === 'retour') return { t: esc(e.victime) + ' revient en jeu', m: '', s: 'revient en jeu' };
  return { t: esc(e.victime), m: '', s: '' };
}

function flash(e, reste) {
  if (e.type === 'depart') return;
  const p = phrase(e), f = document.createElement('div'); f.className = 'flash';
  f.innerHTML = '<div class="carton"><div class="h">— ' + heure(e.a) + ' —</div><div class="t" style="font-size:10vh">' + p.t + '</div><div class="s">Il en reste ' + reste + '</div></div>';
  document.body.appendChild(f); setTimeout(() => f.remove(), 8200);
}

function dessiner() {
  const t = T, k = JSON.stringify(t); if (k === cle) return; cle = k;
  const qr = taille => '<div class="qr">' + qrSvg(URLJ, taille) + '</div>';
  const cartons = n => t.fil.slice(0, n).map((e, i) => { const p = phrase(e);
    return '<div class="carton' + (i ? ' petit' : '') + '">' + (i ? '' : '<div class="h">— ' + heure(e.a) + ' —</div>') + '<div class="t">' + p.t + '</div>' + (p.m ? '<div class="m">' + p.m + '</div>' : '') + '</div>'; }).join('');
  if (t.etat === 'aucune') {
    app.innerHTML = '<div class="ecran" style="grid-template-columns:1fr 1fr"><div class="col" style="justify-content:center"><div class="logo-t" style="text-align:left;margin-top:0;font-size:12vh">KILLER</div>' +
      '<div class="etaient" style="margin-top:3vh">La prochaine partie se prépare…</div></div>' +
      '<div class="col" style="align-items:center;justify-content:center">' + qr('28vh') + '<div class="lien">' + esc(URLJ) + '</div></div></div>';
    return;
  }
  if (t.etat === 'inscription') {
    app.innerHTML = '<div class="ecran" style="grid-template-columns:1fr 1fr"><div class="col"><div class="logo-t" style="text-align:left;margin-top:0;font-size:10vh">KILLER</div>' +
      '<div class="etaient" style="margin:2vh 0 5vh">' + esc(t.nom || '') + '</div>' +
      '<div class="carton" style="text-align:left"><div class="t" style="font-size:4.4vh">Scanne le code, tape ton prénom, choisis un code secret… et propose 3 façons de tuer.</div></div>' +
      '<div class="etaient">Inscrits · ' + t.inscrits.length + ' &nbsp;·&nbsp; ' + t.nb_missions + ' façons de tuer proposées</div><div class="noms">' + t.inscrits.map(n => '<div>' + esc(n) + '</div>').join('') + '</div></div>' +
      '<div class="col" style="align-items:center;justify-content:center"><div class="qr" style="margin:0">' + qrSvg(URLJ, '36vh') + '</div><div class="lien" style="text-align:center">' + esc(URLJ) + '</div></div></div>';
    return;
  }
  const n = t.nb_survivants;
  const gauche = '<div class="col"><div class="etaient">ILS ÉTAIENT ' + t.total + '…</div><div class="nb">' + n + '</div><div class="nb-l">survivant' + (n > 1 ? 's' : '') + '</div>' +
    '<div class="etaient" style="margin-top:6vh;font-size:2.4vh;line-height:1.6;letter-spacing:.05em">Qui ? Personne ne le sait.<br>Méfie-toi de tout le monde.</div></div>';
  if (t.etat === 'finie') {
    const b = t.bilan || { survivants: [], classement: [] }, top = b.classement[0];
    const v = b.vainqueurs || [];
    app.innerHTML = '<div class="ecran"><div class="col"><div class="carton"><div class="h">— FIN —</div><div class="t" style="font-size:4vh;color:var(--os2)">' + (v.length > 1 ? 'Vainqueurs ex æquo' : 'Vainqueur') + '</div>' +
      '<div class="t" style="font-size:' + (v.length > 2 ? '4.4vh' : '8vh') + ';color:var(--sang2)">' + (v.map(esc).join(', ') || '—') + '</div>' +
      '<div class="m">' + (b.kills_vainqueur || 0) + ' élimination' + (b.kills_vainqueur > 1 ? 's' : '') + ', toujours en vie</div></div>' +
      (b.survivants.length > v.length ? '<div class="carton petit"><div class="t">Autres survivants : ' + b.survivants.filter(x => !v.includes(x)).map(esc).join(', ') + '</div></div>' : '') + '</div>' +
      '<div class="col"><div class="etaient">Classement des tueurs</div><ol class="classement">' + b.classement.slice(0, 10).map(c => '<li><span>' + esc(c.nom) + (c.vivant ? ' <span style="color:var(--os2);font-size:2vh">· en vie</span>' : '') + '</span><span>' + c.kills + '</span></li>').join('') + '</ol></div>' +
      '<div class="col" style="padding-top:22vh"><div class="etaient">Ce qui s\'est passé</div><div style="margin-top:2vh;overflow:hidden">' + t.fil.slice(0, 8).map(e => { const p = phrase(e); return '<div class="carton petit"><div class="t">' + p.t + '</div>' + (p.m ? '<div class="m">' + p.m + '</div>' : '') + '</div>'; }).join('') + '</div></div></div>';
    return;
  }
  const milieu = '<div class="col">' + (!t.ouvert && t.ouverture ? '<div class="carton"><div class="h">— BIENTÔT —</div><div class="t">' + (auSignal(t.ouverture) ? 'La chasse ouvrira au signal de l\'organisateur' : 'La chasse ouvre ' + (() => { const x = new Date(t.ouverture); return x.toLocaleDateString('fr-FR', { weekday: 'long' }) + ' à ' + x.getHours() + ' h' + (x.getMinutes() ? ' ' + String(x.getMinutes()).padStart(2, '0') : ''); })()) + '</div><div class="m">Regarde ta mission… et prépare-toi discrètement.</div></div>' : '') +
    (t.fil.length ? cartons(5) : (t.ouvert ? '<div class="carton petit"><div class="t">Personne n\'est encore tombé…</div></div>' : '')) + '</div>';
  app.innerHTML = '<div class="ecran">' + gauche + milieu + '<div class="col"><div class="logo-t">KILLER</div>' + qr('14vh') + '<div class="lien">Pas encore inscrit ? Scanne.</div></div></div>';
}

async function charger() {
  try {
    const t = await rpc('killer_tele', { p_partie: PARTIE });
    const premier = t.fil[0];
    if (T && premier && dernierEv !== null && premier.a !== dernierEv && t.etat === 'en_cours') flash(premier, t.nb_survivants);
    dernierEv = premier ? premier.a : '';
    T = t; dessiner();
  } catch (e) { if (!T) app.innerHTML = '<p class="centre muted" style="margin-top:40vh;position:relative;z-index:1">Connexion…</p>'; }
}
// corbeaux : un ou deux traversent l'écran toutes les 30 à 60 secondes, une nuée à chaque élimination
const CORBEAU = '<svg viewBox="0 0 44 18"><path class="a1" fill="#050607" d="M0 6 Q9 -2 19 6 Q22 3 25 6 Q35 -2 44 6 Q34 5 25 11 L23 15 L21 11 Q10 5 0 6Z"/><path class="a2" fill="#050607" d="M0 14 Q9 10 19 8 Q22 5 25 8 Q35 10 44 14 Q34 11 25 12 L23 16 L21 12 Q10 11 0 14Z"/></svg>';
function corbeau(retard) {
  const c = document.createElement('div'); c.className = 'corbeau'; c.innerHTML = CORBEAU;
  const taille = 0.7 + Math.random() * 0.8, duree = 9 + Math.random() * 7;
  c.style.cssText = 'left:105vw;top:' + (6 + Math.random() * 38) + 'vh;width:' + (7 * taille) + 'vh;height:' + (3 * taille) + 'vh;animation-duration:' + duree + 's;animation-delay:' + (retard || 0) + 's';
  document.body.appendChild(c); setTimeout(() => c.remove(), (duree + (retard || 0)) * 1000 + 500);
}
function prochainCorbeau() { setTimeout(() => { corbeau(); if (Math.random() < 0.4) corbeau(1.2); prochainCorbeau(); }, (30 + Math.random() * 30) * 1000); }
prochainCorbeau(); setTimeout(corbeau, 4000);
const _flash = flash; flash = function (e, reste) { for (let i = 0; i < 7; i++) corbeau(i * 0.25); _flash(e, reste); };

charger(); setInterval(charger, 3000);
