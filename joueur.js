// Killer — page joueur
const BORNE = PARAMS.has('borne');           // téléphone partagé : rien n'est retenu, déconnexion auto
const CLE_LS = 'killer_' + PARTIE;
let moi = null;                                // {id, code, nom}
let D = null;                                  // dernier état reçu
let montre = false, enCours = false, dernierActif = Date.now();
let memo = {};                                 // borne : mémoire vive seulement

const lire = k => { if (BORNE) return memo[k]; try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const ecrire = (k, v) => { if (BORNE) { memo[k] = v; return; } try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const effacer = k => { if (BORNE) { delete memo[k]; return; } try { localStorage.removeItem(k); } catch (e) {} };

const app = $('#app');
const ERR = { code: 'Code incorrect', bloque: 'Trop d\'essais : réessaie dans 5 minutes', pas_inscrit: 'Ton code a été réinitialisé : retape ton prénom et choisis-en un nouveau', inconnu: 'Joueur inconnu' };

function deconnecter(msg) {
  moi = null; D = null; effacer(CLE_LS); effacer(CLE_LS + '_cible'); montre = false;
  cleRendu = '';
  ecranNoms(msg);
}

// ---------- Entrée : prénom tapé + code ----------
function ecranNoms(msg, nom, erreur, confirmer) {
  app.innerHTML = (msg ? '<p class="etat">' + esc(msg) + '</p>' : '') +
    (BORNE ? '<p class="etat">Téléphone partagé : tu seras déconnecté automatiquement après 1 minute.</p>' : '') +
    '<div class="carte">' +
    (confirmer
      ? '<h2 style="font-size:28px">Bienvenue, ' + esc(nom) + '</h2><p class="machine" style="line-height:1.45">C\'est ta première fois : retape ton code pour le confirmer, et retiens-le bien. Il te servira pour revenir, même depuis un autre téléphone.</p>' +
        '<input class="code" id="c2" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="····">'
      : '<div class="lbl">Ton prénom</div><input id="prenom" maxlength="30" autocomplete="given-name" autocapitalize="words" value="' + esc(nom || '') + '" placeholder="Ex. : Marie">' +
        '<div class="lbl" style="margin-top:10px">Ton code secret (4 chiffres)</div><input class="code" id="c1" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="····">' +
        '<p class="machine muted" style="font-size:13px;margin:6px 0 0">Première fois ? Choisis-le maintenant. Déjà inscrit ? Tape le tien.</p>') +
    (erreur ? '<p class="etat rouge">' + esc(erreur) + '</p>' : '') +
    '<button class="btn rouge" id="ok">' + (confirmer ? 'Je m\'inscris' : 'Entrer') + '</button>' +
    (confirmer ? '<button class="btn discret" id="retour">Ce n\'est pas moi</button>' : '') + '</div>' +
    (TEST ? '<div class="carte"><b class="machine">Test :</b> <span class="machine muted">les faux joueurs ont le code 0000.</span><select id="test-qui"><option value="">Jouer en tant que…</option></select></div>' : '');
  const champ = $(confirmer ? '#c2' : (nom ? '#c1' : '#prenom')); setTimeout(() => champ && champ.focus(), 50);
  const go = async () => {
    if (confirmer) {
      if ($('#c2').value.trim() !== confirmer) return ecranNoms(msg, nom, 'Ce n\'est pas le même code. Recommence.');
      try {
        const r = await rpc('killer_entrer', { p_partie: PARTIE, p_nom: nom, p_code: confirmer, p_creer: true });
        if (!r.ok) return ecranNoms(msg, nom, r.err);
        return connecter(r.id, r.nom, confirmer);
      } catch (e) { return ecranNoms(msg, nom, 'Problème de connexion, réessaie'); }
    }
    const n = $('#prenom').value.trim(), c = $('#c1').value.trim();
    if (n.length < 2) return ecranNoms(msg, n, 'Tape ton prénom');
    if (!/^\d{4}$/.test(c)) return ecranNoms(msg, n, 'Le code doit faire 4 chiffres');
    try {
      const r = await rpc('killer_entrer', { p_partie: PARTIE, p_nom: n, p_code: c, p_creer: false });
      if (r.ok) return connecter(r.id, r.nom, c);
      if (r.err === 'nouveau') return ecranNoms(msg, r.nom, null, c);
      if (r.err === 'pris') return ecranNoms(msg, n, 'Code incorrect pour « ' + r.nom + ' ». Si ce n\'est pas toi, ajoute l\'initiale de ton nom (ex. : ' + r.nom + ' M.).');
      return ecranNoms(msg, n, r.err);
    } catch (e) { return ecranNoms(msg, n, 'Problème de connexion, réessaie'); }
  };
  $('#ok').onclick = go;
  app.querySelectorAll('input').forEach(x => x.onkeydown = e => { if (e.key === 'Enter') go(); });
  if ($('#retour')) $('#retour').onclick = () => ecranNoms();
  const tq = $('#test-qui');
  if (tq) {
    rpc('killer_noms', { p_partie: PARTIE }).then(r => {
      tq.innerHTML += (r.joueurs || []).filter(j => j.inscrit).map(j => '<option value="' + j.id + '">' + esc(j.nom) + '</option>').join('');
    }).catch(() => {});
    tq.onchange = () => { if (!tq.value) return; const o = tq.selectedOptions[0]; connecter(+tq.value, o.textContent, '0000'); };
  }
}

async function connecter(id, nom, code) {
  try {
    const r = await rpc('killer_moi', { p_id: id, p_code: code });
    if (!r.ok) return ecranNoms(null, nom, ERR[r.err] || r.err);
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
  const derniere = lire(CLE_LS + '_cible'), actuelle = r.cible ? r.cible + '|' + r.mission : null;
  if (actuelle && derniere !== actuelle) {
    if (derniere) { D.nouvelle = derniere.split('|')[0] === r.cible ? 'mission' : 'cible'; vibrer([200, 100, 200]); }
    ecrire(CLE_LS + '_cible', actuelle);
  } else if (avant && avant.nouvelle && actuelle === derniere) D.nouvelle = avant.nouvelle;
  if (r.contre_moi && !(avant && avant.contre_moi)) vibrer([400, 150, 400]);
  dessiner();
}
const vibrer = m => { try { navigator.vibrate && navigator.vibrate(m); } catch (e) {} };

// ---------- Affichage ----------
const FMT = d => { const x = new Date(d); return x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + ' à ' + x.getHours() + ' h' + (x.getMinutes() ? ' ' + String(x.getMinutes()).padStart(2, '0') : ''); };
let cleRendu = '';
function dessiner() {
  const r = D; if (!r) return;
  const cle = JSON.stringify(r) + montre;
  if (cle === cleRendu && app.querySelector('#sortir')) return;   // rien n'a changé : on ne redessine pas
  cleRendu = cle;
  const tete = '<div class="qui">' + esc(r.nom) + '</div>';
  const victimes = r.victimes && r.victimes.length ? '<div class="lbl" style="margin-top:18px">Tes victimes · ' + r.victimes.length + '</div><div class="victimes">' + r.victimes.map(v => '<s>' + esc(v) + '</s>').join('') + '</div>' : '';
  let h = '';
  if (r.etat === 'inscription' && r.statut === 'parti') {
    h = tete + '<div class="carte centre"><p class="machine">Tu as indiqué que tu ne jouerais pas. Changé d\'avis ? Préviens David.</p></div>';
  } else if (r.etat === 'inscription') {
    const mm = r.mes_missions || [];
    h = tete + '<div class="reste">' + r.nb_inscrits + ' inscrit' + (r.nb_inscrits > 1 ? 's' : '') + ' · lancement vendredi</div>' +
      '<div class="carte"><div class="lbl">Tes façons de tuer · ' + mm.length + '/3</div>' +
      '<p class="machine" style="font-size:14px;line-height:1.45;margin:8px 0">Propose jusqu\'à 3 missions : une action à faire faire à quelqu\'un sans qu\'il se méfie, réalisable par un enfant, pendant la soirée. Elles partent dans la boîte du tirage au sort, et personne ne verra qui les a écrites. Tu ne les recevras jamais contre toi.</p>' +
      mm.map(m => '<div class="ma-mission"><span>' + esc(m.texte) + '</span><button class="btn petit discret" data-modif="' + m.id + '">modifier</button></div>').join('') +
      (mm.length < 3 ? '<textarea id="nv-mission" rows="2" maxlength="200" placeholder="Lui faire…"></textarea><button class="btn plein" id="ajout-mission">Ajouter à la boîte</button>' : '') +
      '<details style="margin-top:10px"><summary>Besoin d\'idées ?</summary><ul>' + EXEMPLES.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></details></div>' +
      '<p class="machine muted centre" style="font-size:13px">Vendredi, tu recevras un e-mail : ta cible et ta mission apparaîtront ici.</p>' +
      '<button class="mini" id="abandon">Je ne jouerai pas</button>';
  } else if (r.etat === 'finie') {
    h = tete + bilanHtml(r) + victimes;
  } else if (r.statut !== 'vivant') {
    h = tete + '<div class="carte centre"><div class="grand">' + (r.statut === 'parti' ? 'Tu as quitté la partie' : 'Tu as été éliminé' + (r.elimine_par ? '' : '')) + '</div>' +
      (r.elimine_par ? '<p class="machine">par ' + esc(r.elimine_par) + '</p>' : '') +
      '<p class="machine muted">Ils sont encore ' + r.en_jeu + ' sur ' + r.total + '. La suite se joue sur l\'écran télé.</p></div>' + victimes;
  } else if (!r.cible) {
    h = tete + '<div class="carte centre"><p class="machine">Tu es inscrit, mais pas encore dans la partie. Ta cible arrive dans quelques secondes…</p></div>';
  } else {
    const md = r.ma_demande, dc = r.contre_moi, bloque = !r.ouvert || !!dc;
    h = tete + '<div class="reste">' + (r.en_jeu === r.total ? 'Ils sont <b>' + r.total + '</b> en jeu' : 'Ils sont encore <b>' + r.en_jeu + '</b> sur ' + r.total) + '</div>' +
      (dc && dc.etat === 'attente' ? '<button class="btn alerte-btn" id="alerte">☠ Quelqu\'un prétend t\'avoir eu.<span>Appuie pour voir qui</span></button>' : '') +
      (dc && dc.etat === 'contestee' ? '<p class="etat rouge">Tu as contesté l\'élimination de ' + esc(dc.tueur) + '. L\'organisateur va trancher ; en attendant, tu ne peux rien faire.</p>' : '') +
      (r.nouvelle ? '<div class="nouvelle">— nouvelle ' + (r.nouvelle === 'mission' ? 'mission' : 'cible') + ' —</div>' : '') +
      '<div class="carte mission-carte">' + (montre
        ? '<div class="lbl">Ta cible</div><div class="cible">' + esc(r.cible) + '</div><div class="lbl" style="margin-top:12px">Ta mission</div><div class="mission">' + esc(r.mission) + '</div>' +
          '<div class="lbl" style="margin-top:12px;opacity:.6">relâche pour cacher</div>'
        : '<div class="lbl">Ta mission actuelle</div><button class="tenir" id="tenir">Garde le doigt appuyé pour voir</button>') + '</div>' +
      (r.echanges_restants > 0 && !(md && md.etat !== 'refusee') ? '<button class="mini" id="echange" style="margin-top:-4px">Échanger ma mission (' + r.echanges_restants + ' restant' + (r.echanges_restants > 1 ? 's' : '') + ')</button>' : '') +
      (md && md.etat === 'attente' ? '<p class="etat">En attente : ' + esc(md.victime) + ' doit confirmer sur son téléphone.</p>' : '') +
      (md && md.etat === 'contestee' ? '<p class="etat">' + esc(md.victime) + ' conteste. L\'organisateur va trancher.</p>' : '') +
      (md && md.etat === 'refusee' ? '<div class="etat rouge">L\'organisateur a refusé ton élimination de ' + esc(md.victime) + '. Ta cible ne change pas.<br><button class="btn petit" id="vu">Compris</button></div>' : '') +
      '<button class="btn rouge" id="tue" ' + (bloque || (md && md.etat !== 'refusee') ? 'disabled' : '') + '>J\'ai éliminé ma cible</button>' +
      (r.a_accuse ? '<p class="machine muted centre">Tu as déjà utilisé ton accusation.</p>' : '<button class="btn" id="accuse" ' + (bloque ? 'disabled' : '') + '>Accuser mon tueur</button>') +
      (!r.ouvert && r.ouverture ? '<div class="verrou">' + (auSignal(r.ouverture) ? 'La chasse ouvrira pendant la soirée, au signal de l\'organisateur.' : 'La chasse ouvre ' + esc(FMT(r.ouverture)) + '.') + '<br>D\'ici là, prépare-toi… discrètement.</div>' : '') +
      victimes + '<button class="mini" id="abandon">Abandonner la partie</button>';
  }
  h += '<div class="centre"><button class="mini" id="sortir" style="display:inline-block">' + (BORNE ? 'Me déconnecter' : 'Ce n\'est pas moi') + '</button></div>';
  app.innerHTML = h;

  const b = id => document.getElementById(id);
  const tenir = b('tenir');
  if (tenir) {
    const voir = e => { e.preventDefault(); montre = true; D.nouvelle = false; dessiner(); };
    tenir.addEventListener('pointerdown', voir);
    tenir.addEventListener('contextmenu', e => e.preventDefault());
  }
  if (b('alerte')) b('alerte').onclick = repondreFenetre;
  if (b('tue')) b('tue').onclick = eliminer;
  if (b('accuse')) b('accuse').onclick = accuser;
  if (b('abandon')) b('abandon').onclick = abandonner;
  if (b('echange')) b('echange').onclick = echanger;
  if (b('ajout-mission')) b('ajout-mission').onclick = async () => {
    const t = b('nv-mission').value.trim(); if (!t) return;
    try { const x = await rpc('killer_proposer', { p_id: moi.id, p_code: moi.code, p_mission: null, p_texte: t }); if (!x.ok) toast(x.err); else toast('Ajoutée à la boîte'); } catch (e) { toast('Problème de connexion'); }
    rafraichir();
  };
  app.querySelectorAll('[data-modif]').forEach(x => x.onclick = () => modifierMission(+x.dataset.modif));
  if (b('vu')) b('vu').onclick = async () => { await rpc('killer_vu_refus', { p_id: moi.id, p_code: moi.code }).catch(() => {}); rafraichir(); };
  b('sortir').onclick = () => deconnecter();
}
// on cache dès que le doigt se relève, où qu'il soit
['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'blur'].forEach(ev => (ev === 'blur' ? window : document).addEventListener(ev, () => { if (montre) { montre = false; dessiner(); } }));
document.addEventListener('contextmenu', e => { if (montre) e.preventDefault(); });

function bilanHtml(r) {
  const bl = r.bilan || { survivants: [], classement: [] };
  const top = bl.classement[0];
  const v = bl.vainqueurs || [];
  return '<div class="carte centre"><div class="grand">Fin de la partie</div>' +
    (v.length ? '<div class="lbl">' + (v.length > 1 ? 'Vainqueurs ex æquo' : 'Vainqueur') + '</div><div class="cible" style="font-size:36px">' + v.map(esc).join(', ') + '</div>' +
      '<p class="machine muted">' + (bl.kills_vainqueur || 0) + ' élimination' + (bl.kills_vainqueur > 1 ? 's' : '') + ', toujours en vie</p>' : '') +
    (bl.survivants.length > v.length ? '<p class="machine" style="font-size:14px">Survivants : ' + bl.survivants.map(esc).join(', ') + '</p>' : '') + '</div>' +
    '<div class="carte"><div class="lbl">Classement des tueurs</div><ol class="classement">' +
    bl.classement.map(c => '<li><span>' + esc(c.nom) + (c.vivant ? ' ☾' : '') + '</span><span>' + c.kills + '</span></li>').join('') + '</ol></div>';
}

async function repondreFenetre() {
  const dc = D.contre_moi; if (!dc) return;
  const c = await fenetre('<h3>' + esc(dc.tueur) + '</h3><p>prétend t\'avoir éliminé avec la mission :</p><p style="color:var(--os);font-size:18px">' + esc(dc.mission) + '</p>',
    [{ t: 'Oui, c\'est vrai', v: 'oui', cls: 'plein' }, { t: 'Non, je conteste', v: 'non', cls: 'rouge' }, { t: 'Plus tard', v: null, cls: 'discret' }]);
  if (c === 'oui') repondre(true); else if (c === 'non') repondre(false);
}

const EXEMPLES = ['Lui faire tenir un meeple', 'Trinquer avec lui ou elle', 'Lui faire dire « échec et mat »', 'Lui faire te servir à boire', 'Lui faire lancer un dé que tu lui tends', 'Lui faire te raconter une blague'];

async function modifierMission(id) {
  const m = (D.mes_missions || []).find(x => x.id === id); if (!m) return;
  const t = await fenetre('<h3>Ta mission</h3><textarea rows="3" maxlength="200" style="font-family:Elite,monospace;font-size:16px">' + esc(m.texte) + '</textarea>',
    [{ t: 'Enregistrer', v: 'champ', cls: 'plein' }, { t: 'Supprimer', v: '__suppr', cls: 'rouge' }, { t: 'Annuler', v: null, cls: 'discret' }]);
  if (t == null) return;
  try { const x = await rpc('killer_proposer', { p_id: moi.id, p_code: moi.code, p_mission: id, p_texte: t === '__suppr' ? '' : t }); if (!x.ok) toast(x.err); } catch (e) { toast('Problème de connexion'); }
  rafraichir();
}

async function echanger() {
  const n = D.echanges_restants;
  const ok = await fenetre('<h3>Échanger ta mission ?</h3><p>Tu en tires une autre au hasard dans la boîte. Il te restera ' + (n - 1) + ' échange' + (n - 1 > 1 ? 's' : '') + ' pour toute la partie.</p>',
    [{ t: 'Échanger', v: true, cls: 'plein' }, { t: 'Annuler', v: false, cls: 'discret' }]);
  if (!ok) return;
  try { const r = await rpc('killer_echanger', { p_id: moi.id, p_code: moi.code }); if (!r.ok) toast(r.err); else toast('Nouvelle mission : garde le doigt appuyé pour la voir'); } catch (e) { toast('Problème de connexion'); }
  rafraichir();
}

async function abandonner() {
  const enJeu = D.etat === 'en_cours';
  const ok = await fenetre('<h3>' + (enJeu ? 'Abandonner ?' : 'Ne pas jouer ?') + '</h3><p>' + (enJeu ? 'Ton tueur récupère ta cible et ta mission, sans que ça compte comme une élimination. Impossible de revenir en arrière.' : 'Ton nom sera retiré de la partie.') + '</p>',
    [{ t: enJeu ? 'Oui, j\'abandonne' : 'Oui, je ne joue pas', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }]);
  if (!ok) return;
  try { const r = await rpc('killer_abandonner', { p_id: moi.id, p_code: moi.code }); if (!r.ok) toast(r.err); } catch (e) { toast('Problème de connexion'); }
  rafraichir();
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
    '<select><option value="">Choisis un joueur…</option>' + D.suspects.map(v => '<option value="' + v.id + '">' + esc(v.nom) + '</option>').join('') + '</select>',
    [{ t: 'Accuser', v: 'champ', cls: 'rouge' }, { t: 'Annuler', v: null, cls: 'discret' }]);
  if (!choix) return;
  const nom = (D.suspects.find(v => v.id === +choix) || {}).nom;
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
  try { const r = await rpc('killer_repondre', { p_id: moi.id, p_code: moi.code, p_demande: D.contre_moi.id, p_confirme: oui }); if (!r.ok) toast(r.err); } catch (e) { toast('Problème de connexion'); }
  rafraichir();
}

// ---------- Démarrage ----------
['click', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, () => { dernierActif = Date.now(); }, { passive: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden && montre) { montre = false; dessiner(); } else rafraichir(); });
moi = lire(CLE_LS);
if (moi) rafraichir().then(() => { if (!D && moi) app.innerHTML = '<p class="centre muted">Connexion…</p>'; }); else ecranNoms();
setInterval(rafraichir, 3000);
