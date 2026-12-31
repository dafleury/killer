// Killer — page joueur
const BORNE = PARAMS.has('borne');           // téléphone partagé : rien n'est retenu, déconnexion auto
const CLE_LS = 'killer2_' + PARTIE;
// mémoire « déjà vu » rangée par joueur (plusieurs joueurs dans un même navigateur ne se gênent pas)
const cleVu = k => CLE_LS + '_' + k + '_' + (moi ? (moi.profil || 'j' + moi.id) : '');         // v2 : on retient le profil (permanent), plus la ligne de joueur
let moi = null;                                // {profil, code, nom, id = ligne de joueur dans la partie en cours}
let editionMissions = false;                   // « Modifier mes façons de tuer »
let D = null;                                  // dernier état reçu
let montre = false, enCours = false, dernierActif = Date.now();
let memo = {};                                 // borne : mémoire vive seulement

const lire = k => { if (BORNE) return memo[k]; try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const ecrire = (k, v) => { if (BORNE) { memo[k] = v; return; } try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const effacer = k => { if (BORNE) { delete memo[k]; return; } try { localStorage.removeItem(k); } catch (e) {} };

const app = $('#app');
const ERR = { code: 'Code incorrect', bloque: 'Trop d\'essais : réessaie dans 5 minutes', pas_inscrit: 'Ton code a été réinitialisé : retape ton prénom et choisis-en un nouveau', inconnu: 'Joueur inconnu' };

function deconnecter(msg) {
  moi = null; D = null; effacer(CLE_LS); effacer(CLE_LS + '_cible'); montre = false; editionMissions = false;
  cleRendu = ''; cleHors = '';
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
      : '<div class="lbl">Ton prénom</div><input id="prenom" maxlength="30" autocomplete="given-name" autocapitalize="words" value="' + esc(nom || '') + '">' +
        '<div class="lbl" style="margin-top:10px">Choisis ton code secret (4 chiffres)</div><input class="code" id="c1" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="····">' +
        '<p class="machine muted" style="font-size:13px;margin:6px 0 0">Première fois : invente 4 chiffres. Déjà venu : retape les mêmes.</p>') +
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
        return connecter(r.profil, r.nom, confirmer);
      } catch (e) { return ecranNoms(msg, nom, 'Problème de connexion, réessaie'); }
    }
    const n = $('#prenom').value.trim(), c = $('#c1').value.trim();
    if (n.length < 2) return ecranNoms(msg, n, 'Tape ton prénom');
    if (!/^\d{4}$/.test(c)) return ecranNoms(msg, n, 'Le code doit faire 4 chiffres');
    try {
      const r = await rpc('killer_entrer', { p_partie: PARTIE, p_nom: n, p_code: c, p_creer: false });
      if (r.ok) return connecter(r.profil, r.nom, c);
      if (r.err === 'nouveau') {
        const x = await rpc('killer_entrer', { p_partie: PARTIE, p_nom: r.nom, p_code: c, p_creer: true });
        return x.ok ? connecter(x.profil, x.nom, c) : ecranNoms(msg, n, x.err);
      }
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
    tq.onchange = () => { if (!tq.value) return; const o = tq.selectedOptions[0]; connecterDirect(+tq.value, o.textContent); };
  }
}

async function connecter(profil, nom, code) {
  moi = { profil, code, nom }; ecrire(CLE_LS, moi);
  enCours = false; await rafraichir();
}
// test : « jouer en tant que » un faux joueur (directement par sa ligne de joueur)
function connecterDirect(id, nom) { moi = { id, code: '0000', nom, direct: true }; ecrire(CLE_LS, moi); enCours = false; rafraichir(); }

