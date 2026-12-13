// Killer — page organisateur (aucune cible n'est jamais affichée ici)
const CLE_SS = 'killer_admin_' + PARTIE;
let code = null; try { code = sessionStorage.getItem(CLE_SS); } catch (e) {}
let A = null, enCours = false;
const app = $('#app');
const ETATS = { inscription: 'Inscriptions ouvertes', en_cours: 'Partie en cours', finie: 'Partie terminée' };

function ecranCode(err) {
  app.innerHTML = '<div class="carte"><p>Code organisateur</p><input id="c" type="password" autocomplete="current-password">' +
    (err ? '<p class="etat rouge">' + esc(err) + '</p>' : '') + '<button class="btn rouge" id="ok">Entrer</button></div>' +
    '<p class="centre"><a class="muted" href="' + (TEST ? 'admin.html' : 'admin.html?test=1') + '">' + (TEST ? 'Aller à la vraie partie' : 'Aller à la partie test') + '</a></p>';
  $('#c').focus();
  const go = async () => { code = $('#c').value; const r = await charger(); if (r && r.ok) { try { sessionStorage.setItem(CLE_SS, code); } catch (e) {} } };
  $('#ok').onclick = go; $('#c').onkeydown = e => { if (e.key === 'Enter') go(); };
}

async function charger() {
  if (!code || enCours) return;
  enCours = true;
  try {
    const r = await rpc('killer_admin', { p_partie: PARTIE, p_code: code });
    enCours = false;
    if (!r.ok) { code = null; try { sessionStorage.removeItem(CLE_SS); } catch (e) {} ecranCode(r.err === 'bloque' ? 'Trop d\'essais : attends 5 minutes' : 'Code incorrect'); return r; }
    A = r; dessiner(); return r;
  } catch (e) { enCours = false; toast('Problème de connexion'); }
}

async function action(nom, id, texte) {
  try {
    const r = await rpc('killer_admin_action', { p_partie: PARTIE, p_code: code, p_action: nom, p_id: id == null ? null : id, p_texte: texte == null ? null : texte });
    if (!r.ok) toast(r.err);
  } catch (e) { toast(e.message || 'Problème de connexion'); }
  await charger(); setTimeout(charger, 600);
}

