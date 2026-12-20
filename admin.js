// Killer — page organisateur (aucune cible n'est jamais affichée ici)
const CLE_SS = 'killer_admin_' + PARTIE;
let code = null; try { code = sessionStorage.getItem(CLE_SS); } catch (e) {}
let A = null, enCours = false;
const app = $('#app');
const ETATS = { inscription: 'Inscriptions ouvertes', en_cours: 'Partie en cours', finie: 'Partie terminée' };

function ecranCode(err) {
  app.innerHTML = '<div class="carte"><p class="lbl">Mot de passe organisateur</p><input id="c" type="password" autocomplete="current-password">' +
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
    if (!r.ok) { code = null; try { sessionStorage.removeItem(CLE_SS); } catch (e) {} ecranCode(r.err === 'bloque' ? 'Trop d\'essais : attends 5 minutes' : 'Mot de passe incorrect'); return r; }
    A = Object.assign({}, r.vue || {}, { partie: r.partie, profils: r.profils, nb_archives: r.nb_archives }); dessiner(); return r;
  } catch (e) { enCours = false; toast('Problème de connexion'); }
}

async function action(nom, id, texte) {
  let r = null;
  try {
    r = await rpc('killer_admin_action', { p_partie: PARTIE, p_code: code, p_action: nom, p_id: id == null ? null : id, p_texte: texte == null ? null : texte });
    if (!r.ok) toast(r.err);
  } catch (e) { toast(e.message || 'Problème de connexion'); }
  enCours = false; await charger(); setTimeout(charger, 600);
  return r;
}

// ---------- Écrans plein cadre (archives, historique, banque) ----------
function plein(html) {
  const f = document.createElement('div'); f.className = 'plein-cadre';
  f.innerHTML = '<div class="pc-in"><button class="btn petit discret pc-fermer">Fermer ✕</button>' + html + '</div>';
  f.querySelector('.pc-fermer').onclick = () => f.remove();
  document.body.appendChild(f); return f;
}
const dateFr = d => d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

async function voirArchives() {
  const r = await rpc('killer_admin_archives', { p_partie: PARTIE, p_code: code }).catch(() => null);
  if (!r || !r.ok) return toast('Problème de connexion');
  const f = plein('<h2 style="font-size:30px">Les parties</h2>' + (r.parties.length ? r.parties.map(p =>
    '<div class="ligne" data-p="' + esc(p.id) + '" style="cursor:pointer"><span class="n">' + esc(p.nom) + '<br><span class="machine muted" style="font-size:13px">' + dateFr(p.cree_a) + ' · ' + p.nb + ' joueurs' +
    (p.vainqueurs && p.vainqueurs.length ? ' · vainqueur : ' + p.vainqueurs.map(esc).join(', ') : '') + '</span></span><span class="badge">' + (p.archivee ? 'archivée' : ETATS[p.etat] || p.etat) + '</span></div>').join('')
    : '<p class="machine muted">Aucune partie.</p>') +
    '<h2 style="font-size:30px;margin-top:26px">Les joueurs</h2><p class="machine muted" style="font-size:13px">Parties terminées uniquement.</p><div id="pc-prof">Chargement…</div>');
  f.querySelectorAll('[data-p]').forEach(x => x.onclick = () => voirPartie(x.dataset.p));
  const pr = await rpc('killer_admin_profils', { p_partie: PARTIE, p_code: code }).catch(() => null);
  const z = f.querySelector('#pc-prof'); if (!pr || !pr.ok) { z.textContent = 'Problème de connexion'; return; }
  z.innerHTML = '<table class="tab"><tr><th>Joueur</th><th>Parties</th><th>Tués</th><th>Victoires</th></tr>' + pr.profils.map((p, i) =>
    '<tr data-i="' + i + '" style="cursor:pointer"><td>' + esc(p.nom) + '</td><td>' + p.parties + '</td><td>' + p.kills + '</td><td>' + p.victoires + '</td></tr>').join('') + '</table>';
  z.querySelectorAll('[data-i]').forEach(x => x.onclick = () => {
    const p = pr.profils[+x.dataset.i];
    plein('<h2 style="font-size:30px">' + esc(p.nom) + '</h2><p class="machine">' + p.parties + ' partie(s) · ' + p.kills + ' victime(s) · ' + p.victoires + ' victoire(s)</p>' +
      (p.detail.length ? p.detail.map(d => '<div class="carte"><div class="lbl">' + esc(d.partie) + ' · ' + dateFr(d.date) + '</div><p class="machine">' +
        (d.statut === 'vivant' ? 'Survivant' : d.statut === 'parti' ? 'A quitté la partie' : 'Tué par ' + esc(d.tue_par || '?')) + ' · ' + d.kills + ' victime(s)' +
        (d.victimes.length ? ' : ' + d.victimes.map(esc).join(', ') : '') + '</p></div>').join('') : '<p class="machine muted">Aucune partie terminée.</p>') +
      '<button class="btn rouge" id="pr-suppr" style="margin-top:24px">Supprimer ce profil</button>')
      .querySelector('#pr-suppr').onclick = async () => {
        if (!await fenetre('<h3>Supprimer ' + esc(p.nom) + ' ?</h3><p>Le profil ne pourra plus se connecter. Son prénom reste dans le récit des parties gardées.</p>',
          [{ t: 'Supprimer', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }])) return;
        const x = await rpc('killer_admin_action', { p_partie: PARTIE, p_code: code, p_action: 'profil_supprimer', p_id: p.id, p_texte: null }).catch(() => null);
        if (!x || !x.ok) return toast(x ? x.err : 'Problème de connexion');
        toast('Profil supprimé'); document.querySelectorAll('.plein-cadre').forEach(e => e.remove()); voirArchives();
      };
  });
}