// ---------- Rafraîchissement ----------
async function rafraichir() {
  if (!moi || enCours || document.hidden) return;
  if (BORNE && Date.now() - dernierActif > 60000) return deconnecter('Déconnecté·e automatiquement.');
  enCours = true;
  try {
    if (moi.direct) {
      const r = await rpc('killer_moi', { p_id: moi.id, p_code: moi.code });
      if (!r.ok) deconnecter(ERR[r.err] || r.err); else recu(r);
    } else {
      const a = await rpc('killer_accueil', { p_partie: PARTIE, p_profil: moi.profil, p_code: moi.code });
      if (!a.ok) { if (['code', 'pas_inscrit', 'inconnu'].includes(a.err)) deconnecter(ERR[a.err]); }
      else if (!a.partie || !a.joueur || a.renonce || !a.moi || !a.moi.ok) { D = null; ecranHorsPartie(a); const so = $('#sous'); if (so) so.textContent = a.partie ? a.partie.nom : ''; }
      else { moi.id = a.joueur; recu(a.moi); }
      const so = $('#sous'); if (so) so.textContent = a.partie ? a.partie.nom : '';
    }
  } catch (e) { /* réseau : on réessaie au prochain tour */ }
  enCours = false;
}

// Connecté, mais pas (ou plus) dans la partie en cours
let cleHors = '';
function ecranHorsPartie(a) {
  const k = JSON.stringify(a); if (k === cleHors && app.querySelector('#sortir')) return; cleHors = k; cleRendu = '';
  const p = a.partie;
  let h = '<div class="qui">' + esc(a.nom) + '</div><div class="centre"><button class="mini" id="sortir" style="display:inline-block;margin:0 0 8px;font-size:12px">' + (BORNE ? 'Me déconnecter' : 'Ce n\'est pas moi') + '</button></div>';
  if (!p) h += '<div class="carte centre"><p class="machine">Pas de partie en ce moment.<br>Tu seras prévenu de la prochaine.</p></div>';
  else if (p.etat === 'finie') h += '<div class="carte centre"><p class="machine">La partie « ' + esc(p.nom) + ' » est terminée.</p></div>';
  else h += '<div class="carte centre"><div class="lbl">' + (p.etat === 'en_cours' ? 'Partie en cours' : 'Nouvelle partie') + '</div><div class="grand">' + esc(p.nom) + '</div>' +
    '<button class="btn rouge" id="participer">' + (p.etat === 'en_cours' ? 'Rejoindre la partie en cours' : 'Je participe') + '</button></div>';
  app.innerHTML = h;
  if ($('#participer')) $('#participer').onclick = async () => {
    try { const r = await rpc('killer_participer', { p_partie: PARTIE, p_profil: moi.profil, p_code: moi.code }); if (!r.ok) toast(r.err); } catch (e) { toast('Problème de connexion'); }
    cleHors = ''; rafraichir();
  };
  $('#sortir').onclick = () => deconnecter();
}

function recu(r) {
  const avant = D; D = r;
  // nouvelle cible ?
  const derniere = lire(cleVu('cible')), actuelle = r.cible ? r.cible + '|' + r.mission : null;
  if (actuelle && derniere !== actuelle) {
    if (derniere) { D.nouvelle = derniere.split('|')[0] === r.cible ? 'mission' : 'cible'; vibrer([200, 100, 200]); }
    ecrire(cleVu('cible'), actuelle);
  } else if (avant && avant.nouvelle && actuelle === derniere) D.nouvelle = avant.nouvelle;
  if (r.contre_moi && lire(cleVu('rec')) !== String(r.contre_moi.id)) { ecrire(cleVu('rec'), String(r.contre_moi.id)); vibrer([400, 150, 400]); }
  dessiner();
  bandeauNotifs();
}
const vibrer = m => { try { navigator.vibrate && navigator.vibrate(m); } catch (e) {} eclair(); };
// éclair rouge à l'écran (marche aussi sur iPhone, qui ne sait pas vibrer)
function eclair() { const f = document.createElement('div'); f.className = 'eclair'; document.body.appendChild(f); setTimeout(() => f.remove(), 1600); }

