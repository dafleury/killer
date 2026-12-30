// Killer — écran télé
const app = $('#app');
const URLJ = lien('index.html');
let T = null, dernierEv = null, cle = '';
const heure = a => new Date(a).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');

// pendant la partie, le fil est anonyme (pas de nom ; pour une mort, seulement le gage, reformulé) : seule la fin révèle tout
const TITRES = ['Quelqu\'un est tombé', 'Encore un de moins', 'Un fauteuil vient de se libérer', 'Paix à son âme', 'Une victime de plus',
  'Le cimetière s\'agrandit', 'Une place de plus au cimetière', 'Contrat rempli', 'Mission accomplie', 'Un joueur nous a quittés',
  'Une minute de silence', 'Le tueur a encore frappé', 'Personne n\'a rien vu', 'Du travail propre', 'Les corbeaux sont repus',
  'La Faucheuse est passée', 'Repose en paix', 'Un de plus pour la fosse', 'Ni vu ni connu', 'Rideau', 'Game over', 'Fin de partie pour quelqu\'un'];
// ordre des titres propre à la partie (tiré une fois, sans répétition avant d'avoir tout vu)
let ordreTitres = null, graineTitres = '';
function titreMort(k, graine) {
  if (!ordreTitres || graine !== graineTitres) {
    let h = 7; for (const c of graine) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const alea = () => { h = (h * 1103515245 + 12345) >>> 0; return h / 4294967296; };
    ordreTitres = TITRES.map((_, i) => i); graineTitres = graine;
    for (let i = ordreTitres.length - 1; i > 0; i--) { const j = Math.floor(alea() * (i + 1)); [ordreTitres[i], ordreTitres[j]] = [ordreTitres[j], ordreTitres[i]]; }
  }
  return TITRES[ordreTitres[k % TITRES.length]];
}
// numérote les morts du fil, de la plus ancienne à la plus récente
function numeroter(fil) {
  let k = 0; const graine = PARTIE + (fil.length ? fil[fil.length - 1].a : '');
  for (let i = fil.length - 1; i >= 0; i--) if (fil[i].type === 'elimination') { fil[i].k = k++; fil[i].g = graine; }
}
// gage vu de la télé : « Faire dire X à ta victime » → « On lui a fait dire X »…
function possessif(x) {
  const m = x.match(/\b(tes|ton|ta) (\S+)/i);
  if (m) x = x.slice(0, m.index) + { tes: 'les', ton: 'le', ta: 'la' }[m[1].toLowerCase()] + ' ' + m[2] + ' de son tueur' + x.slice(m.index + m[0].length);
  return x.replace(/\bvotre /g, 'leur ');
}
const PARTICIPES = { gagner: 'gagné', jouer: 'joué', danser: 'dansé', 'enchaîner': 'enchaîné', discuter: 'discuté', trinquer: 'trinqué', parler: 'parlé', chanter: 'chanté' };
function actionTele(g) {
  g = String(g || '').trim().replace(/[\s.!]+$/, '').replace(/\s+/g, ' ');
  if (!g) return '';
  let m;
  if ((m = g.match(/^te faire (.+?) par ta victime(.*)$/i))) return 'Son tueur s\'est fait ' + possessif(m[1] + m[2]);
  if ((m = g.match(/^faire (.+?) à ta victime(.*)$/i))) return 'On lui a fait ' + possessif(m[1]) + m[2];
  if ((m = g.match(/^faire (.+?) par ta victime(.*)$/i))) return 'On lui a fait ' + possessif(m[1]) + m[2];
  if ((m = g.match(/^faire (\S+) ta victime(.*)$/i))) return 'On l\'a fait ' + m[1] + possessif(m[2]);
  if ((m = g.match(/^sortir (.+?) avec ta victime$/i))) return 'Son tueur est sorti ' + m[1] + ' avec sa victime';
  if ((m = g.match(/^(\S+) (.+)$/)) && PARTICIPES[m[1].toLowerCase()] && /ta victime/i.test(m[2])) return 'Son tueur a ' + PARTICIPES[m[1].toLowerCase()] + ' ' + m[2].replace(/ta victime/gi, 'sa victime');
  if ((m = g.match(/^faire (un|une) (.+ ta victime.*)$/i))) return 'Son tueur a fait ' + m[1] + ' ' + m[2].replace(/ta victime/gi, 'sa victime');
  // tournure non reconnue : le gage tel quel, en parlant de « la victime »
  let x = ' ' + g + ' ';
  x = x.replace(/ ta victime/gi, ' la victime').replace(/ te /gi, ' se ').replace(/ t'/gi, " s'").replace(/ ton /gi, ' son ').replace(/ tes /gi, ' ses ');
  x = x.trim(); return 'Mode opératoire : ' + x.charAt(0).toLowerCase() + x.slice(1);
}
const ANONYME = { retour: 'Quelqu\'un revient d\'entre les morts…', elimination: 'Quelqu\'un est tombé', accusation_juste: 'Un tueur a été démasqué', accusation_fausse: 'Une accusation ratée a coûté cher', depart: 'Un joueur a quitté la partie' };
function phrase(e) {
  if (!e.victime) {
    if (e.type === 'elimination' && e.k !== undefined) return { t: titreMort(e.k, e.g), m: e.mission ? esc(actionTele(e.mission)) : '', s: '' };
    return { t: ANONYME[e.type] || 'Il s\'est passé quelque chose…', m: '', s: '' };
  }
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
  f.innerHTML = '<div class="carton"><div class="h">— ' + heure(e.a) + ' —</div><div class="t" style="font-size:10vh">' + p.t + '</div>' + (p.m ? '<div class="m" style="font-size:3.6vh">' + p.m + '</div>' : '') + '<div class="s">Il en reste ' + reste + '</div></div>';
  document.body.appendChild(f); setTimeout(() => f.remove(), 8200);
}

// à la fin : qui est tombé, dans l'ordre (un retour en jeu efface la chute précédente)
function ordreChutes(fil) {
  const l = [];
  fil.slice().reverse().forEach(e => {
    if (!e.victime) return;
    const k = l.findIndex(x => x.nom === e.victime); if (k >= 0) l.splice(k, 1);
    if (e.type === 'retour') return;
    const d = e.type === 'elimination' ? (e.tueur ? 'par ' + e.tueur : '') + (e.mission ? ' · ' + e.mission : '')
      : e.type === 'accusation_juste' ? 'démasqué·e par ' + e.accusateur
      : e.type === 'accusation_fausse' ? 'fausse accusation' : e.type === 'depart' ? 'a quitté la partie' : '';
    l.push({ nom: e.victime, d });
  });
  return l;
}

function dessiner() {
  const t = T, k = JSON.stringify(t); if (k === cle) return; cle = k;
  const titre = '<div class="titre">KILLER</div>';
  const qr = taille => '<div class="qr">' + qrSvg(URLJ, taille) + '</div>';
  const qrDroite = '<div class="qr" style="bottom:4vh;right:4vw">' + qrSvg(URLJ, '24vh') + '</div>';
  if (t.etat === 'aucune') {
    app.innerHTML = titre + '<div class="centre-b" style="top:30vh;right:40vw"><div class="surv" style="font-size:6vh">La prochaine partie</div><div class="etaient" style="margin-top:2vh">se prépare…</div></div>' + qrDroite;
    return;
  }
  if (t.etat === 'inscription') {
    const n = t.inscrits.length;
    app.innerHTML = titre + '<div class="centre-b" style="top:14vh;right:6vw"><div class="etaient">' + esc(t.nom || '') + '</div><div class="nb" style="font-size:18vh">' + n + '</div><div class="surv">inscrit' + (n > 1 ? 's' : '') + '</div>' +
      '<div class="accroche">Tout le monde est suspect.<br>Même celui qui te sert à boire.<br><b>Il ne peut en rester qu\'un.</b></div></div>' + qrDroite;
    return;
  }
  if (t.etat === 'finie') {
    const b = t.bilan || { survivants: [], classement: [] }, v = b.vainqueurs || [];
    const autres = b.survivants.filter(x => !v.includes(x));
    const chutes = ordreChutes(t.fil);
    const mx = b.classement.length ? Math.max(...b.classement.map(c => c.kills)) : 0;
    const f = mx > 0 ? b.classement.filter(c => c.kills === mx).map(c => c.nom) : [];
    const meme = f.length && f.length === v.length && f.every(x => v.includes(x));
    const carton = (h, noms, m, w) => '<div class="carton" style="width:' + w + ';padding:1.6vh 2.4vh;box-sizing:border-box">' +
      '<div class="h">— ' + h + ' —</div><div class="t" style="font-size:' + taille(noms) + ';color:var(--sang)">' + (noms.map(esc).join(', ') || '—') + '</div><div class="m">' + m + '</div></div>';
    const taille = noms => { const l = noms.join(', ').length; return l <= 10 ? '6.4vh' : l <= 18 ? '4.6vh' : l <= 30 ? '3.4vh' : '2.6vh'; };
    const el = n => n + ' élimination' + (n > 1 ? 's' : '');
    const mv = el(b.kills_vainqueur || 0) + (autres.length ? ' · survivant' + (autres.length > 1 ? 's' : '') + ' : ' + autres.map(esc).join(', ') : '');
    app.innerHTML = titre + '<div class="fin"><div style="display:flex;gap:2vw;align-items:stretch;justify-content:center">' +
      (meme || !f.length ? carton((v.length > 1 ? 'VAINQUEURS' : 'VAINQUEUR') + (meme ? ' ET FAUCHEUSE' : ''), v, mv, '42vw')
        : carton(v.length > 1 ? 'VAINQUEURS' : 'VAINQUEUR', v, mv, '30vw') + carton('LA FAUCHEUSE', f, el(mx), '24vw')) + '</div>' +
      '<div class="fin-cols"><div><div class="etaient">Tueurs</div><ol class="classement" style="font-size:' + Math.min(2.8, 56 / Math.max(b.classement.length, 1) / 1.7).toFixed(2) + 'vh">' + b.classement.map(c => '<li><span>' + esc(c.nom) + '</span><span>' + c.kills + '</span></li>').join('') + '</ol></div>' +
      '<div><div class="etaient">Tombés</div><ol class="ordre" style="font-size:' + Math.min(2.5, 56 / Math.max(chutes.length, 1) / 1.5).toFixed(2) + 'vh">' + chutes.map((c, i) => '<li style="animation-delay:' + (1 + i * 0.7).toFixed(1) + 's"><span class="o-n">' + (i + 1) + '</span><span class="o-nom">' + esc(c.nom) + '</span>' + (c.d ? '<span class="o-d">' + esc(c.d) + '</span>' : '') + '</li>').join('') + '</ol></div></div></div>';
    return;
  }
  const n = t.nb_survivants, e = t.fil[0];
  let carton = '';
  const ferme = !t.ouvert && t.ouverture;
  if (ferme) {
    app.innerHTML = titre + '<div class="centre-b" style="top:7vh"><div class="etaient">Ils sont ' + t.total + '</div></div>' +
      '<div class="carton regles-t"><div class="h">— ' + (auSignal(t.ouverture) ? 'LA CHASSE N\'EST PAS ENCORE OUVERTE' : 'LA CHASSE OUVRE ' + (() => { const x = new Date(t.ouverture); return (x.toLocaleDateString('fr-FR', { weekday: 'long' }) + ' à ' + x.getHours() + ' h' + (x.getMinutes() ? ' ' + String(x.getMinutes()).padStart(2, '0') : '')).toUpperCase(); })()) + ' —</div>' +
      ['Ta victime et ta mission sont sur ton téléphone.', 'Fais-lui faire ta mission sans éveiller ses soupçons.', 'Réussi ? Glisse-lui « Tu es mort, regarde ton téléphone », puis déclare-le.', 'Mission trop dure ? Change-la : 3 fois par victime.', 'Chaque mission réussie donne une accusation. Si tu te trompes, c\'est toi qui meurs.', 'Ne montre rien, ne dis rien. Les bavards meurent en premier.']
        .map((l, i) => '<p' + (i === 5 ? ' class="fort"' : '') + '>— ' + l + '</p>').join('') + '</div>' + qr('15vh');
    return;
  }
  if (e) {
    const p = phrase(e);
    carton = '<div class="h">— ' + heure(e.a) + ' —</div><div class="t">' + p.t + '</div>' + (p.m ? '<div class="m">' + p.m + '</div>' : '');
    const avant = t.fil.slice(1).filter(x => x.type !== 'depart').slice(0, 4);
    if (avant.length) carton += '<div class="avant">' + avant.map(x => { const q = phrase(x); return '<div><span>' + heure(x.a) + '</span><span>' + (q.m ? q.t + '. ' + q.m : q.t) + '</span></div>'; }).join('') + '</div>';
  }
  // une victime tarde à confirmer : on appelle tout le monde à regarder son téléphone, sans dire qui
  const attente = t.attente_depuis && Date.now() - new Date(t.attente_depuis).getTime() > 60e3;
  if (attente && !tribunalVu) { tribunalVu = true; tonnerre(); } else if (!t.attente_depuis) tribunalVu = false;
  app.innerHTML = titre + '<div class="centre-b" style="top:16.5vh"><div class="etaient">Ils étaient ' + t.total + '…</div><div class="nb">' + n + '</div><div class="surv">survivant' + (n > 1 ? 's' : '') + '</div>' +
    (n <= 4 && n > 1 ? '<div class="verrou-t">Plus d\'accusations : place aux missions</div>' : '') + '</div>' +
    (attente ? '<div class="tribunal">☠ ' + (Date.now() - new Date(t.attente_depuis).getTime() > 180e3 ? 'Quelqu\'un fait la sourde oreille…' : 'Quelqu\'un devrait regarder son téléphone…') + '</div>' : '') +
    (carton ? '<div class="carton milieu">' + carton + '</div>' : '') + qr('15vh');
}

let tribunalVu = false;
async function charger() {
  try {
    const t = await rpc('killer_tele', { p_partie: PARTIE });
    if (t && t.fil) numeroter(t.fil);
    const premier = t.fil[0];
    if (T && premier && dernierEv !== null && premier.a !== dernierEv && t.etat === 'en_cours') flash(premier, t.nb_survivants);
    if (T && T.etat === 'en_cours' && t.etat === 'finie') finale(t);
    dernierEv = premier ? premier.a : '';
    T = t; dessiner();
  } catch (e) { if (!T) app.innerHTML = '<div class="centre-b etaient" style="top:45vh">Connexion…</div>'; }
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
const _flash = flash; flash = function (e, reste) { tonnerre(); for (let i = 0; i < 7; i++) corbeau(i * 0.25); _flash(e, reste); };

// tonnerre fabriqué dans le navigateur (bruit filtré : craquement puis grondement qui roule)
let AC = null, sonActif = true;
try { sonActif = localStorage.getItem('killer_son') !== 'non'; } catch (e) {}
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (AC && AC.state === 'suspended') AC.resume(); return AC; }
function tonnerre() {
  const ac = sonActif && audio(); if (!ac || ac.state !== 'running') return;
  const d = 4.5, sr = ac.sampleRate, buf = ac.createBuffer(2, sr * d, sr);
  for (let c = 0; c < 2; c++) { const x = buf.getChannelData(c); let b = 0; for (let i = 0; i < x.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); x[i] = b * 6 + (Math.random() * 2 - 1) * 0.15; } }
  const src = ac.createBufferSource(); src.buffer = buf;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; const g = ac.createGain(); const n = ac.currentTime;
  f.frequency.setValueAtTime(2200, n); f.frequency.exponentialRampToValueAtTime(260, n + 0.5); f.frequency.exponentialRampToValueAtTime(120, n + d);
  g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(0.9, n + 0.04); g.gain.exponentialRampToValueAtTime(0.35, n + 0.6);
  // roulements
  g.gain.exponentialRampToValueAtTime(0.001, n + d);   // un seul coup, puis le grondement s'éteint
  src.connect(f); f.connect(g); g.connect(ac.destination); src.start(n); src.stop(n + d);
}
// les navigateurs n'autorisent le son qu'après un clic sur la page
document.addEventListener('pointerdown', () => { if (sonActif) audio(); });
const bSon = document.createElement('button'); bSon.className = 'plein'; bSon.style.right = '8vw';
const majSon = () => { bSon.textContent = sonActif ? 'son' : 'son coupé'; }; majSon();
bSon.onclick = () => { sonActif = !sonActif; try { localStorage.setItem('killer_son', sonActif ? 'oui' : 'non'); } catch (e) {} majSon(); if (sonActif) { audio(); tonnerre(); } };
document.body.appendChild(bSon);