async function voirPartie(id) {
  const r = await rpc('killer_admin_partie', { p_partie: PARTIE, p_code: code, p_id: id }).catch(() => null);
  if (!r) return toast('Problème de connexion'); if (!r.ok) return toast(r.err);
  const b = r.bilan || {}, v = b.vainqueurs || [];
  const phr = e => e.type === 'elimination' ? esc(e.victime) + ' tué par ' + esc(e.tueur) + (e.mission ? ' — ' + esc(e.mission) : '')
    : e.type === 'accusation_juste' ? esc(e.accusateur) + ' démasque son tueur ' + esc(e.victime) : e.type === 'accusation_fausse' ? esc(e.victime) + ' accuse à tort' + (e.tueur ? ' (son tueur : ' + esc(e.tueur) + ')' : '')
    : e.type === 'depart' ? esc(e.victime) + ' quitte la partie' : e.type === 'retour' ? esc(e.victime) + ' revient en jeu' : esc(e.victime);
  const fp = plein('<h2 style="font-size:30px">' + esc(r.nom) + '</h2><p class="machine muted">' + dateFr(r.cree_a) + '</p>' +
    (v.length ? '<p class="machine">' + (v.length > 1 ? 'Vainqueurs : ' : 'Vainqueur : ') + v.map(esc).join(', ') + '</p>' : '') +
    '<table class="tab"><tr><th>Joueur</th><th>Tués</th><th>Sort</th></tr>' + r.joueurs.map(j => '<tr><td>' + esc(j.nom) + '<br><span class="muted" style="font-size:12px">' +
      (j.victimes.length ? 'a tué ' + j.victimes.map(esc).join(', ') : '') + '</span></td><td>' + j.kills + '</td><td>' +
      (j.statut === 'vivant' ? 'survivant' : j.statut === 'parti' ? 'parti' : 'tué par ' + esc(j.tue_par || '?')) + '</td></tr>').join('') + '</table>' +
    '<h3 style="margin-top:20px">Le récit</h3>' + r.fil.slice().reverse().map(e => '<p class="machine" style="font-size:14px;margin:6px 0"><span class="muted">' +
      new Date(e.a).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + '</span> ' + phr(e) + '</p>').join('') +
    '<h3 style="margin-top:20px">Les façons de tuer proposées</h3>' + r.joueurs.filter(j => j.missions.length).map(j => '<p class="machine" style="font-size:14px"><b>' + esc(j.nom) + '</b> : ' + j.missions.map(esc).join(' · ') + '</p>').join('') +
    '<button class="btn" id="pa-export" style="margin-top:24px">Copier le récit complet</button>' +
    (r.archivee ? '<button class="btn rouge" id="pa-suppr" style="margin-top:12px">Supprimer cette partie</button>' : ''));
  fp.querySelector('#pa-export').onclick = () => exporterPartie(id);
  const bs = fp.querySelector('#pa-suppr');
  if (bs) bs.onclick = async () => {
    if (!await fenetre('<h3>Supprimer « ' + esc(r.nom) + ' » ?</h3><p>Participations, façons de tuer proposées, meurtres et récit seront effacés.</p>',
      [{ t: 'Supprimer', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }])) return;
    const x = await rpc('killer_admin_action', { p_partie: PARTIE, p_code: code, p_action: 'partie_supprimer', p_id: null, p_texte: id }).catch(() => null);
    if (!x || !x.ok) return toast(x ? x.err : 'Problème de connexion');
    toast('Partie supprimée'); document.querySelectorAll('.plein-cadre').forEach(e => e.remove()); voirArchives();
  };
}