// ---------- Affichage ----------
const FMT = d => { const x = new Date(d); return x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + ' à ' + x.getHours() + ' h' + (x.getMinutes() ? ' ' + String(x.getMinutes()).padStart(2, '0') : ''); };
let cleRendu = '';
function dessiner() {
  const r = D; if (!r) return;
  const cle = JSON.stringify(r) + montre + editionMissions;
  if (cle === cleRendu && app.querySelector('#sortir')) return;   // rien n'a changé : on ne redessine pas
  cleRendu = cle;
  const tete = '<div class="qui">' + esc(r.nom) + '</div><div class="centre"><button class="mini" id="sortir" style="display:inline-block;margin:0 0 8px;font-size:12px">' + (BORNE ? 'Me déconnecter' : 'Ce n\'est pas moi') + '</button></div>';
  const vd = r.victimes_det || (r.victimes || []).map(nom => ({ nom }));
  const victimes = vd.length ? '<div class="lbl" style="margin-top:18px">Tes victimes · ' + vd.length + '</div><div class="victimes">' + vd.map(v => '<div><s>' + esc(v.nom) + '</s>' +
    (v.mission ? ' <span>' + esc(v.mission) + '</span>' : v.type === 'accusation_juste' ? ' <span>démasqué·e</span>' : v.type === 'accusation_fausse' ? ' <span>fausse accusation</span>' : '') + '</div>').join('') + '</div>' : '';
  let h = '';
  if (r.etat === 'inscription' && r.statut === 'parti') {
    h = tete + '<div class="carte centre"><p class="machine">Tu as indiqué que tu ne jouerais pas. Changé d\'avis ? Préviens David.</p></div>';
  } else if (r.etat === 'inscription') {
    const mm = r.mes_missions || [];
    const fini = mm.length >= 3 || lire(cleVu('fini')) === String(moi.id);
    if (fini && !editionMissions) {
      h = tete + '<div class="carte centre"><div class="grand">Inscription validée</div>' +
        '<p style="font-family:Fell,serif;font-size:24px;line-height:1.25;margin:14px 0 18px">On attend le lancement de la soirée…</p>' +
        '<div class="lbl">Tes façons de tuer</div>' + mm.map(m => '<p class="machine" style="margin:4px 0;font-size:13px">' + esc(m.texte) + '</p>').join('') +
        '<button class="btn petit" id="modifier" style="margin-top:10px">' + (mm.length < 3 ? 'Ajouter ou modifier mes façons de tuer' : 'Modifier mes façons de tuer') + '</button></div>' +
        '<p class="machine muted centre" style="font-size:13px">' + r.nb_inscrits + ' inscrit' + (r.nb_inscrits > 1 ? 's' : '') + ' pour l\'instant.</p>';
    } else {
      h = tete + '<div class="carte"><div class="lbl">Tes façons de tuer · ' + mm.length + '/3</div>' +
        '<p class="machine" style="font-size:14px;line-height:1.45;margin:8px 0">Propose 3 façons de tuer quelqu\'un : une chose à faire faire à ta victime sans qu\'elle se méfie, faisable par un enfant.</p>' +
        mm.map(m => '<div class="ma-mission"><span>' + esc(m.texte) + '</span><button class="btn petit discret" data-modif="' + m.id + '">modifier</button></div>').join('') +
        (mm.length < 3 ? '<textarea id="nv-mission" rows="2" maxlength="200" placeholder="Ex. : faire chanter une chanson à ta victime"></textarea><button class="btn plein" id="ajout-mission">Ajouter</button>' : '') +
        '<details style="margin-top:10px"><summary>Besoin d\'idées ?</summary><ul>' + EXEMPLES.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></details>' +
        (mm.length >= 3 || fini ? '<button class="btn rouge" id="fini-modif">C\'est bon</button>' : '<button class="btn rouge" id="fini-modif">Terminer mon inscription</button>') + '</div>';
    }
  } else if (r.etat === 'finie') {
    h = tete + bilanHtml(r) + victimes;
  } else if (r.statut !== 'vivant') {
    h = tete + '<div class="carte centre"><div class="grand">' + (r.statut === 'parti' ? 'Tu as quitté la partie' : 'Tu as été éliminé' + (r.elimine_par ? '' : '')) + '</div>' +
      (r.elimine_par ? '<p class="machine">par ' + esc(r.elimine_par) + '</p>' : '') +
      '<p class="machine muted">Ils sont encore ' + r.en_jeu + ' sur ' + r.total + '.</p></div>' + victimes;
  } else if (!r.cible) {
    h = tete + '<div class="carte centre"><p class="machine">Tu es inscrit, mais pas encore dans la partie. Ta cible arrive dans quelques secondes…</p></div>';
  } else {
    const md = r.ma_demande, dc = r.contre_moi, bloque = !r.ouvert || !!dc;
    h = tete + '<div class="reste">' + (r.en_jeu === r.total ? 'Ils sont <b>' + r.total + '</b> en jeu' : 'Ils sont encore <b>' + r.en_jeu + '</b> sur ' + r.total) + '</div>' +
      (dc && dc.etat === 'attente' ? '<button class="btn alerte-btn" id="alerte"><b class="crane">☠</b>Ton tueur dit avoir rempli son contrat.<span>Tu confirmes ?</span></button>' : '') +
      (dc && dc.etat === 'contestee' ? '<p class="etat rouge">Tu as contesté l\'élimination de ' + esc(dc.tueur) + '. L\'organisateur va trancher ; en attendant, tu ne peux rien faire.</p>' : '') +
      (r.nouvelle ? '<div class="nouvelle">Découvre ta nouvelle mission ici ↓</div>' : '') +
      '<div class="carte mission-carte">' + (montre
        ? '<div class="lbl">Ta victime</div><div class="cible">' + esc(r.cible) + '</div><div class="lbl" style="margin-top:12px">La façon de la tuer</div><div class="mission">' + esc(r.mission) + '</div>' +
          '<div class="lbl" style="margin-top:12px;opacity:.6">relâche pour cacher</div>'
        : '<div class="lbl">Ta victime</div><button class="tenir" id="tenir">Appuie pour découvrir ta mission</button>') +
        (r.echanges_restants > 0 && !(md && md.etat !== 'refusee') ? '<button class="btn petit echange-btn" id="echange">Trop dur ? Changer de mission (' + r.echanges_restants + ')</button>' : '') + '</div>' +
      (md && md.etat === 'attente' ? '<p class="etat">En attente : ' + esc(md.victime) + ' doit confirmer sur son téléphone.</p>' : '') +
      (md && md.etat === 'contestee' ? '<p class="etat">' + esc(md.victime) + ' conteste. L\'organisateur va trancher.</p>' : '') +
      (md && md.etat === 'refusee' ? '<div class="etat rouge">L\'organisateur a refusé ton élimination de ' + esc(md.victime) + '. Ta victime ne change pas.<br><button class="btn petit" id="vu">Compris</button></div>' : '') +
      '<button class="btn rouge" id="tue" ' + (bloque || (md && md.etat !== 'refusee') ? 'disabled' : '') + '>J\'ai tué ma victime</button>' +
      (r.accus_closes ? '<p class="machine muted centre">Il n\'en reste que 4 : plus d\'accusations, place aux missions.</p>'
        : r.accusations > 0 ? '<button class="btn" id="accuse" ' + (bloque ? 'disabled' : '') + '>Accuser mon tueur' + (r.accusations > 1 ? ' (' + r.accusations + ')' : '') + '</button>'
        : '<p class="machine muted centre">Réussis une mission pour gagner une accusation.</p>') +
      (!r.ouvert && r.ouverture ? '<div class="verrou">' + (auSignal(r.ouverture) ? 'La chasse ouvrira pendant la soirée, au signal de l\'organisateur.' : 'La chasse ouvre ' + esc(FMT(r.ouverture)) + '.') + '<br>D\'ici là, prépare-toi… discrètement.</div>' : '') +
      victimes + '<button class="mini" id="abandon">Abandonner la partie</button>';
  }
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
  if (b('modifier')) b('modifier').onclick = () => { editionMissions = true; cleRendu = ''; dessiner(); };
  if (b('fini-modif')) b('fini-modif').onclick = () => { ecrire(cleVu('fini'), String(moi.id)); editionMissions = false; cleRendu = ''; dessiner(); };
  if (b('ajout-mission')) b('ajout-mission').onclick = async () => {
    const t = b('nv-mission').value.trim(); if (!t) return;
    let liste = [t];
    const morceaux = decouper(t), place = 3 - (D.mes_missions || []).length;
    if (morceaux.length > 1 && place > 1) {
      const n = Math.min(morceaux.length, place);
      const ok = await fenetre('<h3>On dirait plusieurs idées</h3><p>Les séparer en ' + n + ' propositions ?</p>' + morceaux.slice(0, n).map(x => '<p class="machine" style="font-size:14px">— ' + esc(x) + '</p>').join(''),
        [{ t: 'Séparer', v: true, cls: 'plein' }, { t: 'Garder tel quel', v: false, cls: 'discret' }]);
      if (ok) liste = morceaux.slice(0, n);
    }
    try {
      for (const x of liste) { const r = await rpc('killer_proposer', { p_id: moi.id, p_code: moi.code, p_mission: null, p_texte: x }); if (!r.ok) { toast(r.err); break; } }
      toast(liste.length > 1 ? liste.length + ' propositions ajoutées' : 'Ajoutée');
    } catch (e) { toast('Problème de connexion'); }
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
    (() => { const mx = bl.classement.length ? Math.max(...bl.classement.map(c => c.kills)) : 0; const f = mx > 0 ? bl.classement.filter(c => c.kills === mx).map(c => c.nom) : [];
      if (!f.length || (f.length === v.length && f.every(x => v.includes(x)))) return f.length ? '<p class="machine">… et la faucheuse de la soirée</p>' : '';
      return '<div class="lbl" style="margin-top:14px">La faucheuse</div><div class="cible" style="font-size:30px">' + f.map(esc).join(', ') + '</div><p class="machine muted">' + mx + ' élimination' + (mx > 1 ? 's' : '') + '</p>'; })() +
    (bl.survivants.length > v.length ? '<p class="machine" style="font-size:14px">Survivants : ' + bl.survivants.map(esc).join(', ') + '</p>' : '') + '</div>' +
    '<div class="carte"><div class="lbl">Classement des tueurs</div><ol class="classement">' +
    bl.classement.map(c => '<li><span>' + esc(c.nom) + (c.vivant ? ' <span class="muted" style="font-size:12px">· en vie</span>' : '') + '</span><span>' + c.kills + '</span></li>').join('') + '</ol></div>';
}

async function repondreFenetre() {
  const dc = D.contre_moi; if (!dc) return;
  const c = await fenetre('<p class="lbl centre">Ton tueur</p><h3 class="centre" style="color:var(--sang2);font-size:30px;margin:4px 0 14px">' + esc(dc.tueur) + '</h3>' +
    '<div class="parch-mission"><div class="lbl">dit t\'avoir eu avec</div>' + esc(dc.mission) + '</div>',
    [{ t: 'Oui, c\'est vrai', v: 'oui', cls: 'plein' }, { t: 'Non, je conteste', v: 'non', cls: 'rouge' }]);
  if (c === 'oui') repondre(true); else if (c === 'non') repondre(false);
}

const EXEMPLES = ['Faire chanter une chanson à ta victime', 'Te faire servir un verre par ta victime', 'Faire monter ta victime sur une chaise', 'Faire marcher ta victime à reculons', 'Faire dire le mot « Chamallow » à ta victime', 'Te faire raconter une blague par ta victime'];

async function modifierMission(id) {
  const m = (D.mes_missions || []).find(x => x.id === id); if (!m) return;
  const t = await fenetre('<h3>Ta façon de tuer</h3><textarea rows="3" maxlength="200" style="font-family:Elite,monospace;font-size:16px">' + esc(m.texte) + '</textarea>',
    [{ t: 'Enregistrer', v: 'champ', cls: 'plein' }, { t: 'Supprimer', v: '__suppr', cls: 'rouge' }, { t: 'Annuler', v: null, cls: 'discret' }]);
  if (t == null) return;
  try { const x = await rpc('killer_proposer', { p_id: moi.id, p_code: moi.code, p_mission: id, p_texte: t === '__suppr' ? '' : t }); if (!x.ok) toast(x.err); } catch (e) { toast('Problème de connexion'); }
  rafraichir();
}

// « 1. … 2. … 3. … », retours à la ligne ou points-virgules : plusieurs idées dans une seule case
function decouper(t) {
  let l = t.split(/\n+|;|\s(?=\d\s*[.)-]\s*)/).map(x => x.replace(/^\s*\d\s*[.)-]\s*/, '').trim()).filter(x => x.length > 2);
  return l.length > 1 ? l : [t];
}
async function echanger() {
  const n = D.echanges_restants;
  const ok = await fenetre('<h3>Changer de mission ?</h3><p>Tu en tires une autre au hasard. Il te restera ' + (n - 1) + ' échange' + (n - 1 > 1 ? 's' : '') + ' pour cette victime.</p>',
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
  const ok = await fenetre('<h3>Tu l\'as eu ?</h3><p>' + esc(D.cible) + ' va devoir confirmer sur son téléphone.</p>',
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
// l'accès organisateur est caché dans la lune
{ const l = $('#lune'); if (l) l.href = lien('admin.html'); }
['click', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, () => { dernierActif = Date.now(); }, { passive: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden && montre) { montre = false; dessiner(); } else rafraichir(); });
moi = lire(CLE_LS);
if (moi) rafraichir().then(() => { if (!D && moi) app.innerHTML = '<p class="centre muted">Connexion…</p>'; }); else ecranNoms();
setInterval(rafraichir, 3000);

// ---------- Notifications sur le téléphone ----------
// Le joueur accepte une fois ; ensuite, nouvelle cible, déclaration à confirmer, élimination… font vibrer le téléphone même appli fermée.
const FN_PUSH = SUPA + '/functions/v1/killer-push';
const pushPossible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let pushEnregistre = false, pushOk = false;
function b64cle(t) { const p = '='.repeat((4 - t.length % 4) % 4), b = atob((t + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }
// renvoie 'ok', ou la raison de l'échec : 'refus' (bloqué), 'attente' (pas répondu), 'navigateur' (abonnement impossible), 'serveur'
async function abonnerPush(demander) {
  if (!pushPossible() || !moi || !moi.id) return 'navigateur';
  if (demander) { const r = await Notification.requestPermission(); if (r !== 'granted') return r === 'denied' ? 'refus' : 'attente'; }
  else if (Notification.permission !== 'granted') return 'attente';
  let sub;
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const cle = (await (await fetch(FN_PUSH + '?cle=1')).json()).cle;
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64cle(cle) });
    }
  } catch (e) { return 'navigateur'; }
  const r = await rpc('killer_abonner', { p_id: moi.id, p_code: moi.code, p_abo: sub.toJSON() }).catch(() => null);
  return r && r.ok ? 'ok' : 'serveur';
}
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent), APPLI = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const DANS_APPLI = /FBAN|FBAV|Instagram|WhatsApp|Snapchat|; wv\)/.test(navigator.userAgent);
const RAISONS = {
  refus: 'Les notifications sont bloquées pour ce site. Autorise-les dans les réglages du navigateur (le cadenas à côté de l\'adresse), puis recharge.',
  attente: 'Tu n\'as pas répondu à la demande. Réessaie et choisis « Autoriser ».',
  navigateur: DANS_APPLI ? 'Ce lien est ouvert dans WhatsApp ou une autre appli : ouvre-le dans Chrome pour être prévenu.' : 'Ce navigateur ne permet pas les notifications. Essaie avec Chrome, sans navigation privée.',
  serveur: 'L\'enregistrement n\'est pas passé. Réessaie dans un instant.'
};
function bandeauNotifs() {
  const b = $('#notif-b'); if (!b) return;
  const jeu = D && D.statut === 'vivant' && D.etat !== 'finie';
  iconeNotifs(jeu);
  let ferme = null; try { ferme = sessionStorage.getItem('k_notif_ferme'); } catch (e) {}
  if (!jeu || ferme) { b.hidden = true; return; }
  const fermer = '<button class="bx" id="notif-x" aria-label="Fermer">✕</button>';
  const info = t => { b.innerHTML = '<span>' + t + '</span>' + fermer; b.hidden = false; $('#notif-x').onclick = () => { try { sessionStorage.setItem('k_notif_ferme', '1'); } catch (e) {} b.hidden = true; }; };
  if (!pushPossible()) {
    if (b.innerHTML) return;
    if (IOS && !APPLI) info('Sur iPhone, pour être prévenu : touche Partager puis « Sur l\'écran d\'accueil », et ouvre le jeu depuis cette icône.');
    else if (DANS_APPLI) info(RAISONS.navigateur);
    else b.hidden = true;
    return;
  }
  if (Notification.permission === 'denied') { if (!b.innerHTML) info(RAISONS.refus); return; }
  if (Notification.permission === 'granted') {
    b.hidden = true;
    if (!pushEnregistre) { pushEnregistre = true; abonnerPush(false).then(r => { pushOk = r === 'ok'; if (!pushOk) pushEnregistre = false; iconeNotifs(true); }).catch(() => { pushEnregistre = false; }); }
    return;
  }
  if (!b.hidden && b.innerHTML) return;
  b.innerHTML = '<span>Être prévenu sur ce téléphone quand ta cible change ou qu\'on dit t\'avoir eu.</span><button class="btn petit" id="notif-ok">Activer</button>';
  b.hidden = false;
  $('#notif-ok').onclick = async () => {
    const r = await abonnerPush(true).catch(() => 'navigateur');
    pushEnregistre = r === 'ok'; pushOk = pushEnregistre; iconeNotifs(true);
    if (r === 'ok') { b.innerHTML = '<span>C\'est activé. Garde quand même un œil sur ton téléphone !</span>'; setTimeout(() => { b.hidden = true; }, 5000); }
    else if (r === 'attente') { b.innerHTML = ''; bandeauNotifs(); $('#notif-b span').textContent = RAISONS.attente; }
    else info(RAISONS[r]);
  };
}