let cles = {};
function zone(id, html) {   // ne redessine une zone que si elle a changé, et jamais pendant une saisie
  const el = document.getElementById(id); if (!el) return;
  if (cles[id] === html) return;
  if (el.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  cles[id] = html; el.innerHTML = html;
}

function dessiner() {
  if (!document.getElementById('z-etat')) {
    cles = {};
    app.innerHTML = '<div id="z-etat"></div><div id="z-dem"></div><div class="carte"><h3>Joueurs</h3><div id="z-j"></div>' +
      '<div class="ajout" style="margin-top:12px"><input id="nouveau" placeholder="Ajouter un joueur"><button class="btn petit plein" id="ajouter">Ajouter</button></div></div>' +
      '<div class="carte"><h3>Missions</h3><div id="z-mt"></div><p class="muted machine" style="font-size:13px">Tu ne vois que tes propres missions. Celles des joueurs restent secrètes, et aucune mission n\'est jamais donnée contre son auteur : les tiennes ne serviront jamais contre toi.</p><div id="z-m"></div>' +
      '<div class="ajout" style="margin-top:12px"><input id="nm" maxlength="200" placeholder="Nouvelle mission (Lui faire…)"><button class="btn petit plein" id="madd">Ajouter</button></div></div>' +
      '<div class="carte liens"><h3>Liens</h3><div id="z-l"></div></div>' +
      '<p class="centre"><button class="btn petit discret" id="quitter">Se déconnecter</button></p>';
    $('#ajouter').onclick = () => { const v = $('#nouveau').value.trim(); if (v) { $('#nouveau').value = ''; action('ajouter', null, v); } };
    $('#nouveau').onkeydown = e => { if (e.key === 'Enter') $('#ajouter').click(); };
    $('#madd').onclick = () => { const v = $('#nm').value.trim(); if (v) { $('#nm').value = ''; action('mission_ajouter', null, v); } };
    $('#quitter').onclick = () => { code = null; try { sessionStorage.removeItem(CLE_SS); } catch (e) {} ecranCode(); };
    app.addEventListener('click', clic);
    app.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('textarea[data-m]')) action('mission_modifier', +t.dataset.m, t.value);
      if (t.id === 'orga' && t.value) action('orga', +t.value);
    });
  }
  const js = A.joueurs, ins = js.filter(j => j.inscrit && j.statut !== 'parti'), viv = js.filter(j => j.inscrit && j.statut === 'vivant');
  const nbViv = A.nb_survivants != null ? A.nb_survivants : viv.length;
  const e = A.etat;
  zone('z-etat', '<div class="carte"><h2 style="font-size:26px">' + ETATS[e] + '</h2>' +
    (e === 'inscription' ? '<p>' + ins.length + ' inscrit' + (ins.length > 1 ? 's' : '') + ' sur ' + js.length + ' noms.</p><button class="btn rouge" data-a="lancer">Lancer la partie</button>' : '') +
    (e === 'en_cours' ? '<p>' + nbViv + ' survivant' + (nbViv > 1 ? 's' : '') + '.</p><button class="btn" data-a="terminer">Terminer la partie</button>' : '') +
    (e === 'finie' ? '<button class="btn petit" data-a="reprendre">Reprendre la partie (fin par erreur)</button>' : '') +
    (e === 'finie' && A.bilan ? '<p>' + ((A.bilan.vainqueurs || []).length > 1 ? 'Vainqueurs ex æquo : ' : 'Vainqueur : ') + (A.bilan.vainqueurs || []).map(esc).join(', ') + '</p><ol class="classement">' +
      A.bilan.classement.map(c => '<li><span>' + esc(c.nom) + '</span><span>' + c.kills + '</span></li>').join('') + '</ol>' : '') +
    (e !== 'finie' ? '<div class="ouv">Ouverture de la chasse : ' + (auSignal(A.ouverture) ? 'à ton signal' : A.ouverture ? new Date(A.ouverture).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'tout de suite') +
      (A.ouvert ? ' (ouverte)' : ' (verrouillée)') + (A.ouvert ? (e === 'en_cours' ? '<br><button class="btn petit" data-a="au_signal" style="margin-top:8px">Fermer la chasse (pause)</button>' : '') : '<br><button class="btn plein" data-a="ouvrir" style="margin-top:8px">Ouvrir la chasse maintenant</button>') +
      '<details style="margin-top:6px"><summary>Programmer une heure</summary><input type="datetime-local" id="ouv" value="' + (A.ouverture && !auSignal(A.ouverture) ? versLocal(A.ouverture) : '') + '"> ' +
      '<button class="btn petit" data-a="ouverture">Enregistrer</button><button class="btn petit discret" data-a="au_signal">Revenir à « à mon signal »</button></details></div>' : '') +
    (TEST ? '<button class="btn petit" data-a="faux_joueurs">+ 12 faux joueurs</button><button class="btn petit discret" data-a="vider_test">Vider la partie test</button>' : '') +
    (e !== 'inscription' ? '<button class="btn petit discret" data-a="reinitialiser">Rejouer avec les mêmes joueurs</button>' : '') +
    '<button class="btn petit discret" data-a="nouvelle_partie">Nouvelle partie (tout effacer)</button>' + '</div>');

  zone('z-dem', A.demandes.length ? '<div class="carte"><h3>À arbitrer</h3>' + A.demandes.map(d =>
    '<div class="demande"><b>' + esc(d.tueur) + '</b> dit avoir éliminé <b>' + esc(d.victime) + '</b><br><span class="muted">Mission : ' + esc(d.mission) + '</span><br>' +
    (d.etat === 'contestee' ? esc(d.victime) + ' conteste.' : 'Pas de réponse depuis ' + d.minutes + ' min.') +
    '<div><button class="btn petit plein" data-a="arbitrer_ok" data-id="' + d.id + '">Valider</button><button class="btn petit" data-a="arbitrer_non" data-id="' + d.id + '">Refuser</button></div></div>').join('') + '</div>' : '');

  zone('z-j', js.map(j => {
    const b = j.renonce ? '<span class="badge">ne joue pas</span>' : j.statut === 'parti' ? '<span class="badge">parti</span>' : j.statut === 'elimine' ? '<span class="badge mort">éliminé·e</span>'
      : j.inscrit ? '<span class="badge ok">inscrit·e</span>' : '<span class="badge">pas inscrit·e</span>';
    return '<div class="ligne"><span class="n">' + esc(j.nom) + (j.kills != null && e === 'finie' ? ' <span class="muted">(' + j.kills + ')</span>' : '') + '</span>' +
      (j.inscrit && (!A.orga || A.orga.id !== j.id) ? '<span class="badge">' + j.nb_missions + '/3 missions</span>' : '') + b +
      '<button class="btn petit discret" data-a="menu" data-id="' + j.id + '">…</button></div>';
  }).join(''));

  zone('z-mt', '<p class="machine">La boîte contient ' + A.nb_missions + ' mission' + (A.nb_missions > 1 ? 's' : '') + '.</p>' +
    '<p class="machine" style="font-size:14px">Tu joues sous le nom : <select id="orga" style="width:auto;font-size:15px"><option value="">— choisir —</option>' +
    js.map(j => '<option value="' + j.id + '"' + (A.orga && A.orga.id === j.id ? ' selected' : '') + '>' + esc(j.nom) + '</option>').join('') + '</select></p>');
  zone('z-m', A.missions.map(m => '<div class="mission"><textarea data-m="' + m.id + '" rows="2" maxlength="200">' + esc(m.texte) + '</textarea>' +
    '<button class="btn petit discret" data-a="mission_supprimer" data-id="' + m.id + '">✕</button></div>').join('') || '<p class="muted machine" style="font-size:14px">Aucune mission écrite par toi pour l\'instant.</p>');

  const lj = lien('index.html'), lt = lien('tele.html'), lb = lien('index.html', 'borne=1');
  zone('z-l', '<p>Page joueur (à mettre dans l\'e-mail) :<br><a href="' + lj + '" target="_blank">' + esc(lj) + '</a></p>' +
    '<button class="btn petit" data-a="copier" data-u="' + esc(lj) + '">Copier le lien</button>' +
    '<p>Écran télé :<br><a href="' + lt + '" target="_blank">' + esc(lt) + '</a></p>' +
    '<p>Borne (téléphone partagé, déconnexion auto) :<br><a href="' + lb + '" target="_blank">' + esc(lb) + '</a></p>' +
    '<p><a href="' + lien('carte.html') + '" target="_blank">Carte papier vierge</a></p>');
}