// Export texte complet d'une partie, à coller ailleurs pour l'analyser
async function exporterPartie(id) {
  const r = await rpc('killer_admin_export', { p_partie: PARTIE, p_code: code, p_id: id }).catch(() => null);
  if (!r) return toast('Problème de connexion'); if (!r.ok) return toast(r.err === 'code' ? 'Recolle le script SQL pour activer l\'export' : r.err);
  const h = d => d ? new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '?';
  const ETATS = { validee: 'validée', refusee: 'refusée par l\'organisateur', contestee: 'contestée', annulee: 'annulée', attente: 'en attente' };
  const b = r.bilan || {}, L = [];
  L.push('KILLER — ' + r.nom + ' — ' + dateFr(r.cree_a));
  L.push('Lancée à ' + h(r.lance_a) + (r.ouverture && new Date(r.ouverture).getFullYear() < 2090 ? ', chasse ouverte à ' + h(r.ouverture) : '') + ', terminée à ' + h(r.fini_a));
  if ((b.vainqueurs || []).length) L.push('Vainqueur : ' + b.vainqueurs.join(', '));
  L.push('', 'JOUEURS (' + r.joueurs.length + ')');
  r.joueurs.forEach(j => {
    L.push('', '- ' + j.nom + ' : ' + (j.statut === 'vivant' ? 'survivant' : j.statut === 'parti' ? 'parti' : 'tué par ' + (j.tue_par || '?') + ' à ' + h(j.elimine_a)) +
      ' · ' + j.kills + ' meurtre' + (j.kills > 1 ? 's' : '') + ' · ' + j.echanges + ' échange' + (j.echanges > 1 ? 's' : '') + ' de mission · accusation ' + (j.a_accuse ? 'utilisée' : 'non utilisée'));
    const CAUSES = { lancement: 'au lancement', heritage: 'héritée de sa victime', echange: 'après un échange', admin: 'donnée par l\'organisateur', controle: 'remplacée (écrite par sa cible)', arrivee: 'à son arrivée' };
    if (j.gages_recus.length) L.push('  Missions reçues : ' + j.gages_recus.map(g => h(g.a) + ' ' + g.texte + (CAUSES[g.cause] ? ' (' + CAUSES[g.cause] + ')' : '')).join(' | '));
    if (j.gages_echanges.length) L.push('  Missions refusées : ' + j.gages_echanges.join(' | '));
    const POUCE = { echange_rendu: 'échange rendu', accusation_rendue: 'accusation donnée', nouvelle_mission: 'nouvelle mission' };
    if ((j.coups_de_pouce || []).length) L.push('  Coups de pouce de l\'organisateur : ' + j.coups_de_pouce.map(c => h(c.a) + ' ' + (POUCE[c.type] || c.type) + (c.detail ? ' (avait : ' + c.detail + ')' : '')).join(' | '));
    if (j.gage_fin) L.push('  Mission en main à la fin : ' + j.gage_fin + (j.cible_fin ? ' (contre ' + j.cible_fin + ')' : ''));
    if (j.gages_proposes.length) L.push('  A proposé : ' + j.gages_proposes.join(' | '));
  });
  L.push('', 'CHRONOLOGIE');
  r.fil.slice().reverse().forEach(e => L.push(h(e.a) + ' ' + (e.type === 'elimination' ? e.victime + ' tué par ' + e.tueur + (e.mission ? ' — ' + e.mission : '')
    : e.type === 'accusation_juste' ? e.accusateur + ' démasque son tueur ' + e.victime : e.type === 'accusation_fausse' ? e.victime + ' accuse à tort' + (e.tueur ? ' (son tueur : ' + e.tueur + ')' : '')
    : e.type === 'depart' ? e.victime + ' quitte la partie' : e.type === 'retour' ? e.victime + ' revient en jeu' : e.type + ' ' + (e.victime || ''))));
  if (r.demandes.length) {
    L.push('', 'DÉCLARATIONS DE MEURTRE');
    r.demandes.forEach(d => L.push(h(d.a) + ' ' + d.tueur + ' → ' + d.victime + ' : ' + (ETATS[d.etat] || d.etat) + (d.decide_a ? ' à ' + h(d.decide_a) : '') + (d.gage ? ' — ' + d.gage : '')));
  }
  L.push('', 'MISSIONS DE LA PARTIE (' + r.missions.length + ')');
  r.missions.forEach(m => L.push('- ' + m.texte + ' (' + (m.auteur || '?') + (m.utilisee ? ', utilisée' : '') + ')'));
  const txt = L.join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Récit complet copié'); }
  catch (e) {
    const f = plein('<h2 style="font-size:26px">Récit complet</h2><p class="machine muted">Sélectionne tout et copie.</p><textarea style="width:100%;height:60vh;font-size:12px"></textarea>');
    f.querySelector('textarea').value = txt;
  }
}

