-- =====================================================================
-- KILLER — script d'installation (à coller dans Supabase > SQL Editor)
-- Avant d'exécuter : remplace CHANGE_MOI tout en bas par ton code organisateur.
-- Le script peut être relancé : il recrée les fonctions sans toucher aux données.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Tables (fermées : aucune lecture possible avec la clé anon) ----------
create table if not exists killer_parties (
  id text primary key,                       -- 'vraie' ou 'test'
  etat text not null default 'inscription',  -- inscription | en_cours | finie
  code_admin text,                           -- code organisateur chiffré
  essais int not null default 0,
  bloque_jusqu timestamptz,
  lance_a timestamptz,
  fini_a timestamptz
);

-- ouverture de la chasse : avant cette heure, ni élimination ni accusation (null = ouverte)
alter table killer_parties add column if not exists ouverture timestamptz;

create table if not exists killer_missions (
  id serial primary key,
  texte text not null,
  active boolean not null default true,
  ordre int not null default 0
);

create table if not exists killer_joueurs (
  id serial primary key,
  partie_id text not null references killer_parties(id),
  nom text not null,
  code text,                                 -- code à 4 chiffres chiffré (null = pas encore inscrit)
  statut text not null default 'vivant',     -- vivant | elimine | parti
  cible_id int references killer_joueurs(id),
  mission_id int references killer_missions(id),
  a_accuse boolean not null default false,
  kills int not null default 0,
  dernier_kill timestamptz,
  elimine_par int references killer_joueurs(id),
  elimine_a timestamptz,
  essais int not null default 0,
  bloque_jusqu timestamptz,
  cree_a timestamptz not null default now(),
  unique (partie_id, nom)
);

create table if not exists killer_demandes (
  id serial primary key,
  partie_id text not null references killer_parties(id),
  tueur_id int not null references killer_joueurs(id),
  victime_id int not null references killer_joueurs(id),
  mission_id int references killer_missions(id),
  etat text not null default 'attente',      -- attente | contestee | validee | refusee | annulee
  vue boolean not null default false,        -- le tueur a vu le refus
  cree_a timestamptz not null default now()
);

create table if not exists killer_evenements (
  id serial primary key,
  partie_id text not null references killer_parties(id),
  type text not null,                        -- elimination | accusation_juste | accusation_fausse | depart
  victime_id int references killer_joueurs(id),
  tueur_id int references killer_joueurs(id),
  accusateur_id int references killer_joueurs(id),
  mission text,
  cree_a timestamptz not null default now()
);