charger(); setInterval(charger, 3000);

// l'écran de la télé ne doit pas se mettre en veille pendant la soirée
let verrouEcran = null;
async function garderAllume() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible' || verrouEcran) return;
    verrouEcran = await navigator.wakeLock.request('screen');
    document.body.classList.add('eveille');
    verrouEcran.addEventListener('release', () => { verrouEcran = null; document.body.classList.remove('eveille'); });
  } catch (e) {}
}
garderAllume();
document.addEventListener('visibilitychange', garderAllume);
document.addEventListener('pointerdown', garderAllume);
setInterval(garderAllume, 60e3);

// ---------- Il n'en reste qu'un : séquence de fin (son fabriqué : choc d'épées, crépitements, accord grave) ----------
function sonFinal() {
  const ac = sonActif && audio(); if (!ac || ac.state !== 'running') return;
  const n = ac.currentTime, sortie = ac.createGain(); sortie.gain.value = 0.8; sortie.connect(ac.destination);
  const bruit = (duree) => { const b = ac.createBuffer(1, ac.sampleRate * duree, ac.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; const s = ac.createBufferSource(); s.buffer = b; return s; };
  // choc d'épées : partiels métalliques qui résonnent
  [2093, 3271, 4519, 5987, 7310].forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, n); g.gain.linearRampToValueAtTime(0.18 / (i + 1), n + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, n + 1.8 - i * 0.2);
    o.connect(g); g.connect(sortie); o.start(n); o.stop(n + 2);
  });
  const cl = bruit(0.15), hp = ac.createBiquadFilter(), gc = ac.createGain(); hp.type = 'highpass'; hp.frequency.value = 2500;
  gc.gain.setValueAtTime(0.6, n); gc.gain.exponentialRampToValueAtTime(0.001, n + 0.15); cl.connect(hp); hp.connect(gc); gc.connect(sortie); cl.start(n);
  // crépitements électriques, de plus en plus serrés
  for (let k = 0; k < 46; k++) {
    const t0 = n + 0.7 + Math.pow(k / 46, 0.7) * 3.6, s = bruit(0.06), bp = ac.createBiquadFilter(), g = ac.createGain();
    bp.type = 'bandpass'; bp.frequency.value = 2500 + Math.random() * 4500; bp.Q.value = 3;
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.25 + Math.random() * 0.35, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05 + Math.random() * 0.05);
    s.connect(bp); bp.connect(g); g.connect(sortie); s.start(t0);
  }
  const bz = ac.createOscillator(), gb = ac.createGain(), lp = ac.createBiquadFilter(); bz.type = 'sawtooth'; bz.frequency.value = 55; lp.type = 'lowpass'; lp.frequency.value = 900;
  gb.gain.setValueAtTime(0.0001, n + 0.7); gb.gain.linearRampToValueAtTime(0.12, n + 2.5); gb.gain.exponentialRampToValueAtTime(0.0001, n + 4.6);
  bz.connect(lp); lp.connect(gb); gb.connect(sortie); bz.start(n + 0.7); bz.stop(n + 4.7);
  // accord grave et long (la mineur)
  const filtre = ac.createBiquadFilter(); filtre.type = 'lowpass'; filtre.frequency.value = 1400; filtre.connect(sortie);
  [55, 110, 164.8, 220, 261.6, 329.6].forEach((f, i) => [-3, 3].forEach(det => {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = i < 2 ? 'sawtooth' : 'triangle'; o.frequency.value = f; o.detune.value = det;
    g.gain.setValueAtTime(0.0001, n + 1.6); g.gain.linearRampToValueAtTime(0.05, n + 3.4); g.gain.setValueAtTime(0.05, n + 7); g.gain.exponentialRampToValueAtTime(0.0001, n + 11);
    o.connect(g); g.connect(filtre); o.start(n + 1.6); o.stop(n + 11.2);
  }));
}
function finale(t) {
  const seul = t.bilan && t.bilan.survivants && t.bilan.survivants.length === 1;
  sonFinal(); setTimeout(tonnerre, 300);
  for (let i = 0; i < 9; i++) corbeau(i * 0.2);
  const f = document.createElement('div'); f.className = 'flash'; f.style.animationDuration = '9s';
  f.innerHTML = '<div class="carton"><div class="t">' + (seul ? 'Il n\'en reste qu\'un' : 'La chasse est terminée') + '</div></div>';
  document.body.appendChild(f); setTimeout(() => f.remove(), 9500);
}