async function voirBanque() {
  const r = await rpc('killer_admin_banque', { p_partie: PARTIE, p_code: code }).catch(() => null);
  if (!r || !r.ok) return toast('Problème de connexion');
  if (!r.missions.length) return toast('La banque est vide : remplis-la depuis « Banque »');
  const groupes = {}; r.missions.forEach(m => { const g = m.theme || (m.partie === 'Banque' ? 'Banque · sans thème' : 'Proposées lors de « ' + m.partie + ' »'); (groupes[g] = groupes[g] || []).push(m); });
  const f = plein('<h2 style="font-size:30px">Reprendre des façons de tuer</h2>' +
    (A.orga ? '<p class="etat">Tu joues sous le nom ' + esc(A.orga.nom) + ' : celles que tu coches ne pourront jamais servir contre toi.</p>' : '') +
    '<p><button class="btn petit" id="bq-tout">Tout cocher</button><button class="btn petit discret" id="bq-rien">Tout décocher</button></p>' +
    Object.keys(groupes).map((g, gi) => '<label class="bq bq-theme"><input type="checkbox" data-groupe="' + gi + '"> <span>' + esc(g) + ' · ' + groupes[g].length + '</span></label>' + groupes[g].map(m =>
      '<label class="bq"><input type="checkbox" data-g="' + gi + '" value="' + m.id + '"> <span>' + esc(m.texte) + (m.auteur ? ' <span class="muted">(' + esc(m.auteur) + ')</span>' : '') + '</span></label>').join('')).join('') +
    '<button class="btn rouge" id="bq-ok" style="position:sticky;bottom:0">Ajouter la sélection</button>');
  const cases = () => [...f.querySelectorAll('input[type=checkbox][value]')];
  f.querySelectorAll('[data-groupe]').forEach(t => t.onchange = () => f.querySelectorAll('[data-g="' + t.dataset.groupe + '"]').forEach(c => { c.checked = t.checked; }));
  f.querySelectorAll('[data-g]').forEach(c => c.onchange = () => { const l = [...f.querySelectorAll('[data-g="' + c.dataset.g + '"]')]; f.querySelector('[data-groupe="' + c.dataset.g + '"]').checked = l.every(x => x.checked); });
  f.querySelector('#bq-tout').onclick = () => f.querySelectorAll('input[type=checkbox]').forEach(c => { c.checked = true; });
  f.querySelector('#bq-rien').onclick = () => f.querySelectorAll('input[type=checkbox]').forEach(c => { c.checked = false; });
  f.querySelector('#bq-ok').onclick = async () => {
    const ids = cases().filter(c => c.checked).map(c => c.value); if (!ids.length) return toast('Rien de coché');
    await action('banque', null, ids.join(',')); f.remove(); toast(ids.length + ' façon(s) de tuer ajoutée(s)');
  };
}