-- missions proposées par les joueurs (une mission n'est jamais donnée contre son auteur)
alter table killer_missions add column if not exists partie_id text references killer_parties(id);
alter table killer_missions add column if not exists auteur_id int references killer_joueurs(id) on delete cascade;
alter table killer_joueurs add column if not exists echanges int not null default 0;
alter table killer_joueurs add column if not exists refus int[] not null default '{}';
alter table killer_demandes add column if not exists decide_a timestamptz;
alter table killer_parties add column if not exists orga_joueur_id int references killer_joueurs(id) on delete set null;
-- anciennes missions communes (première version) : retirées si elles ne servent pas
delete from killer_missions m where m.partie_id is null
  and not exists (select 1 from killer_joueurs j where j.mission_id = m.id)
  and not exists (select 1 from killer_demandes d where d.mission_id = m.id);

alter table killer_parties enable row level security;
alter table killer_missions enable row level security;
alter table killer_joueurs enable row level security;
alter table killer_demandes enable row level security;
alter table killer_evenements enable row level security;
revoke all on killer_parties, killer_missions, killer_joueurs, killer_demandes, killer_evenements from anon, authenticated;

-- ---------- Outils internes ----------

-- Vérifie le code d'un joueur, avec blocage 5 min après 5 erreurs. Renvoie ok | inconnu | bloque | code | pas_inscrit
create or replace function killer__verif(p_id int, p_code text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare j killer_joueurs;
begin
  select * into j from killer_joueurs where id = p_id;
  if not found then return 'inconnu'; end if;
  if j.code is null then return 'pas_inscrit'; end if;
  if j.bloque_jusqu is not null and j.bloque_jusqu > now() then return 'bloque'; end if;
  if crypt(coalesce(p_code, ''), j.code) = j.code then
    if j.essais > 0 or j.bloque_jusqu is not null then update killer_joueurs set essais = 0, bloque_jusqu = null where id = p_id; end if;
    return 'ok';
  end if;
  update killer_joueurs set
    bloque_jusqu = case when essais + 1 >= 5 then now() + interval '5 minutes' end,
    essais = case when essais + 1 >= 5 then 0 else essais + 1 end
  where id = p_id;
  return 'code';
end $$;

create or replace function killer__admin_ok(p_partie text, p_code text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare p killer_parties;
begin
  select * into p from killer_parties where id = p_partie for update;
  if not found then return 'inconnu'; end if;
  if p.bloque_jusqu is not null and p.bloque_jusqu > now() then return 'bloque'; end if;
  if p.code_admin is not null and crypt(coalesce(p_code, ''), p.code_admin) = p.code_admin then
    update killer_parties set essais = 0, bloque_jusqu = null where id = p_partie;
    return 'ok';
  end if;
  update killer_parties set
    bloque_jusqu = case when essais + 1 >= 5 then now() + interval '5 minutes' end,
    essais = case when essais + 1 >= 5 then 0 else essais + 1 end
  where id = p_partie;
  return 'code';
end $$;

-- Une mission active au hasard, en évitant celles déjà portées par des vivants si possible
-- Une seule action à la fois par partie (deux téléphones dans la même seconde ne peuvent pas abîmer la boucle)
create or replace function killer__verrou(p_partie text) returns void
language plpgsql security definer set search_path = public as $$
begin perform pg_advisory_xact_lock(hashtext('killer_' || coalesce(p_partie, ''))); end $$;

create or replace function killer__norm(t text) returns text
language sql immutable as $$ select regexp_replace(translate(lower(coalesce(t, '')), 'àâäáãéèêëíìîïóòôöõúùûüçñœ', 'aaaaaeeeeiiiiooooouuuucno'), '[^a-z0-9]', '', 'g') $$;

-- Une mission est interdite contre une cible si la cible l'a écrite, ou a écrit une mission au même texte
create or replace function killer__interdite(p_mission int, p_cible int) returns boolean
language sql security definer set search_path = public as $$
  select exists (select 1 from killer_missions m join killer_missions x on x.auteur_id = p_cible
    where m.id = p_mission and (m.auteur_id = p_cible or killer__norm(x.texte) = killer__norm(m.texte)))
$$;

-- Pioche une mission pour p_tueur contre p_cible : jamais écrite par la cible, ni déjà refusée,
-- de préférence une que personne d'autre n'a en main et que le tueur n'a pas écrite lui-même
create or replace function killer__piocher(p_partie text, p_tueur int, p_cible int, p_exclure int[]) returns int
language sql security definer set search_path = public as $$
  select m.id from killer_missions m
  where m.partie_id = p_partie and m.active and not killer__interdite(m.id, p_cible) and not (m.id = any(coalesce(p_exclure, '{}')))
  order by (exists (select 1 from killer_joueurs j where j.partie_id = p_partie and j.statut = 'vivant' and j.mission_id = m.id and j.id <> p_tueur)),
    (m.auteur_id is not distinct from p_tueur), random()
  limit 1
$$;

-- Vérifie qu'un joueur n'a pas en main une mission écrite par sa cible ; sinon, échange gratuit
create or replace function killer__controler(p_joueur int) returns void
language plpgsql security definer set search_path = public as $$
declare j killer_joueurs; nv int;
begin
  select * into j from killer_joueurs where id = p_joueur;
  if j.cible_id is null then return; end if;
  if j.mission_id is null or killer__interdite(j.mission_id, j.cible_id) then
    nv := killer__piocher(j.partie_id, j.id, j.cible_id, j.refus || coalesce(j.mission_id, 0));
    if nv is not null then update killer_joueurs set mission_id = nv where id = p_joueur; end if;
  end if;
end $$;

-- Sort un joueur de la boucle. Son tueur (celui qui le vise) hérite de sa cible et de sa mission.
-- p_credit : joueur à qui l'élimination est comptée (null = départ, rien n'est compté).
create or replace function killer__sortir(p_victime int, p_credit int, p_type text, p_accusateur int, p_mission text) returns void
language plpgsql security definer set search_path = public as $$
declare v killer_joueurs; pred int; nb int;
begin
  select * into v from killer_joueurs where id = p_victime for update;
  if v.statut <> 'vivant' then return; end if;
  select id into pred from killer_joueurs where partie_id = v.partie_id and statut = 'vivant' and cible_id = p_victime and id <> p_victime limit 1;
  update killer_joueurs set statut = case when p_type = 'depart' then 'parti' else 'elimine' end,
    elimine_par = p_credit, elimine_a = now(), cible_id = null, mission_id = null where id = p_victime;
  if pred is not null then
    update killer_joueurs set cible_id = v.cible_id, mission_id = v.mission_id where id = pred;
    perform killer__controler(pred);
  end if;
  if p_credit is not null then
    update killer_joueurs set kills = kills + 1, dernier_kill = now() where id = p_credit;
  end if;
  -- les demandes qui visaient ce joueur tombent ; celles qu'il avait faites restent valables (sa victime peut encore confirmer)
  update killer_demandes set etat = 'annulee'
    where partie_id = v.partie_id and etat in ('attente', 'contestee') and victime_id = p_victime;
  insert into killer_evenements (partie_id, type, victime_id, tueur_id, accusateur_id, mission)
    values (v.partie_id, p_type, p_victime, p_credit, p_accusateur, p_mission);
  select count(*) into nb from killer_joueurs where partie_id = v.partie_id and statut = 'vivant' and cible_id is not null;
  if nb <= 1 then
    update killer_joueurs set cible_id = null, mission_id = null where partie_id = v.partie_id and statut = 'vivant';
    update killer_demandes set etat = 'annulee' where partie_id = v.partie_id and etat in ('attente', 'contestee');
    update killer_parties set etat = 'finie', fini_a = now() where id = v.partie_id;
  end if;
end $$;

-- Applique une demande d'élimination si elle est toujours cohérente
create or replace function killer__valider(p_demande int) returns boolean
language plpgsql security definer set search_path = public as $$
declare d killer_demandes; t killer_joueurs; mt text;
begin
  select * into d from killer_demandes where id = p_demande for update;
  if not found or d.etat not in ('attente', 'contestee') then return false; end if;
  select * into t from killer_joueurs where id = d.tueur_id;
  -- tueur encore en jeu : la victime doit toujours être sa cible ; tueur tombé entre-temps : son élimination compte quand même
  if (select statut from killer_joueurs where id = d.victime_id) <> 'vivant' or (t.statut = 'vivant' and t.cible_id is distinct from d.victime_id) then
    update killer_demandes set etat = 'annulee' where id = p_demande; return false;
  end if;
  update killer_demandes set etat = 'validee', decide_a = now() where id = p_demande;
  update killer_missions set active = false where id = d.mission_id;   -- mission utilisée : retirée de la boîte
  select texte into mt from killer_missions where id = d.mission_id;
  perform killer__sortir(d.victime_id, d.tueur_id, 'elimination', null, mt);
  return true;
end $$;

-- Fin de partie : survivants, classement (révélé seulement à la fin)
create or replace function killer__bilan(p_partie text) returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'vainqueurs', coalesce((select json_agg(nom order by nom) from killer_joueurs where partie_id = p_partie and statut = 'vivant' and code is not null
       and kills = (select max(kills) from killer_joueurs where partie_id = p_partie and statut = 'vivant' and code is not null)), '[]'),
    'kills_vainqueur', (select max(kills) from killer_joueurs where partie_id = p_partie and statut = 'vivant' and code is not null),
    'survivants', coalesce((select json_agg(nom order by nom) from killer_joueurs where partie_id = p_partie and statut = 'vivant' and code is not null), '[]'),
    'classement', coalesce((select json_agg(json_build_object('nom', nom, 'kills', kills, 'vivant', statut = 'vivant')
        order by kills desc, (statut = 'vivant') desc, dernier_kill asc nulls last, nom)
      from killer_joueurs where partie_id = p_partie and code is not null and (kills > 0 or statut = 'vivant')), '[]'))
$$;

create or replace function killer__fil(p_partie text, p_avec_tueur boolean) returns json
language sql security definer set search_path = public as $$
  select coalesce(json_agg(x order by x_id desc), '[]') from (
    select e.id x_id, case when p_avec_tueur then json_build_object('type', e.type, 'victime', v.nom, 'mission', e.mission, 'a', e.cree_a,
        'tueur', case when e.type <> 'accusation_juste' then t.nom end, 'accusateur', a.nom)
      else json_build_object('type', e.type, 'a', e.cree_a) end x   -- pendant la partie : ni nom ni mission
    from killer_evenements e left join killer_joueurs v on v.id = e.victime_id
      left join killer_joueurs t on t.id = e.tueur_id left join killer_joueurs a on a.id = e.accusateur_id
    where e.partie_id = p_partie order by e.id desc limit 60) s
$$;

-- Insère un joueur dans une partie en cours, à un endroit tiré au hasard
create or replace function killer__inserer(p_id int) returns void
language plpgsql security definer set search_path = public as $$
declare j killer_joueurs; p int; c int;
begin
  select * into j from killer_joueurs where id = p_id;
  select id, cible_id into p, c from killer_joueurs where partie_id = j.partie_id and statut = 'vivant' and cible_id is not null and id <> p_id order by random() limit 1;
  if p is null then return; end if;
  update killer_joueurs set cible_id = c, statut = 'vivant', mission_id = killer__piocher(j.partie_id, p_id, c, j.refus) where id = p_id;
  update killer_joueurs set cible_id = p_id where id = p;
  perform killer__controler(p);
end $$;

-- ---------- Fonctions publiques : joueurs ----------

create or replace function killer_noms(p_partie text) returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'etat', (select etat from killer_parties where id = p_partie),
    'joueurs', coalesce((select json_agg(json_build_object('id', id, 'nom', nom, 'inscrit', code is not null) order by nom)
      from killer_joueurs where partie_id = p_partie and statut <> 'parti'), '[]'))