// Installer le jeu comme une appli (Android / Chrome) : bouton discret quand le navigateur le propose
let invitInstall = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); invitInstall = e; if ($('#install-b')) return;
  const b = document.createElement('button'); b.id = 'install-b'; b.className = 'btn petit'; b.textContent = '📲 Installer l\'appli'; document.body.appendChild(b);
  b.onclick = async () => { b.remove(); if (!invitInstall) return; invitInstall.prompt(); try { await invitInstall.userChoice; } catch (x) {} invitInstall = null; }; });
addEventListener('appinstalled', () => { const b = $('#install-b'); if (b) b.remove(); });

// Petite cloche fixe : l'état des notifications d'un coup d'œil (🔔 activées / 🔕 non), un appui pour activer ou savoir pourquoi
function iconeNotifs(jeu) { let i = $('#notif-etat');
  if (!jeu) { if (i) i.remove(); return; }
  if (!i) { i = document.createElement('button'); i.id = 'notif-etat'; document.body.appendChild(i);
    i.onclick = async () => { const b = $('#notif-b'); try { sessionStorage.removeItem('k_notif_ferme'); } catch (e) {}
      if (pushOk) { b.innerHTML = '<span>Les notifications sont activées sur ce téléphone.</span>'; b.hidden = false; setTimeout(() => { b.hidden = true; }, 3000); return; }
      b.innerHTML = ''; b.hidden = true; bandeauNotifs(); if (b.hidden) { b.innerHTML = '<span>' + (pushPossible() ? RAISONS.serveur : (IOS && !APPLI ? 'Sur iPhone : Partager puis « Sur l\'écran d\'accueil », et ouvre le jeu depuis l\'icône.' : RAISONS.navigateur)) + '</span>'; b.hidden = false; } }; }
  const on = pushOk; i.textContent = on ? '🔔' : '🔕'; i.title = on ? 'Notifications activées' : 'Notifications désactivées'; i.classList.toggle('off', !on); }