// ---------- Banque de façons de tuer (gérée ici, sans toucher à la base) ----------
const SANS_THEME = 'Sans thème';
const normT = x => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function lireListe(txt) {   // « Thème : » puis une façon de tuer par ligne
  let th = null; const l = [];
  txt.split(/\r?\n/).map(x => x.trim()).filter(Boolean).forEach(x => {
    if (/:\s*$/.test(x)) th = x.replace(/\s*:\s*$/, '').replace(/^[-•*\s]+/, '');
    else l.push({ texte: x.replace(/^[-•*\s]+/, ''), theme: th });
  });
  return l;
}
async function voirIdees() {
  const f = plein('<div id="bi"></div>');
  const zoneB = f.querySelector('#bi');
  const act = (nom, id, obj) => rpc('killer_admin_action', { p_partie: PARTIE, p_code: code, p_action: nom, p_id: id, p_texte: obj == null ? null : JSON.stringify(obj) })
    .then(r => { if (!r.ok) toast(r.err || 'Erreur'); return r; }).catch(() => { toast('Problème de connexion'); return { ok: false }; });
  let idees = [];
  const recharger = async () => {
    const r = await rpc('killer_admin_idees', { p_partie: PARTIE, p_code: code }).catch(() => null);
    if (!r || !r.ok) return toast('Problème de connexion');
    idees = r.idees; dessinerB();
  };
  const dessinerB = () => {
    const groupes = {}; idees.forEach(m => { const g = m.theme || SANS_THEME; (groupes[g] = groupes[g] || []).push(m); });
    const themes = Object.keys(groupes).filter(t => t !== SANS_THEME);
    zoneB.innerHTML = '<h2 style="font-size:30px">Banque de missions</h2><p class="machine muted">' + idees.length + ' missions · ' + themes.length + ' thèmes · les chiffres cumulent toutes les soirées</p>' +
      '<div class="carte"><textarea id="bi-t" rows="2" maxlength="200" placeholder="Nouvelle mission"></textarea>' +
      '<input id="bi-th" list="bi-themes" maxlength="60" placeholder="Thème"><datalist id="bi-themes">' + themes.map(t => '<option value="' + esc(t) + '">').join('') + '</datalist>' +
      '<button class="btn petit plein" id="bi-ok">Ajouter</button></div>' +
      Object.keys(groupes).map(g => '<div class="bq bq-theme"><span>' + esc(g) + ' · ' + groupes[g].length + '</span></div>' + groupes[g].map(m =>
        '<div class="ma-mission" data-l="' + m.id + '"><span>' + (m.echangee >= 2 && !m.reussie ? '⚠ ' : '') + esc(m.texte) + (m.distribuee ? '<br><small class="muted">distribuée ' + m.distribuee + ' · échangée ' + m.echangee + ' · réussie ' + m.reussie + (m.minutes ? ' · ' + Math.round(m.minutes) + ' min en moyenne' : '') + '</small>' : '') + '</span><button class="btn petit discret" data-mod="' + m.id + '">modifier</button><button class="btn petit discret" data-sup="' + m.id + '">✕</button></div>').join('')).join('') +
      '<details class="carte" style="margin-top:18px"><summary>Importer une liste</summary>' +
      '<p class="machine muted" style="font-size:13px">Une ligne qui finit par « : » est un thème, les suivantes sont ses missions.</p>' +
      '<textarea id="bi-imp" rows="10" placeholder="Soirée jeux :&#10;Faire lancer tes dés par ta victime"></textarea><p class="machine" id="bi-apercu"></p>' +
      '<button class="btn petit plein" id="bi-aj">Ajouter à la banque</button><button class="btn petit discret" id="bi-rem">Remplacer toute la banque</button></details>' +
      '<button class="btn petit" id="bi-exp">Copier toute la banque</button>';
    const q = x => zoneB.querySelector(x);
    q('#bi-ok').onclick = async () => {
      const t = q('#bi-t').value.trim(); if (!t) return;
      const r = await act('idee_ajouter', null, { texte: t, theme: q('#bi-th').value.trim() });
      if (r.ok) { toast(r.doublons ? 'Déjà dans la banque' : 'Ajoutée'); recharger(); }
    };
    zoneB.querySelectorAll('[data-sup]').forEach(b => b.onclick = async () => {
      const m = idees.find(x => x.id === +b.dataset.sup);
      if (await fenetre('<h3>Supprimer ?</h3><p>' + esc(m.texte) + '</p>', [{ t: 'Supprimer', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }])) { await act('idee_supprimer', m.id); recharger(); }
    });
    zoneB.querySelectorAll('[data-mod]').forEach(b => b.onclick = () => {
      const m = idees.find(x => x.id === +b.dataset.mod), l = zoneB.querySelector('[data-l="' + m.id + '"]');
      l.outerHTML = '<div class="carte" data-l="' + m.id + '"><textarea id="bm-t" rows="2" maxlength="200">' + esc(m.texte) + '</textarea>' +
        '<input id="bm-th" list="bi-themes" maxlength="60" value="' + esc(m.theme || '') + '" placeholder="Thème">' +
        '<button class="btn petit plein" id="bm-ok">Enregistrer</button><button class="btn petit discret" id="bm-non">Annuler</button></div>';
      q('#bm-non').onclick = dessinerB;
      q('#bm-ok').onclick = async () => { const r = await act('idee_modifier', m.id, { texte: q('#bm-t').value, theme: q('#bm-th').value }); if (r.ok) recharger(); };
    });
    const deja = new Set(idees.map(m => normT(m.texte)));
    q('#bi-imp').oninput = () => {
      const l = lireListe(q('#bi-imp').value), th = new Set(l.map(x => x.theme || SANS_THEME)), d = l.filter(x => deja.has(normT(x.texte))).length;
      q('#bi-apercu').textContent = l.length ? l.length + ' façon' + (l.length > 1 ? 's' : '') + ' de tuer · ' + th.size + ' thème' + (th.size > 1 ? 's' : '') + (d ? ' · ' + d + ' déjà présente' + (d > 1 ? 's' : '') : '') : '';
    };
    const importer = async remplacer => {
      const l = lireListe(q('#bi-imp').value); if (!l.length) return toast('Rien à importer');
      if (remplacer && !await fenetre('<h3>Remplacer toute la banque ?</h3><p>Les ' + idees.length + ' façons de tuer actuelles seront supprimées de la banque. Les parties ne sont pas touchées.</p>',
        [{ t: 'Remplacer', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }])) return;
      const r = await act('idees_importer', null, { remplacer, lignes: l });
      if (r.ok) { toast(r.ajoutees + ' ajoutée' + (r.ajoutees > 1 ? 's' : '') + (r.doublons ? ', ' + r.doublons + ' déjà présente' + (r.doublons > 1 ? 's' : '') : '')); recharger(); }
    };
    q('#bi-aj').onclick = () => importer(false);
    q('#bi-rem').onclick = () => importer(true);
    q('#bi-exp').onclick = async () => {
      const txt = Object.keys(groupes).map(g => g + ' :\n' + groupes[g].map(m => m.texte).join('\n')).join('\n\n');
      try { await navigator.clipboard.writeText(txt); toast('Banque copiée'); }
      catch (e) { const d = q('details'); d.open = true; q('#bi-imp').value = txt; q('#bi-imp').select(); toast('Sélectionne le texte et copie-le'); }
    };
  };
  recharger();
}