$$;

create or replace function killer_inscrire(p_partie text, p_id int, p_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare j killer_joueurs; e text;
begin
  if p_code !~ '^[0-9]{4}$' then return json_build_object('ok', false, 'err', 'Le code doit faire 4 chiffres'); end if;
  perform killer__verrou(p_partie);
  select * into j from killer_joueurs where id = p_id and partie_id = p_partie for update;
  if not found then return json_build_object('ok', false, 'err', 'Joueur inconnu'); end if;
  if j.code is not null then return json_build_object('ok', false, 'err', 'Ce nom est déjà inscrit'); end if;
  update killer_joueurs set code = crypt(p_code, gen_salt('bf', 6)) where id = p_id;
  select etat into e from killer_parties where id = p_partie;
  -- arrivée en cours de partie : on l'insère dans la boucle (sauf s'il y est déjà, ou s'il a été éliminé)
  if e = 'en_cours' and j.statut = 'vivant' and j.cible_id is null then perform killer__inserer(p_id); end if;
  return json_build_object('ok', true);
end $$;

create or replace function killer__ouvert(p_partie text) returns boolean
language sql security definer set search_path = public as $$
  select coalesce((select ouverture is null or ouverture <= now() from killer_parties where id = p_partie), true)
$$;

-- Entrée par prénom tapé + code : inscription la première fois, reconnexion ensuite
create or replace function killer_entrer(p_partie text, p_nom text, p_code text, p_creer boolean) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare n text := trim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); j killer_joueurs; v text; e text;
begin
  if length(n) < 2 or length(n) > 30 then return json_build_object('ok', false, 'err', 'Tape ton prénom (2 à 30 caractères)'); end if;
  if p_code !~ '^[0-9]{4}$' then return json_build_object('ok', false, 'err', 'Le code doit faire 4 chiffres'); end if;
  perform killer__verrou(p_partie);
  select etat into e from killer_parties where id = p_partie;
  if e is null then return json_build_object('ok', false, 'err', 'Partie inconnue'); end if;
  select * into j from killer_joueurs where partie_id = p_partie and killer__norm(nom) = killer__norm(n) order by (code is not null) desc, id limit 1;
  if found and j.code is not null then
    v := killer__verif(j.id, p_code);
    if v = 'ok' then return json_build_object('ok', true, 'id', j.id, 'nom', j.nom); end if;
    if v = 'bloque' then return json_build_object('ok', false, 'err', 'Trop d''essais : réessaie dans 5 minutes'); end if;
    return json_build_object('ok', false, 'err', 'pris', 'nom', j.nom);
  end if;
  if not coalesce(p_creer, false) then return json_build_object('ok', false, 'err', 'nouveau', 'nom', coalesce(j.nom, upper(left(n, 1)) || substr(n, 2))); end if;
  if e = 'finie' then return json_build_object('ok', false, 'err', 'La partie est terminée'); end if;
  if not found then
    insert into killer_joueurs (partie_id, nom) values (p_partie, upper(left(n, 1)) || substr(n, 2)) returning * into j;
  end if;
  update killer_joueurs set code = crypt(p_code, gen_salt('bf', 6)), essais = 0, bloque_jusqu = null where id = j.id;
  -- arrivée en cours de partie : insertion dans la boucle
  if e = 'en_cours' and j.statut = 'vivant' and j.cible_id is null then perform killer__inserer(j.id); end if;
  return json_build_object('ok', true, 'id', j.id, 'nom', j.nom, 'nouveau', true);