function versLocal(iso) { const d = new Date(iso), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }

async function clic(ev) {
  const b = ev.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, id = b.dataset.id ? +b.dataset.id : null;
  const oui = async (titre, txt, lib) => fenetre('<h3>' + titre + '</h3>' + (txt ? '<p>' + txt + '</p>' : ''), [{ t: lib || 'Confirmer', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }]);
  if (a === 'lancer') {
    const n = A.joueurs.filter(j => j.inscrit && j.statut === 'vivant').length;  // avant le lancement, les statuts sont visibles
    if (await oui('Lancer la partie ?', n + ' joueurs inscrits. La boucle est tirée au hasard, personne ne la voit. Chacun pourra voir sa mission tout de suite ; les éliminations attendront l\'ouverture de la chasse. Les noms non inscrits restent hors jeu (ils pourront rejoindre en s\'inscrivant).', 'Lancer')) action('lancer');
  } else if (a === 'terminer') { if (await oui('Terminer la partie ?', 'Le classement est révélé sur la télé et les téléphones. En cas d\'erreur, tu pourras reprendre la partie.', 'Terminer')) action('terminer'); }
  else if (a === 'reinitialiser') {
    if (await oui('Rejouer avec les mêmes joueurs ?', 'Retour aux inscriptions : tout le monde redevient vivant, les éliminations et le fil sont effacés. Les joueurs, leurs codes et leurs missions sont gardés ; chacun peut modifier ses missions avant le lancement.', 'Rejouer')
      && (TEST || await oui('Vraiment ?', 'C\'est la vraie partie.', 'Oui, réinitialiser'))) action('reinitialiser');
  }
  else if (a === 'faux_joueurs') action('faux_joueurs', 12);
  else if (a === 'nouvelle_partie') {
    if (await oui('Nouvelle partie ?', 'Tout est effacé : joueurs, codes, missions et historique. Chacun devra se réinscrire avec son prénom.', 'Tout effacer')
      && await oui('Vraiment tout effacer ?', 'Impossible de revenir en arrière.', 'Oui, tout effacer')) { await action('nouvelle_partie'); toast('Nouvelle partie prête : inscriptions ouvertes'); }
  }
  else if (a === 'au_signal') { if (A.etat !== 'en_cours' || await oui('Fermer la chasse ?', 'Plus personne ne peut éliminer ni accuser jusqu\'à ce que tu la rouvres. Les cibles et missions restent visibles.', 'Fermer')) action('ouverture', null, '2099-01-01T00:00:00Z'); }
  else if (a === 'reprendre') { if (await oui('Reprendre la partie ?', 'Elle repart là où elle en était, avec les mêmes cibles.', 'Reprendre')) action('reprendre'); }
  else if (a === 'ouverture') { const v = $('#ouv').value; action('ouverture', null, v ? new Date(v).toISOString() : ''); }
  else if (a === 'ouvrir') { if (await oui('Ouvrir la chasse maintenant ?', 'Les éliminations et les accusations deviennent possibles tout de suite.', 'Ouvrir')) action('ouvrir'); }
  else if (a === 'vider_test') { if (await oui('Vider la partie test ?', 'Tous les joueurs de test sont supprimés.')) action('vider_test'); }
  else if (a === 'arbitrer_ok' || a === 'arbitrer_non') action(a, id);
  else if (a === 'mission_supprimer') { if (await oui('Supprimer cette mission ?', 'Si elle est en jeu, elle est seulement désactivée.', 'Supprimer')) action(a, id); }
  else if (a === 'copier') { try { await navigator.clipboard.writeText(b.dataset.u); toast('Lien copié'); } catch (e) { toast('Copie impossible : appui long sur le lien'); } }
  else if (a === 'menu') menuJoueur(A.joueurs.find(j => j.id === id));
}