// ---------- Créer une partie ----------
async function creerPartie() {
  const opts = '<option value="">Je ne joue pas</option>' + (A.profils || []).map(p => '<option value="' + p.id + '">' + esc(p.nom) + '</option>').join('') + '<option value="__nouveau">Un autre nom…</option>';
  const f = plein('<h2 style="font-size:30px">Nouvelle partie</h2>' +
    (A.partie && A.partie.etat === 'finie' ? '<p class="etat">La partie « ' + esc(A.partie.nom) + ' » sera archivée : tout est conservé.</p>' : '') +
    '<div class="lbl">Nom de la partie</div><input id="cp-nom" maxlength="80" placeholder="Ex. : Réveillon 2026">' +
    '<div class="lbl" style="margin-top:12px">Tu joues ?</div><select id="cp-orga">' + opts + '</select>' +
    '<input id="cp-autre" placeholder="Ton prénom de joueur" style="display:none">' +
    '<p class="machine muted" style="font-size:13px">Si tu joues, les façons de tuer que tu liras ici ne pourront jamais servir contre toi.</p>' +
    '<button class="btn rouge" id="cp-ok">Créer la partie</button>');
  const sel = f.querySelector('#cp-orga'), autre = f.querySelector('#cp-autre');
  sel.onchange = () => { autre.style.display = sel.value === '__nouveau' ? 'block' : 'none'; };
  f.querySelector('#cp-ok').onclick = async () => {
    const nom = f.querySelector('#cp-nom').value.trim(); if (!nom) return toast('Donne un nom à la partie');
    const r = await action('creer_partie', sel.value && sel.value !== '__nouveau' ? +sel.value : null, nom);
    if (!r || !r.ok) return;
    if (sel.value === '__nouveau' && autre.value.trim()) await action('orga_nom', null, autre.value.trim());
    f.remove(); toast('Partie créée : inscriptions ouvertes');
    voirBanque();
  };
}

function dessinerSansPartie() {
  cles = {};
  app.innerHTML = '<div class="carte centre"><h2 style="font-size:26px">Pas de partie en cours</h2><button class="btn rouge" id="sp-creer">Créer une partie</button>' +
    '<button class="btn" id="sp-arch">Parties et joueurs</button><button class="btn" id="sp-idees">Banque de façons de tuer</button></div>' + reglagesHtml();
  $('#sp-creer').onclick = creerPartie; $('#sp-arch').onclick = voirArchives; $('#sp-idees').onclick = voirIdees; brancherReglages();
}
function reglagesHtml() {
  return '<details class="carte"><summary>Réglages</summary><div class="lbl" style="margin-top:10px">Nouveau mot de passe organisateur</div><input id="mdp1" type="password" autocomplete="new-password">' +
    '<button class="btn petit" id="mdp-ok">Changer</button>' +
    '<p class="centre"><a class="muted" href="' + (TEST ? 'admin.html' : 'admin.html?test=1') + '">' + (TEST ? 'Aller aux vraies parties' : 'Aller à l\'espace de test') + '</a></p>' +
    '<p class="centre"><button class="btn petit discret" id="quitter">Se déconnecter</button></p></details>';
}
function brancherReglages() {
  $('#mdp-ok').onclick = async () => {
    const v = $('#mdp1').value; if (v.length < 4) return toast('Au moins 4 caractères');
    const r = await action('mdp', null, v);
    if (r && r.ok) { code = v; try { sessionStorage.setItem(CLE_SS, code); } catch (e) {} toast('Mot de passe changé'); $('#mdp1').value = ''; }
  };
  $('#quitter').onclick = () => { code = null; try { sessionStorage.removeItem(CLE_SS); } catch (e) {} ecranCode(); };
}