end $$;

create or replace function killer_moi(p_id int, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; j killer_joueurs; e text; r json; dc json; md json; tueur text;
begin
  v := killer__verif(p_id, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select * into j from killer_joueurs where id = p_id;
  select etat into e from killer_parties where id = j.partie_id;
  select json_build_object('id', d.id, 'tueur', t.nom, 'mission', m.texte, 'etat', d.etat) into dc
    from killer_demandes d join killer_joueurs t on t.id = d.tueur_id left join killer_missions m on m.id = d.mission_id
    where d.victime_id = p_id and d.etat in ('attente', 'contestee') order by d.id desc limit 1;
  select json_build_object('id', d.id, 'victime', v2.nom, 'etat', d.etat) into md
    from killer_demandes d join killer_joueurs v2 on v2.id = d.victime_id
    where d.tueur_id = p_id and (d.etat in ('attente', 'contestee') or (d.etat = 'refusee' and not d.vue)) order by d.id desc limit 1;
  select nom into tueur from killer_joueurs where id = j.elimine_par;
  r := json_build_object('ok', true, 'etat', e, 'nom', j.nom, 'statut', j.statut, 'kills', j.kills, 'a_accuse', j.a_accuse,
    'cible', (select nom from killer_joueurs where id = j.cible_id),
    'mission', (select texte from killer_missions where id = j.mission_id),
    'contre_moi', dc, 'ma_demande', md, 'elimine_par', tueur,
    'suspects', coalesce((select json_agg(json_build_object('id', id, 'nom', nom) order by nom) from killer_joueurs
       where partie_id = j.partie_id and code is not null and id <> p_id and (statut <> 'parti' or elimine_a is not null)), '[]'),
    'mes_missions', coalesce((select json_agg(json_build_object('id', id, 'texte', texte) order by id) from killer_missions where auteur_id = p_id), '[]'),
    'echanges_restants', greatest(0, 3 - j.echanges),
    'nb_inscrits', (select count(*) from killer_joueurs where partie_id = j.partie_id and code is not null and statut <> 'parti'),
    'total', (select count(*) from killer_joueurs where partie_id = j.partie_id and code is not null),
    'en_jeu', (select count(*) from killer_joueurs where partie_id = j.partie_id and code is not null and statut = 'vivant'),
    'ouverture', (select ouverture from killer_parties where id = j.partie_id), 'ouvert', killer__ouvert(j.partie_id),
    'victimes', coalesce((select json_agg(nom order by elimine_a) from killer_joueurs where elimine_par = p_id and statut = 'elimine'), '[]'),
    'bilan', case when e = 'finie' then killer__bilan(j.partie_id) end);
  return r;
end $$;

create or replace function killer_eliminer(p_id int, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; j killer_joueurs; e text;
begin
  perform killer__verrou((select partie_id from killer_joueurs where id = p_id));   -- d'abord le verrou de la partie
  v := killer__verif(p_id, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select * into j from killer_joueurs where id = p_id for update;
  if (select etat from killer_parties where id = j.partie_id) <> 'en_cours' or j.statut <> 'vivant' or j.cible_id is null then
    return json_build_object('ok', false, 'err', 'Action impossible maintenant'); end if;
  if exists (select 1 from killer_demandes where tueur_id = p_id and etat = 'refusee' and decide_a > now() - interval '5 minutes') then
    return json_build_object('ok', false, 'err', 'Déclaration refusée il y a moins de 5 minutes : patiente un peu'); end if;
  if not killer__ouvert(j.partie_id) then return json_build_object('ok', false, 'err', 'La chasse n''est pas encore ouverte'); end if;
  if exists (select 1 from killer_demandes where victime_id = p_id and etat in ('attente', 'contestee')) then
    return json_build_object('ok', false, 'err', 'Quelqu''un dit t''avoir éliminé·e : réponds d''abord'); end if;
  if exists (select 1 from killer_demandes where tueur_id = p_id and etat in ('attente', 'contestee')) then
    return json_build_object('ok', false, 'err', 'Une élimination est déjà en attente'); end if;
  update killer_demandes set vue = true where tueur_id = p_id and etat = 'refusee';
  insert into killer_demandes (partie_id, tueur_id, victime_id, mission_id) values (j.partie_id, p_id, j.cible_id, j.mission_id);
  return json_build_object('ok', true);
end $$;

create or replace function killer_vu_refus(p_id int, p_code text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if killer__verif(p_id, p_code) <> 'ok' then return json_build_object('ok', false); end if;
  update killer_demandes set vue = true where tueur_id = p_id and etat = 'refusee';
  return json_build_object('ok', true);
end $$;

create or replace function killer_repondre(p_id int, p_code text, p_demande int, p_confirme boolean) returns json
language plpgsql security definer set search_path = public as $$
declare v text; d killer_demandes;
begin
  perform killer__verrou((select partie_id from killer_joueurs where id = p_id));   -- d'abord le verrou de la partie
  v := killer__verif(p_id, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select * into d from killer_demandes where id = p_demande and victime_id = p_id for update;
  if not found or d.etat not in ('attente', 'contestee') then return json_build_object('ok', false, 'err', 'Demande expirée'); end if;
  if p_confirme then
    if not killer__valider(p_demande) then return json_build_object('ok', false, 'err', 'Demande expirée'); end if;
  else
    update killer_demandes set etat = 'contestee' where id = p_demande;
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function killer_accuser(p_id int, p_code text, p_suspect int) returns json
language plpgsql security definer set search_path = public as $$
declare v text; j killer_joueurs; s killer_joueurs; vrai int; mt text;
begin
  perform killer__verrou((select partie_id from killer_joueurs where id = p_id));   -- d'abord le verrou de la partie
  v := killer__verif(p_id, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select * into j from killer_joueurs where id = p_id for update;
  if (select etat from killer_parties where id = j.partie_id) <> 'en_cours' or j.statut <> 'vivant' then
    return json_build_object('ok', false, 'err', 'Action impossible maintenant'); end if;
  if not killer__ouvert(j.partie_id) then return json_build_object('ok', false, 'err', 'La chasse n''est pas encore ouverte'); end if;
  if j.a_accuse then return json_build_object('ok', false, 'err', 'Tu as déjà utilisé ton accusation'); end if;
  if exists (select 1 from killer_demandes where victime_id = p_id and etat in ('attente', 'contestee')) then
    return json_build_object('ok', false, 'err', 'Quelqu''un dit t''avoir éliminé·e : réponds d''abord'); end if;
  select * into s from killer_joueurs where id = p_suspect and partie_id = j.partie_id and code is not null;
  if not found or s.id = p_id then return json_build_object('ok', false, 'err', 'Joueur introuvable'); end if;
  update killer_joueurs set a_accuse = true where id = p_id;
  -- accuser un joueur déjà éliminé (ou qui ne te vise pas) est une erreur
  if s.statut = 'vivant' and s.cible_id = p_id then
    select texte into mt from killer_missions where id = s.mission_id;
    perform killer__sortir(s.id, p_id, 'accusation_juste', p_id, mt);
    return json_build_object('ok', true, 'juste', true, 'nom', s.nom);
  else
    select id into vrai from killer_joueurs where partie_id = j.partie_id and statut = 'vivant' and cible_id = p_id limit 1;
    perform killer__sortir(p_id, vrai, 'accusation_fausse', p_id, null);
    return json_build_object('ok', true, 'juste', false, 'nom', s.nom);
  end if;
end $$;

-- Propositions de missions (3 maximum par joueur, modifiables jusqu'au lancement)
create or replace function killer_proposer(p_id int, p_code text, p_mission int, p_texte text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; j killer_joueurs; e text; t text := trim(coalesce(p_texte, ''));
begin
  v := killer__verif(p_id, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select * into j from killer_joueurs where id = p_id;
  select etat into e from killer_parties where id = j.partie_id;
  if p_mission is null then
    if t = '' then return json_build_object('ok', false, 'err', 'Mission vide'); end if;
    if e = 'finie' then return json_build_object('ok', false, 'err', 'Partie terminée'); end if;
    if (select count(*) from killer_missions where auteur_id = p_id) >= 3 then return json_build_object('ok', false, 'err', '3 missions maximum'); end if;
    insert into killer_missions (texte, partie_id, auteur_id) values (left(t, 200), j.partie_id, p_id);
  else
    if not exists (select 1 from killer_missions where id = p_mission and auteur_id = p_id) then return json_build_object('ok', false, 'err', 'Mission introuvable'); end if;
    if e <> 'inscription' then return json_build_object('ok', false, 'err', 'La partie est lancée : tes missions ne peuvent plus changer'); end if;
    if t = '' then delete from killer_missions where id = p_mission; else update killer_missions set texte = left(t, 200) where id = p_mission; end if;
  end if;
  return json_build_object('ok', true);
end $$;

-- Échanger sa mission (3 fois pour toute la partie)
create or replace function killer_echanger(p_id int, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; j killer_joueurs; nv int;
begin
  perform killer__verrou((select partie_id from killer_joueurs where id = p_id));   -- d'abord le verrou de la partie
  v := killer__verif(p_id, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select * into j from killer_joueurs where id = p_id for update;
  if (select etat from killer_parties where id = j.partie_id) <> 'en_cours' or j.statut <> 'vivant' or j.cible_id is null then
    return json_build_object('ok', false, 'err', 'Action impossible maintenant'); end if;
  if j.echanges >= 3 then return json_build_object('ok', false, 'err', 'Tu as déjà utilisé tes 3 échanges'); end if;
  if exists (select 1 from killer_demandes where tueur_id = p_id and etat in ('attente', 'contestee')) then
    return json_build_object('ok', false, 'err', 'Une élimination est en attente'); end if;
  nv := killer__piocher(j.partie_id, p_id, j.cible_id, j.refus || coalesce(j.mission_id, 0));
  if nv is null then return json_build_object('ok', false, 'err', 'Aucune autre mission disponible'); end if;
  update killer_joueurs set mission_id = nv, echanges = echanges + 1, refus = refus || coalesce(j.mission_id, 0) where id = p_id;
  return json_build_object('ok', true, 'restants', 2 - j.echanges);
end $$;

create or replace function killer_abandonner(p_id int, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; j killer_joueurs;
begin
  perform killer__verrou((select partie_id from killer_joueurs where id = p_id));   -- d'abord le verrou de la partie
  v := killer__verif(p_id, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select * into j from killer_joueurs where id = p_id;
  if j.statut <> 'vivant' then return json_build_object('ok', false, 'err', 'Tu n''es plus en jeu'); end if;
  -- quelqu'un dit t'avoir eu : abandonner vaut confirmation
  if exists (select 1 from killer_demandes where victime_id = p_id and etat in ('attente', 'contestee')) then
    perform killer__valider((select id from killer_demandes where victime_id = p_id and etat in ('attente', 'contestee') order by id limit 1));
    return json_build_object('ok', true);
  end if;
  if (select etat from killer_parties where id = j.partie_id) = 'en_cours' then
    perform killer__sortir(p_id, null, 'depart', null, null);   -- son tueur hérite, sans élimination comptée
  else
    update killer_joueurs set statut = 'parti' where id = p_id;
  end if;
  return json_build_object('ok', true);
end $$;

-- ---------- Écran télé ----------

create or replace function killer_tele(p_partie text) returns json
language plpgsql security definer set search_path = public as $$
declare e text;
begin
  select etat into e from killer_parties where id = p_partie;
  return json_build_object('etat', e,
    'ouverture', (select ouverture from killer_parties where id = p_partie), 'ouvert', killer__ouvert(p_partie),
    'total', (select count(*) from killer_joueurs where partie_id = p_partie and code is not null and (statut <> 'parti' or elimine_a is not null)),
    'nb_survivants', (select count(*) from killer_joueurs where partie_id = p_partie and code is not null and statut = 'vivant'),
    -- les noms ne sont montrés qu'avant le lancement (liste des inscrits) et à la fin
    'inscrits', case when e <> 'en_cours' then coalesce((select json_agg(nom order by nom) from killer_joueurs where partie_id = p_partie and code is not null and statut <> 'parti'), '[]') end,
    'nb_missions', (select count(*) from killer_missions where partie_id = p_partie and active),
    'fil', killer__fil(p_partie, e = 'finie'),
    'bilan', case when e = 'finie' then killer__bilan(p_partie) end);
end $$;

-- ---------- Fonctions publiques : organisateur (jamais de cible renvoyée) ----------

create or replace function killer_admin(p_partie text, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; e text;
begin
  v := killer__admin_ok(p_partie, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select etat into e from killer_parties where id = p_partie;
  return json_build_object('ok', true, 'etat', e,
    'ouverture', (select ouverture from killer_parties where id = p_partie), 'ouvert', killer__ouvert(p_partie),
    -- pendant la partie, l'organisateur (qui joue aussi) ne voit pas qui est éliminé
    'joueurs', coalesce((select json_agg(json_build_object('id', j.id, 'nom', j.nom, 'inscrit', j.code is not null, 'statut', case when e = 'en_cours' then null else j.statut end,
        'renonce', j.statut = 'parti' and j.elimine_a is null,
        'kills', case when e = 'finie' then j.kills end, 'nb_missions', (select count(*) from killer_missions m where m.auteur_id = j.id)) order by j.nom)
      from killer_joueurs j where j.partie_id = p_partie), '[]'),
    'nb_survivants', (select count(*) from killer_joueurs where partie_id = p_partie and code is not null and statut = 'vivant'),
    'orga', (select json_build_object('id', id, 'nom', nom) from killer_joueurs where id = (select orga_joueur_id from killer_parties where id = p_partie)),
    'nb_missions', (select count(*) from killer_missions where partie_id = p_partie and active),
    'demandes', coalesce((select json_agg(json_build_object('id', d.id, 'tueur', t.nom, 'victime', vi.nom, 'mission', m.texte,
        'etat', d.etat, 'minutes', floor(extract(epoch from now() - d.cree_a) / 60)) order by d.id)
      from killer_demandes d join killer_joueurs t on t.id = d.tueur_id join killer_joueurs vi on vi.id = d.victime_id
      left join killer_missions m on m.id = d.mission_id
      where d.partie_id = p_partie and (d.etat = 'contestee' or (d.etat = 'attente' and d.cree_a < now() - interval '10 minutes'))), '[]'),
    -- l'organisateur ne voit que SES missions (jamais celles des autres joueurs)
    'missions', coalesce((select json_agg(json_build_object('id', id, 'texte', texte) order by id) from killer_missions
      where auteur_id = (select orga_joueur_id from killer_parties where id = p_partie)), '[]'),
    'bilan', case when e = 'finie' then killer__bilan(p_partie) end);
end $$;

create or replace function killer_admin_action(p_partie text, p_code text, p_action text, p_id int default null, p_texte text default null) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v text; e text; ids int[]; ms int[]; n int; i int; nb int;
begin
  perform killer__verrou(p_partie);
  v := killer__admin_ok(p_partie, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  select etat into e from killer_parties where id = p_partie;

  if p_action = 'ajouter' then
    if coalesce(trim(p_texte), '') = '' then return json_build_object('ok', false, 'err', 'Nom vide'); end if;
    if exists (select 1 from killer_joueurs where partie_id = p_partie and lower(nom) = lower(trim(p_texte))) then
      return json_build_object('ok', false, 'err', 'Ce nom existe déjà'); end if;
    insert into killer_joueurs (partie_id, nom) values (p_partie, trim(p_texte));

  elsif p_action = 'renommer' then
    update killer_joueurs set nom = trim(p_texte) where id = p_id and partie_id = p_partie;

  elsif p_action = 'supprimer' then
    if e <> 'inscription' then return json_build_object('ok', false, 'err', 'Partie lancée : utilise « Retirer »'); end if;
    delete from killer_joueurs where id = p_id and partie_id = p_partie;

  elsif p_action = 'reset_code' then
    -- le joueur garde sa place (et sa cible) : il recrée simplement un code
    update killer_joueurs set code = null, essais = 0, bloque_jusqu = null where id = p_id and partie_id = p_partie;

  elsif p_action = 'lancer' then
    if e <> 'inscription' then return json_build_object('ok', false, 'err', 'Partie déjà lancée'); end if;
    select array_agg(id order by random()) into ids from killer_joueurs where partie_id = p_partie and code is not null and statut = 'vivant';
    n := coalesce(array_length(ids, 1), 0);
    if n < 3 then return json_build_object('ok', false, 'err', 'Il faut au moins 3 joueurs inscrits'); end if;
    if (select count(*) from killer_missions where partie_id = p_partie and active) < 2 then
      return json_build_object('ok', false, 'err', 'Pas assez de missions dans la boîte'); end if;
    for i in 1..n loop
      update killer_joueurs set cible_id = ids[(i % n) + 1], mission_id = null, echanges = 0, refus = '{}',
        kills = 0, a_accuse = false, dernier_kill = null, elimine_par = null, elimine_a = null where id = ids[i];
    end loop;
    for i in 1..n loop
      update killer_joueurs set mission_id = killer__piocher(p_partie, ids[i], ids[(i % n) + 1], '{}') where id = ids[i];
    end loop;
    if exists (select 1 from killer_joueurs where id = any(ids) and mission_id is null) then
      raise exception 'Pas assez de missions variées dans la boîte pour que chacun en ait une : ajoute des missions puis relance';
    end if;
    update killer_parties set etat = 'en_cours', lance_a = now(), fini_a = null where id = p_partie;

  elsif p_action = 'arbitrer_ok' then
    if not killer__valider(p_id) then return json_build_object('ok', false, 'err', 'Demande expirée'); end if;

  elsif p_action = 'arbitrer_non' then
    update killer_demandes set etat = 'refusee', decide_a = now() where id = p_id and partie_id = p_partie and etat in ('attente', 'contestee');

  elsif p_action = 'retirer' then
    if e <> 'en_cours' then return json_build_object('ok', false, 'err', 'Partie pas en cours'); end if;
    perform killer__sortir(p_id, null, 'depart', null, null);

  elsif p_action = 'terminer' then
    -- la boucle est conservée (invisible), pour pouvoir reprendre en cas de fin par erreur
    update killer_demandes set etat = 'annulee' where partie_id = p_partie and etat in ('attente', 'contestee');
    update killer_parties set etat = 'finie', fini_a = now() where id = p_partie;

  elsif p_action = 'reinitialiser' then
    -- ceux qui avaient renoncé avant le lancement restent dehors
    update killer_joueurs set statut = 'vivant' where partie_id = p_partie and (statut = 'elimine' or (statut = 'parti' and elimine_a is not null));
    update killer_joueurs set cible_id = null, mission_id = null, kills = 0, a_accuse = false, echanges = 0, refus = '{}',
      dernier_kill = null, elimine_par = null, elimine_a = null where partie_id = p_partie;
    delete from killer_demandes where partie_id = p_partie;
    delete from killer_evenements where partie_id = p_partie;
    update killer_missions set active = true where partie_id = p_partie;   -- la boîte est remise à neuf
    update killer_parties set etat = 'inscription', lance_a = null, fini_a = null where id = p_partie;

  elsif p_action = 'nouvelle_partie' then
    -- tout recommence : joueurs, codes, missions, fil et demandes sont effacés ; retour aux inscriptions
    delete from killer_demandes where partie_id = p_partie;
    delete from killer_evenements where partie_id = p_partie;
    update killer_parties set orga_joueur_id = null where id = p_partie;
    update killer_joueurs set cible_id = null, elimine_par = null, mission_id = null where partie_id = p_partie;
    delete from killer_missions where partie_id = p_partie;
    delete from killer_joueurs where partie_id = p_partie;
    update killer_parties set etat = 'inscription', lance_a = null, fini_a = null,
      ouverture = case when p_partie = 'vraie' then '2099-01-01 00:00:00+00'::timestamptz end where id = p_partie;

  elsif p_action = 'faux_joueurs' then
    if p_partie <> 'test' then return json_build_object('ok', false, 'err', 'Réservé à la partie test'); end if;
    nb := coalesce(nullif(p_id, 0), 15);
    for i in 1..nb loop
      insert into killer_joueurs (partie_id, nom, code)
        values ('test', (array['Alix','Basile','Camille','Dina','Elio','Fanny','Gaspard','Hugo','Inès','Jules','Kenza','Léon','Maya','Noé','Olga','Pablo','Rose','Sacha','Tom','Zoé'])[1 + (i - 1) % 20]
          || case when i > 20 then ' ' || i else '' end, crypt('0000', gen_salt('bf', 6)))
        on conflict (partie_id, nom) do nothing;
    end loop;
    insert into killer_missions (texte, partie_id, auteur_id)
      select 'Mission test ' || j.nom || ' n°' || k, 'test', j.id from killer_joueurs j, generate_series(1, 2) k
      where j.partie_id = 'test' and j.code is not null and not exists (select 1 from killer_missions m where m.auteur_id = j.id);
    if e = 'en_cours' then
      perform killer__inserer(id) from killer_joueurs where partie_id = 'test' and statut = 'vivant' and code is not null and cible_id is null;
    end if;

  elsif p_action = 'vider_test' then
    if p_partie <> 'test' then return json_build_object('ok', false, 'err', 'Réservé à la partie test'); end if;
    delete from killer_demandes where partie_id = 'test';
    delete from killer_evenements where partie_id = 'test';
    update killer_joueurs set cible_id = null, elimine_par = null, mission_id = null where partie_id = 'test';
    update killer_parties set orga_joueur_id = null where id = 'test';
    delete from killer_missions where partie_id = 'test';
    delete from killer_joueurs where partie_id = 'test';
    update killer_parties set etat = 'inscription', lance_a = null, fini_a = null where id = 'test';

  elsif p_action = 'ouvrir' then
    update killer_parties set ouverture = now() where id = p_partie;
  elsif p_action = 'ouverture' then
    update killer_parties set ouverture = nullif(p_texte, '')::timestamptz where id = p_partie;

  elsif p_action = 'remettre' then
    -- remet en jeu un joueur sorti (renoncement, abandon, élimination par erreur). S'il est déjà en jeu : rien ne change,
    -- et la réponse est la même, pour que l'organisateur n'apprenne rien. p_texte = 'annuler' : son tueur perd le point.
    declare r killer_joueurs;
    begin
      select * into r from killer_joueurs where id = p_id and partie_id = p_partie;
      if found and r.statut in ('elimine', 'parti') then
        if p_texte = 'annuler' and r.elimine_par is not null then
          update killer_joueurs set kills = greatest(0, kills - 1) where id = r.elimine_par;
        end if;
        update killer_joueurs set statut = 'vivant', elimine_par = null, elimine_a = null, cible_id = null, mission_id = null where id = p_id;
        if e = 'en_cours' and r.code is not null then
          perform killer__inserer(p_id);
          if r.elimine_a is not null then insert into killer_evenements (partie_id, type, victime_id) values (p_partie, 'retour', p_id); end if;
        end if;
      end if;
    end;
  elsif p_action = 'rendre_echange' then
    update killer_joueurs set echanges = greatest(0, echanges - 1) where id = p_id and partie_id = p_partie;
  elsif p_action = 'rendre_accusation' then
    update killer_joueurs set a_accuse = false where id = p_id and partie_id = p_partie;
  elsif p_action = 'nouvelle_mission' then
    -- mission changée sans compter comme un échange (sans effet si le joueur n'est plus en jeu)
    update killer_joueurs j set mission_id = coalesce(killer__piocher(p_partie, j.id, j.cible_id, j.refus || coalesce(j.mission_id, 0)), j.mission_id),
      refus = j.refus || coalesce(j.mission_id, 0)
      where j.id = p_id and j.partie_id = p_partie and j.statut = 'vivant' and j.cible_id is not null;
  elsif p_action = 'debloquer' then
    -- annule les déclarations en attente qui concernent ce joueur (comme tueur ou comme victime), sans les montrer
    update killer_demandes set etat = 'annulee' where partie_id = p_partie and etat in ('attente', 'contestee') and (tueur_id = p_id or victime_id = p_id);
  elsif p_action = 'reprendre' then
    -- partie terminée trop tôt : on la relance là où elle en était
    if e <> 'finie' then return json_build_object('ok', false, 'err', 'La partie n''est pas terminée'); end if;
    update killer_parties set etat = 'en_cours', fini_a = null where id = p_partie;
    declare x int; a int;
    begin
      for x in select id from killer_joueurs where partie_id = p_partie and statut = 'vivant' and code is not null and cible_id is null order by random() loop
        if exists (select 1 from killer_joueurs where partie_id = p_partie and statut = 'vivant' and cible_id is not null) then
          perform killer__inserer(x);
        else
          select id into a from killer_joueurs where partie_id = p_partie and statut = 'vivant' and code is not null and cible_id is null and id <> x limit 1;
          if a is not null then
            update killer_joueurs set cible_id = a where id = x; update killer_joueurs set cible_id = x where id = a;
            update killer_joueurs set mission_id = killer__piocher(p_partie, x, a, refus) where id = x;
            update killer_joueurs set mission_id = killer__piocher(p_partie, a, x, refus) where id = a;
          end if;
        end if;
      end loop;
    end;
    if (select count(*) from killer_joueurs where partie_id = p_partie and statut = 'vivant' and cible_id is not null) < 2 then
      update killer_parties set etat = 'finie', fini_a = now() where id = p_partie;
      return json_build_object('ok', false, 'err', 'Il faut au moins 2 joueurs en jeu : remets d''abord quelqu''un en jeu');
    end if;
  elsif p_action = 'orga' then
    update killer_parties set orga_joueur_id = p_id where id = p_partie and exists (select 1 from killer_joueurs where id = p_id and partie_id = p_partie);
  elsif p_action = 'mission_ajouter' then
    if (select orga_joueur_id from killer_parties where id = p_partie) is null then return json_build_object('ok', false, 'err', 'Choisis d''abord sous quel nom tu joues'); end if;
    if coalesce(trim(p_texte), '') = '' then return json_build_object('ok', false, 'err', 'Mission vide'); end if;
    insert into killer_missions (texte, partie_id, auteur_id) values (left(trim(p_texte), 200), p_partie, (select orga_joueur_id from killer_parties where id = p_partie));
  elsif p_action = 'mission_modifier' then
    update killer_missions set texte = left(trim(p_texte), 200) where id = p_id and auteur_id = (select orga_joueur_id from killer_parties where id = p_partie);
  elsif p_action = 'mission_supprimer' then
    if exists (select 1 from killer_joueurs where mission_id = p_id) or exists (select 1 from killer_demandes where mission_id = p_id) then
      update killer_missions set active = false where id = p_id and auteur_id = (select orga_joueur_id from killer_parties where id = p_partie);
    else
      delete from killer_missions where id = p_id and auteur_id = (select orga_joueur_id from killer_parties where id = p_partie);
    end if;
  else
    return json_build_object('ok', false, 'err', 'Action inconnue');
  end if;
  return json_build_object('ok', true);
end $$;

-- ---------- Droits ----------
revoke all on function killer__verif(int, text), killer__admin_ok(text, text),
  killer__sortir(int, int, text, int, text), killer__valider(int), killer__bilan(text), killer__fil(text, boolean), killer__inserer(int), killer__ouvert(text), killer__piocher(text, int, int, int[]), killer__controler(int), killer__verrou(text), killer__interdite(int, int)
  from public, anon, authenticated;
drop function if exists killer__mission_libre(text);
grant execute on function killer_noms(text), killer_inscrire(text, int, text), killer_moi(int, text), killer_eliminer(int, text),
  killer_vu_refus(int, text), killer_repondre(int, text, int, boolean), killer_accuser(int, text, int), killer_abandonner(int, text), killer_proposer(int, text, int, text), killer_echanger(int, text), killer_entrer(text, text, text, boolean), killer_tele(text),
  killer_admin(text, text), killer_admin_action(text, text, text, int, text) to anon, authenticated;

-- ---------- Données de départ (une seule fois) ----------
-- vraie partie : la chasse reste fermée jusqu'au signal de l'organisateur (« Ouvrir la chasse »)
insert into killer_parties (id, ouverture) values ('vraie', '2099-01-01 00:00:00+00'), ('test', null) on conflict do nothing;
update killer_parties set ouverture = '2099-01-01 00:00:00+00' where id = 'vraie' and ouverture = '2026-12-19 18:00:00+01';

insert into killer_joueurs (partie_id, nom)
select 'vraie', n from unnest(array['Steph','Mélanie','Olivier','Marie','Matthieu','Claire','Benoît','Florence','Hervé','Céline',
  'Élise (adulte)','Sophie','Marianne','David','Paul','Anna','Élise (enfant)']) n
where not exists (select 1 from killer_joueurs where partie_id = 'vraie');

-- l'organisateur joue sous le nom « David » (modifiable dans l'admin)
update killer_parties set orga_joueur_id = (select id from killer_joueurs where partie_id = 'vraie' and nom = 'David')
  where id = 'vraie' and orga_joueur_id is null;

-- ---------- Code organisateur : remplace CHANGE_MOI (au moins 4 caractères) ----------
update killer_parties set code_admin = extensions.crypt('CHANGE_MOI', extensions.gen_salt('bf', 6)) where code_admin is null;
