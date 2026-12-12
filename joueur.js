// Killer — page joueur
const BORNE = PARAMS.has('borne');           // téléphone partagé : rien n'est retenu, déconnexion auto
const CLE_LS = 'killer_' + PARTIE;
let moi = null;                                // {id, code, nom}
let D = null;                                  // dernier état reçu
let montre = false, timerCache = null, enCours = false, dernierActif = Date.now();
let memo = {};                                 // borne : mémoire vive seulement

const lire = k => { if (BORNE) return memo[k]; try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const ecrire = (k, v) => { if (BORNE) { memo[k] = v; return; } try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const effacer = k => { if (BORNE) { delete memo[k]; return; } try { localStorage.removeItem(k); } catch (e) {} };

const app = $('#app');
const ERR = { code: 'Code incorrect', bloque: 'Trop d\'essais : réessaie dans 5 minutes', pas_inscrit: 'Ton code a été réinitialisé : choisis-en un nouveau', inconnu: 'Joueur inconnu' };

function deconnecter(msg) {
  moi = null; D = null; effacer(CLE_LS); effacer(CLE_LS + '_cible'); montre = false;
  const al = $('.alerte'); if (al) al.remove(); cleRendu = '';
  ecranNoms(msg);
}

// ---------- Choix du nom / inscription ----------
async function ecranNoms(msg) {
  let r;
  try { r = await rpc('killer_noms', { p_partie: PARTIE }); } catch (e) { app.innerHTML = '<p class="etat rouge">Connexion impossible. Vérifie ton réseau puis recharge la page.</p>'; return; }
  const js = r.joueurs || [];
  app.innerHTML = (msg ? '<p class="etat">' + esc(msg) + '</p>' : '') +
    (BORNE ? '<p class="etat">Téléphone partagé : tu seras déconnecté·e automatiquement après 1 minute.</p>' : '') +
    '<h2 style="font-size:22px;margin:6px 0 10px">Qui es-tu ?</h2>' +
    '<div class="noms">' + js.map(j => '<button class="nom ' + (j.inscrit ? 'inscrit' : '') + '" data-id="' + j.id + '" data-nom="' + esc(j.nom) + '" data-ins="' + (j.inscrit ? 1 : 0) + '">' +
      esc(j.nom) + '<small>' + (j.inscrit ? 'inscrit·e · se connecter' : 'pas encore inscrit·e') + '</small></button>').join('') + '</div>' +
    '<p class="muted centre" style="font-size:14px">Ton nom n\'y est pas ? Demande à David de t\'ajouter.</p>' +
    (TEST ? '<div class="carte"><b>Test :</b> les faux joueurs ont le code 0000.<select id="test-qui"><option value="">Jouer en tant que…</option>' +
      js.filter(j => j.inscrit).map(j => '<option value="' + j.id + '">' + esc(j.nom) + '</option>').join('') + '</select></div>' : '');
  app.querySelectorAll('.nom').forEach(b => b.onclick = () => ecranCode(+b.dataset.id, b.dataset.nom, b.dataset.ins === '1'));
  const tq = $('#test-qui'); if (tq) tq.onchange = () => { if (!tq.value) return; const o = tq.selectedOptions[0]; connecter(+tq.value, o.textContent, '0000'); };
}

function ecranCode(id, nom, inscrit, erreur) {
  app.innerHTML = '<div class="carte"><h2 style="font-size:26px">' + esc(nom) + '</h2>' +
    (inscrit ? '<p>Entre ton code à 4 chiffres.</p><input class="code" id="c1" inputmode="numeric" maxlength="4" autocomplete="off">'
      : '<p>Choisis un code secret à 4 chiffres. Retiens-le : il te servira si tu changes de téléphone.</p>' +
        '<input class="code" id="c1" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="····">' +
        '<p class="muted" style="margin:6px 0 0">Encore une fois :</p><input class="code" id="c2" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="····">') +
    (erreur ? '<p class="etat rouge">' + esc(erreur) + '</p>' : '') +
    '<button class="btn rouge" id="ok">' + (inscrit ? 'Me connecter' : 'Je m\'inscris') + '</button>' +
    '<button class="btn discret" id="retour">Ce n\'est pas moi</button></div>';
  setTimeout(() => $('#c1').focus(), 50);
  $('#retour').onclick = () => ecranNoms();
  $('#ok').onclick = async () => {
    const c1 = $('#c1').value.trim();
    if (!/^\d{4}$/.test(c1)) return ecranCode(id, nom, inscrit, 'Le code doit faire 4 chiffres');
    if (!inscrit) {
      if ($('#c2').value.trim() !== c1) return ecranCode(id, nom, inscrit, 'Les deux codes ne sont pas identiques');
      try {
        const r = await rpc('killer_inscrire', { p_partie: PARTIE, p_id: id, p_code: c1 });
        if (!r.ok) return ecranCode(id, nom, inscrit, r.err);
      } catch (e) { return ecranCode(id, nom, inscrit, 'Problème de connexion, réessaie'); }
    }
    connecter(id, nom, c1, () => ecranCode(id, nom, inscrit, 'Code incorrect'));
  };
}

async function connecter(id, nom, code, siErreur) {
  try {
    const r = await rpc('killer_moi', { p_id: id, p_code: code });
    if (!r.ok) { if (siErreur && r.err === 'code') return siErreur(); return ecranCode(id, nom, r.err !== 'pas_inscrit', ERR[r.err] || r.err); }
    moi = { id, code, nom }; ecrire(CLE_LS, moi); recu(r);
  } catch (e) { toast('Problème de connexion'); }
}

// ---------- Rafraîchissement ----------
async function rafraichir() {
  if (!moi || enCours || document.hidden) return;
  if (BORNE && Date.now() - dernierActif > 60000) return deconnecter('Déconnecté·e automatiquement.');
  enCours = true;
  try {
    const r = await rpc('killer_moi', { p_id: moi.id, p_code: moi.code });
    if (!r.ok) { if (r.err === 'code' || r.err === 'pas_inscrit' || r.err === 'inconnu') deconnecter(ERR[r.err]); }
    else recu(r);
  } catch (e) { /* réseau : on réessaie au prochain tour */ }
  enCours = false;
}

function recu(r) {
  const avant = D; D = r;
  // nouvelle cible ?
  const derniere = lire(CLE_LS + '_cible');
  if (r.cible && derniere !== r.cible) { if (derniere) { D.nouvelle = true; vibrer([200, 100, 200]); } ecrire(CLE_LS + '_cible', r.cible); }
  else if (avant && avant.nouvelle && r.cible === derniere) D.nouvelle = true;
  if (r.contre_moi && !(avant && avant.contre_moi)) vibrer([400, 150, 400]);
  dessiner();
}
const vibrer = m => { try { navigator.vibrate && navigator.vibrate(m); } catch (e) {} };

// ---------- Affichage ----------
let cleRendu = '';
function dessiner() {
  const r = D; if (!r) return;
  const cle = JSON.stringify(r) + montre;
  if (cle === cleRendu && app.querySelector('#sortir')) return;   // rien n'a changé : on ne redessine pas
  cleRendu = cle;
  let h = '';
  if (r.etat === 'inscription') {
    h = '<div class="carte centre"><h2 style="font-size:28px">C\'est noté, ' + esc(r.nom) + ' !</h2>' +
      '<p>La partie sera lancée pendant la soirée. Garde cette page : ta cible et ta mission apparaîtront ici.</p>' +
      '<p class="muted">' + r.nb_inscrits + ' joueur' + (r.nb_inscrits > 1 ? 's' : '') + ' inscrit' + (r.nb_inscrits > 1 ? 's' : '') + '</p></div>';
  } else if (r.etat === 'finie') {
    h = bilanHtml(r);
  } else if (r.statut !== 'vivant') {
    h = '<div class="carte centre"><h2 style="font-size:30px;color:var(--rouge2)">' + (r.statut === 'parti' ? 'Tu as quitté la partie' : 'Tu es éliminé·e') + '</h2>' +
      (r.elimine_par ? '<p>par ' + esc(r.elimine_par) + '</p>' : '') +
      '<p>Tes éliminations : ' + r.kills + '</p><p class="muted">Suis la suite de la partie sur l\'écran télé.</p></div>';
  } else if (!r.cible) {
    h = '<div class="carte centre"><p>Tu es inscrit·e, mais pas encore dans la partie. Ta cible arrive dans quelques secondes…</p></div>';
  } else {
    const md = r.ma_demande;
    h = (r.nouvelle ? '<div class="nouvelle">Nouvelle cible !</div>' : '') +
      '<div class="cible">' + (montre
        ? '<div class="lbl">Ta cible</div><div class="qui">' + esc(r.cible) + '</div><div class="lbl">Ta mission</div><div class="quoi">' + esc(r.mission) + '</div>'
        : '<div class="lbl">Ta cible et ta mission</div><div class="cache">••••</div>') +
      '<button class="btn ' + (montre ? 'discret' : 'plein') + '" id="montrer" style="margin-bottom:0">' + (montre ? 'Cacher' : 'Montrer') + '</button></div>' +
      '<div class="score"><span>' + esc(r.nom) + '</span><span>Éliminations : ' + r.kills + '</span></div>' +
      (md && md.etat === 'attente' ? '<p class="etat">En attente : ' + esc(md.victime) + ' doit confirmer sur son téléphone.</p>' : '') +
      (md && md.etat === 'contestee' ? '<p class="etat">' + esc(md.victime) + ' conteste. L\'organisateur va trancher.</p>' : '') +
      (md && md.etat === 'refusee' ? '<div class="etat rouge">L\'organisateur a refusé ton élimination de ' + esc(md.victime) + '. Ta cible ne change pas.<button class="btn petit" id="vu">Compris</button></div>' : '') +
      (!md || md.etat === 'refusee' ? '<button class="btn rouge" id="tue">J\'ai éliminé ma cible</button>' : '') +
      (r.a_accuse ? '<p class="muted centre">Tu as déjà utilisé ton accusation.</p>' : '<button class="btn" id="accuse">Accuser mon tueur</button>');
  }
  h += '<div class="pied"><button class="btn petit discret" id="sortir">' + (BORNE ? 'Me déconnecter' : 'Ce n\'est pas moi') + '</button></div>';
  app.innerHTML = h;

  // alerte plein écran : quelqu'un dit m'avoir éliminé·e
  let al = $('.alerte');
  const cleAl = r.contre_moi && r.statut === 'vivant' && r.etat === 'en_cours' ? JSON.stringify(r.contre_moi) : '';
  if (al && al.dataset.k !== cleAl) { al.remove(); al = null; }
  if (cleAl && !al) {
    al = document.createElement('div'); al.className = 'alerte'; al.dataset.k = cleAl;
    al.innerHTML = r.contre_moi.etat === 'contestee'
      ? '<h2>Contestation envoyée</h2><p>' + esc(r.contre_moi.tueur) + ' dit t\'avoir éliminé·e. L\'organisateur va trancher. En attendant, tu ne peux rien faire.</p>'
      : '<h2>Aïe…</h2><p style="font-size:20px">' + esc(r.contre_moi.tueur) + ' dit t\'avoir éliminé·e avec la mission :</p><div class="mission">' + esc(r.contre_moi.mission) + '</div>' +
        '<button class="btn plein" id="conf">Oui, c\'est vrai</button><button class="btn" id="cont">Non, je conteste</button>';
    document.body.appendChild(al);
    const c1 = $('#conf'), c2 = $('#cont');
    if (c1) c1.onclick = () => repondre(true);
    if (c2) c2.onclick = () => repondre(false);
  }

  const b = id => document.getElementById(id);
  if (b('montrer')) b('montrer').onclick = () => {
    montre = !montre; if (montre) D.nouvelle = false;
    clearTimeout(timerCache); if (montre) timerCache = setTimeout(() => { montre = false; dessiner(); }, 15000);
    dessiner();
  };
  if (b('tue')) b('tue').onclick = eliminer;
  if (b('accuse')) b('accuse').onclick = accuser;
  if (b('vu')) b('vu').onclick = async () => { await rpc('killer_vu_refus', { p_id: moi.id, p_code: moi.code }).catch(() => {}); rafraichir(); };
  b('sortir').onclick = () => deconnecter();
}

function bilanHtml(r) {
  const bl = r.bilan || { survivants: [], classement: [] };
  const top = bl.classement[0];
  return '<div class="carte centre"><h2 style="font-size:30px">Partie terminée</h2>' +
    (bl.survivants.length ? '<p style="font-size:20px">' + (bl.survivants.length > 1 ? 'Survivants' : 'Survivant') + ' : <b>' + bl.survivants.map(esc).join(', ') + '</b></p>' : '') +
    (top && top.kills ? '<p style="font-size:20px">Meilleur tueur : ' + esc(top.nom) + ' (' + top.kills + ')</p>' : '') +
    '<p class="muted">Tes éliminations : ' + r.kills + '</p></div>' +
    '<div class="carte"><h3>Classement des tueurs</h3><ol class="classement">' +
    bl.classement.map(c => '<li><span>' + esc(c.nom) + (c.vivant ? ' 🏆' : '') + '</span><span>' + c.kills + '</span></li>').join('') + '</ol></div>';
}

async function eliminer() {
  const ok = await fenetre('<h3>Mission réussie ?</h3><p>' + esc(D.cible) + ' va devoir confirmer sur son téléphone.</p>',
    [{ t: 'Oui, je l\'ai eu·e', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }]);
  if (!ok) return;
  try { const r = await rpc('killer_eliminer', { p_id: moi.id, p_code: moi.code }); if (!r.ok) toast(r.err); } catch (e) { toast('Problème de connexion'); }
  montre = false; rafraichir();
}

async function accuser() {
  const choix = await fenetre('<h3>Qui te vise ?</h3><p>Une seule accusation par partie. Si tu te trompes, tu es éliminé·e.</p>' +
    '<select><option value="">Choisis un joueur…</option>' + D.vivants.map(v => '<option value="' + v.id + '">' + esc(v.nom) + '</option>').join('') + '</select>',
    [{ t: 'Accuser', v: 'champ', cls: 'rouge' }, { t: 'Annuler', v: null, cls: 'discret' }]);
  if (!choix) return;
  const nom = (D.vivants.find(v => v.id === +choix) || {}).nom;
  const sur = await fenetre('<h3>Tu es sûr·e ?</h3><p>Tu accuses ' + esc(nom) + '.</p>', [{ t: 'Oui, j\'accuse', v: true, cls: 'rouge' }, { t: 'Non', v: false, cls: 'discret' }]);
  if (!sur) return;
  try {
    const r = await rpc('killer_accuser', { p_id: moi.id, p_code: moi.code, p_suspect: +choix });
    if (!r.ok) toast(r.err);
    else if (r.juste) await fenetre('<h3>Bien vu !</h3><p>' + esc(r.nom) + ' était ton tueur : il ou elle est éliminé·e.</p>');
    else await fenetre('<h3>Raté…</h3><p>' + esc(r.nom) + ' n\'était pas ton tueur. Tu es éliminé·e.</p>');
  } catch (e) { toast('Problème de connexion'); }
  rafraichir();
}

async function repondre(oui) {
  if (!oui) {
    const s = await fenetre('<h3>Contester ?</h3><p>L\'organisateur tranchera.</p>', [{ t: 'Oui, je conteste', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }]);
    if (!s) return;
  }
  try { const r = await rpc('killer_repondre', { p_id: moi.id, p_code: moi.code, p_demande: D.contre_moi.id, p_confirme: oui }); if (!r.ok) toast(r.err); } catch (e) { toast('Problème de connexion'); }
  rafraichir();
}

// ---------- Démarrage ----------
['click', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, () => { dernierActif = Date.now(); }, { passive: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden && montre) { montre = false; dessiner(); } else rafraichir(); });
moi = lire(CLE_LS);
if (moi) rafraichir().then(() => { if (!D && moi) app.innerHTML = '<p class="centre muted">Connexion…</p>'; }); else ecranNoms();
setInterval(rafraichir, 3000);