async function menuJoueur(j) {
  if (!j) return;
  const e = A.etat, bt = [];
  bt.push({ t: 'Renommer', v: 'renommer' });
  if (j.inscrit) bt.push({ t: 'Code oublié (il en recrée un)', v: 'reset_code' });
  bt.push({ t: 'Carte papier', v: 'carte' });
  if (e === 'inscription' && j.renonce) bt.push({ t: 'Remettre en jeu', v: 'remettre', cls: 'plein' });
  if (e === 'en_cours' && j.inscrit) {
    // aucune de ces actions ne révèle si le joueur est encore en jeu : la réponse est toujours « Fait »
    bt.push({ t: 'Remettre en jeu (s\'il n\'y est plus)', v: 'remettre_jeu' });
    bt.push({ t: 'Rendre un échange de mission', v: 'rendre_echange' });
    bt.push({ t: 'Lui donner une autre mission', v: 'nouvelle_mission' });
    bt.push({ t: 'Lui rendre son accusation', v: 'rendre_accusation' });
    bt.push({ t: 'Débloquer (annuler une déclaration en attente)', v: 'debloquer' });
  }
  if (e === 'inscription') bt.push({ t: 'Supprimer', v: 'supprimer', cls: 'rouge' });
  if (e === 'en_cours' && j.inscrit && !j.renonce) bt.push({ t: 'Retirer (il ou elle part)', v: 'retirer', cls: 'rouge' });
  bt.push({ t: 'Fermer', v: null, cls: 'discret' });
  const c = await fenetre('<h3>' + esc(j.nom) + '</h3>', bt);
  if (c === 'renommer') { const n = await fenetre('<h3>Nouveau nom</h3><input value="' + esc(j.nom) + '">', [{ t: 'Enregistrer', v: 'champ', cls: 'rouge' }, { t: 'Annuler', v: null, cls: 'discret' }]); if (n && n.trim()) action('renommer', j.id, n.trim()); }
  else if (c === 'reset_code') action('reset_code', j.id).then(() => toast(j.nom + ' peut choisir un nouveau code'));
  else if (c === 'carte') window.open(lien('carte.html', 'nom=' + encodeURIComponent(j.nom)), '_blank');
  else if (c === 'supprimer') action('supprimer', j.id);
  else if (c === 'remettre') action('remettre', j.id);
  else if (c === 'remettre_jeu') {
    const r = await fenetre('<h3>Remettre ' + esc(j.nom) + ' en jeu ?</h3><p>S\'il n\'est plus en jeu, il revient à une place tirée au hasard, avec une nouvelle cible et une nouvelle mission. S\'il y est encore, rien ne change. Tu ne sauras pas lequel des deux.</p><p>S\'il avait été éliminé par erreur, son tueur peut perdre ce point.</p>',
      [{ t: 'Remettre et annuler l\'élimination', v: 'annuler', cls: 'rouge' }, { t: 'Remettre (le point reste)', v: 'garder' }, { t: 'Annuler', v: null, cls: 'discret' }]);
    if (r) { await action('remettre', j.id, r === 'annuler' ? 'annuler' : null); toast('Fait'); }
  }
  else if (['rendre_echange', 'nouvelle_mission', 'rendre_accusation', 'debloquer'].includes(c)) { await action(c, j.id); toast('Fait'); }
  else if (c === 'retirer') { if (await fenetre('<h3>Retirer ' + esc(j.nom) + ' ?</h3><p>Son tueur hérite de sa cible et de sa mission. Aucune élimination n\'est comptée.</p>', [{ t: 'Retirer', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }])) action('retirer', j.id); }
}

if (code) charger(); else ecranCode();
setInterval(() => { if (!document.hidden) charger(); }, 4000);