let cles = {};
function zone(id, html) {   // ne redessine une zone que si elle a changé, et jamais pendant une saisie
  const el = document.getElementById(id); if (!el) return;
  if (cles[id] === html) return;
  if (el.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  cles[id] = html; el.innerHTML = html;
}

function dessiner() {
  if (!A.partie) return dessinerSansPartie();
  if (!document.getElementById('z-etat')) {
    cles = {};
    app.innerHTML = '<div id="z-tete"></div><div id="z-etat"></div><div id="z-dem"></div><div class="carte"><h3>Joueurs</h3><div id="z-j"></div>' +
      '<div class="ajout" style="margin-top:12px"><input id="nouveau" placeholder="Ajouter un joueur"><button class="btn petit plein" id="ajouter">Ajouter</button></div></div>' +
      '<div class="carte"><h3>Façons de tuer</h3><div id="z-mt"></div><div id="z-m"></div>' +
      '<div class="ajout" style="margin-top:12px"><input id="nm" maxlength="200" placeholder="Ajouter une façon de tuer (Lui faire…)"><button class="btn petit plein" id="madd">Ajouter</button></div></div>' +
      '<div class="carte liens"><h3>Liens</h3><div id="z-l"></div></div>' + reglagesHtml();
    brancherReglages();
    $('#ajouter').onclick = () => { const v = $('#nouveau').value.trim(); if (v) { $('#nouveau').value = ''; action('ajouter', null, v); } };
    $('#nouveau').onkeydown = e => { if (e.key === 'Enter') $('#ajouter').click(); };
    $('#madd').onclick = () => { const v = $('#nm').value.trim(); if (v) { $('#nm').value = ''; action('mission_ajouter', null, v); } };
    app.addEventListener('click', clic);
    app.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('textarea[data-m]')) action('mission_modifier', +t.dataset.m, t.value);
      if (t.id === 'orga') {
        if (t.value === '__nouveau') { fenetre('<h3>Sous quel prénom joues-tu ?</h3><input>', [{ t: 'OK', v: 'champ', cls: 'rouge' }, { t: 'Annuler', v: null, cls: 'discret' }]).then(n => { if (n && n.trim()) action('orga_nom', null, n.trim()); else charger(); }); }
        else if (t.value && !A.orga && A.nb_missions > 0) {
          fenetre('<h3>Tu joues ?</h3><p>Tu as pu lire les ' + A.nb_missions + ' façons de tuer déjà dans la partie : aucune ne servira contre toi. Seules celles proposées à partir de maintenant pourront te viser.</p>',
            [{ t: 'Oui, je joue', v: true, cls: 'rouge' }, { t: 'Annuler', v: false, cls: 'discret' }]).then(ok => { if (ok) action('orga', +t.value); else { cles['z-mt'] = ''; charger(); } });
        }
        else action('orga', t.value ? +t.value : null);
      }
    });
  }
  const js = A.joueurs, ins = js.filter(j => j.inscrit && j.statut !== 'parti'), viv = js.filter(j => j.inscrit && j.statut === 'vivant');
  const nbViv = A.nb_survivants != null ? A.nb_survivants : viv.length;
  const e = A.etat;
  zone('z-tete', '<div class="carte centre"><div class="lbl">' + (TEST ? 'Espace de test' : 'Partie') + '</div><div class="grand" style="margin:4px 0">' + esc(A.partie.nom) + '</div>' +
    '<button class="btn petit plein" data-a="tele">Écran télé</button><button class="btn petit" data-a="archives">Parties et joueurs</button><button class="btn petit" data-a="idees">Banque</button></div>');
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
    (e === 'finie' ? '<button class="btn rouge" data-a="archiver">Archiver la partie</button><button class="btn petit discret" data-a="creer">Archiver et créer une nouvelle partie</button>' : '') + '</div>');

  // une victime ne répond pas depuis 10 minutes : alerte (une fois par déclaration)
  A.demandes.filter(d => d.etat === 'attente' && d.minutes >= 10 && !alertes.has(d.id)).forEach(d => {
    alertes.add(d.id); bip(); try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch (e) {}
    toast(d.victime + ' ne répond pas depuis 10 minutes');
  });
  zone('z-dem', A.demandes.length ? '<div class="carte"><h3>À arbitrer</h3>' + A.demandes.map(d =>
    '<div class="demande' + (d.etat === 'attente' && d.minutes >= 10 ? ' alerte' : '') + '"><b>' + esc(d.tueur) + '</b> dit avoir éliminé <b>' + esc(d.victime) + '</b><br><span class="muted">Mission : ' + esc(d.mission) + '</span><br>' +
    (d.etat === 'contestee' ? esc(d.victime) + ' conteste.' : d.minutes < 1 ? 'Attend la réponse de ' + esc(d.victime) + '.' : 'Pas de réponse depuis ' + d.minutes + ' min.') +
    '<div><button class="btn petit plein" data-a="arbitrer_ok" data-id="' + d.id + '">Valider</button><button class="btn petit" data-a="arbitrer_non" data-id="' + d.id + '">Refuser</button></div></div>').join('') + '</div>' : '');

  zone('z-j', js.map(j => {
    const b = j.renonce ? '<span class="badge">ne joue pas</span>' : j.statut === 'parti' ? '<span class="badge">parti</span>' : j.statut === 'elimine' ? '<span class="badge mort">éliminé·e</span>'
      : e === 'finie' && j.statut === 'vivant' ? '<span class="badge ok">en vie</span>' : j.inscrit ? '<span class="badge ok">inscrit·e</span>' : '<span class="badge">pas inscrit·e</span>';
    return '<div class="ligne"><span class="n">' + esc(j.nom) + (j.kills != null && e === 'finie' ? ' <span class="muted">(' + j.kills + ')</span>' : '') + '</span>' +
      (j.inscrit && (!A.orga || A.orga.id !== j.id) ? '<span class="badge">' + j.nb_missions + '/3 missions</span>' : '') + b +
      '<button class="btn petit discret" data-a="menu" data-id="' + j.id + '">…</button></div>';
  }).join(''));

  zone('z-mt', '<p class="machine">' + A.nb_missions + ' façon' + (A.nb_missions > 1 ? 's' : '') + ' de tuer dans la partie' +
    (A.orga ? ', dont ' + A.nb_secretes + ' proposée' + (A.nb_secretes > 1 ? 's' : '') + ' par les joueurs, que tu ne vois pas' : '') + '.</p>' +
    '<p class="machine" style="font-size:14px">Tu joues ? <select id="orga" style="width:auto;font-size:15px"><option value="">Je ne joue pas</option>' +
    (A.profils || []).map(p => '<option value="' + p.id + '"' + (A.orga && A.orga.id === p.id ? ' selected' : '') + '>Oui, sous le nom ' + esc(p.nom) + '</option>').join('') +
    '<option value="__nouveau">Oui, sous un autre nom…</option></select></p>' +
    (A.orga ? '<p class="muted machine" style="font-size:13px">Tu ne vois que les façons de tuer que tu as écrites ou reprises : elles ne serviront jamais contre toi. Celles des joueurs restent secrètes.</p>'
      : '<p class="muted machine" style="font-size:13px">Tu ne joues pas : tu vois toutes les façons de tuer.</p>') +
    (e !== 'finie' ? '<button class="btn petit" data-a="banque">Reprendre des façons de tuer d\'anciennes parties</button>' : ''));
  zone('z-m', A.missions.map(m => '<div class="mission"><textarea data-m="' + m.id + '" rows="2" maxlength="200">' + esc(m.texte) + '</textarea>' +
    '<span class="muted machine" style="font-size:12px;padding-top:12px;white-space:nowrap">' + esc(m.auteur || '') + '</span>' +
    '<button class="btn petit discret" data-a="mission_supprimer" data-id="' + m.id + '">✕</button></div>').join('') || '<p class="muted machine" style="font-size:14px">Aucune pour l\'instant.</p>');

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
  else if (a === 'tele') window.open(lien('tele.html'), '_blank');
  else if (a === 'archives') voirArchives();
  else if (a === 'idees') voirIdees();
  else if (a === 'banque') voirBanque();
  else if (a === 'creer') creerPartie();
  else if (a === 'archiver') { if (await oui('Archiver la partie ?', 'Elle reste consultable dans « Parties et joueurs ».', 'Archiver')) action('archiver'); }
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
    bt.push({ t: 'Lui donner une accusation', v: 'rendre_accusation' });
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

{ const v = $('#vers-joueur'); if (v) v.href = lien('index.html'); }   // retour à la page joueur (mode test conservé)
if (code) charger(); else ecranCode();
setInterval(() => { if (!document.hidden) charger(); }, 4000);
const alertes = new Set();
let ACa = null;
function bip() {
  try {
    ACa = ACa || new (window.AudioContext || window.webkitAudioContext)(); if (ACa.state === 'suspended') ACa.resume();
    const o = ACa.createOscillator(), g = ACa.createGain(), n = ACa.currentTime; o.frequency.value = 880; o.connect(g); g.connect(ACa.destination);
    g.gain.setValueAtTime(0.0001, n); g.gain.exponentialRampToValueAtTime(0.4, n + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, n + 0.6); o.start(n); o.stop(n + 0.65);
  } catch (e) {}
}
document.addEventListener('pointerdown', () => { try { ACa = ACa || new (window.AudioContext || window.webkitAudioContext)(); ACa.resume(); } catch (e) {} }, { once: true });
