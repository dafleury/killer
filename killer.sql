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
-- accusations disponibles : gagnées en réussissant des missions
alter table killer_joueurs add column if not exists accusations int not null default 0;
alter table killer_joueurs add column if not exists refus int[] not null default '{}';
alter table killer_demandes add column if not exists decide_a timestamptz;
alter table killer_parties add column if not exists orga_joueur_id int references killer_joueurs(id) on delete set null;
-- anciennes missions communes (première version) : retirées si elles ne servent pas
delete from killer_missions m where m.partie_id is null
  and not exists (select 1 from killer_joueurs j where j.mission_id = m.id)
  and not exists (select 1 from killer_demandes d where d.mission_id = m.id);

-- v2 : profils permanents, parties multiples archivées, compte organisateur par espace (vraie / test)
create table if not exists killer_espaces (
  id text primary key,                       -- 'vraie' ou 'test'
  mdp text,                                  -- mot de passe organisateur chiffré
  essais int not null default 0,
  bloque_jusqu timestamptz
);
create table if not exists killer_profils (
  id serial primary key,
  espace text not null,
  nom text not null,
  code text,                                 -- code à 4 chiffres chiffré
  essais int not null default 0,
  bloque_jusqu timestamptz,
  cree_a timestamptz not null default now()
);
alter table killer_parties add column if not exists espace text;
alter table killer_parties add column if not exists nom text;
alter table killer_parties add column if not exists archivee boolean not null default false;
alter table killer_parties add column if not exists cree_a timestamptz not null default now();
alter table killer_parties add column if not exists orga_profil_id int references killer_profils(id) on delete set null;
alter table killer_joueurs add column if not exists profil_id int references killer_profils(id);
alter table killer_missions add column if not exists auteur_profil_id int references killer_profils(id) on delete set null;
alter table killer_missions add column if not exists connue_orga boolean not null default false;
alter table killer_missions add column if not exists origine_id int;
-- thème des façons de tuer (banque de départ). À la première installation de cette version, toutes les anciennes
-- façons de tuer sont supprimées (les récits restent lisibles : chaque élimination garde le texte de sa mission).
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'killer_missions' and column_name = 'theme') then
    alter table killer_missions add column theme text;
    update killer_joueurs set mission_id = null;
    update killer_demandes set mission_id = null;
    delete from killer_missions;
  end if;
end $$;

-- journal des gages attribués à chaque joueur (pour l'export de fin de partie)
create table if not exists killer_attributions (
  id serial primary key,
  partie_id text not null,
  joueur_id int not null,
  mission_id int,
  texte text,
  cree_a timestamptz not null default now()
);
alter table killer_attributions add column if not exists cause text;
-- journal des coups de pouce de l'organisateur et autres faits utiles à l'analyse
create table if not exists killer_journal (
  id serial primary key,
  partie_id text not null,
  joueur_id int,
  type text not null,
  detail text,
  cree_a timestamptz not null default now()
);
alter table killer_journal enable row level security;
revoke all on killer_journal from anon, authenticated;
alter table killer_attributions enable row level security;
revoke all on killer_attributions from anon, authenticated;

alter table killer_espaces enable row level security;
alter table killer_profils enable row level security;
revoke all on killer_espaces, killer_profils from anon, authenticated;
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
-- p_partie = espace ('vraie' ou 'test')
declare p killer_espaces;
begin
  select * into p from killer_espaces where id = p_partie for update;
  if not found then return 'inconnu'; end if;
  if p.bloque_jusqu is not null and p.bloque_jusqu > now() then return 'bloque'; end if;
  if p.mdp is not null and crypt(coalesce(p_code, ''), p.mdp) = p.mdp then
    if p.essais > 0 then update killer_espaces set essais = 0, bloque_jusqu = null where id = p_partie; end if;
    return 'ok';
  end if;
  update killer_espaces set
    bloque_jusqu = case when essais + 1 >= 5 then now() + interval '5 minutes' end,
    essais = case when essais + 1 >= 5 then 0 else essais + 1 end
  where id = p_partie;
  return 'code';
end $$;

-- Partie active d'un espace (la plus récente non archivée), ou null
create or replace function killer__active(p_espace text) returns text
language sql security definer set search_path = public as $$
  select id from killer_parties where espace = p_espace and not archivee order by cree_a desc, id desc limit 1
$$;

-- Vérifie le code d'un profil (même blocage que pour un joueur)
create or replace function killer__verif_profil(p_id int, p_code text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare j killer_profils;
begin
  select * into j from killer_profils where id = p_id;
  if not found then return 'inconnu'; end if;
  if j.code is null then return 'pas_inscrit'; end if;
  if j.bloque_jusqu is not null and j.bloque_jusqu > now() then return 'bloque'; end if;
  if crypt(coalesce(p_code, ''), j.code) = j.code then
    if j.essais > 0 or j.bloque_jusqu is not null then update killer_profils set essais = 0, bloque_jusqu = null where id = p_id; end if;
    return 'ok';
  end if;
  update killer_profils set
    bloque_jusqu = case when essais + 1 >= 5 then now() + interval '5 minutes' end,
    essais = case when essais + 1 >= 5 then 0 else essais + 1 end
  where id = p_id;
  return 'code';
end $$;

-- Profil d'un espace retrouvé par son nom (sans tenir compte des majuscules ni des accents), créé s'il n'existe pas
create or replace function killer__profil(p_partie text, p_nom text) returns int
language plpgsql security definer set search_path = public as $$
declare esp text; n text := trim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); pid int;
begin
  select espace into esp from killer_parties where id = p_partie;
  select id into pid from killer_profils where espace = esp and killer__norm(nom) = killer__norm(n) order by (code is not null) desc, id limit 1;
  if pid is null then
    insert into killer_profils (espace, nom) values (esp, upper(left(n, 1)) || substr(n, 2)) returning id into pid;
  end if;
  return pid;
end $$;

-- Fait participer un profil à une partie (crée sa ligne de joueur, l'insère dans la boucle si la partie a commencé)
create or replace function killer__joindre(p_partie text, p_profil int) returns int
language plpgsql security definer set search_path = public as $$
declare pr killer_profils; j killer_joueurs; e text;
begin
  select * into pr from killer_profils where id = p_profil;
  select etat into e from killer_parties where id = p_partie;
  select * into j from killer_joueurs where partie_id = p_partie and profil_id = p_profil;
  if found then
    if j.statut = 'parti' and j.elimine_a is null then update killer_joueurs set statut = 'vivant' where id = j.id; end if;
    if j.code is null and pr.code is not null then update killer_joueurs set code = pr.code where id = j.id; end if;
  else
    insert into killer_joueurs (partie_id, nom, code, profil_id) values (p_partie, pr.nom, pr.code, p_profil) returning * into j;
    -- seules ses propositions écrites pour cette partie lui sont rattachées ; celles reprises de la banque par l'organisateur restent à part
    update killer_missions set auteur_id = j.id where partie_id = p_partie and auteur_profil_id = p_profil and auteur_id is null and origine_id is null;
  end if;
  select * into j from killer_joueurs where id = j.id;
  if e = 'en_cours' and j.code is not null and j.statut = 'vivant' and j.cible_id is null then perform killer__inserer(j.id); end if;
  return j.id;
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
  -- interdite contre une cible si : elle l'a écrite, ou a écrit une mission au même texte,
  -- ou la cible est le profil de l'organisateur et il connaît cette mission
  select exists (select 1 from killer_missions m join killer_joueurs c on c.id = p_cible join killer_parties pa on pa.id = m.partie_id
    where m.id = p_mission and (
      m.auteur_id = p_cible
      or (c.profil_id is not null and m.auteur_profil_id = c.profil_id)
      or (m.connue_orga and pa.orga_profil_id is not null and pa.orga_profil_id = c.profil_id)
      or exists (select 1 from killer_missions x where x.partie_id = m.partie_id and (x.auteur_id = p_cible or (c.profil_id is not null and x.auteur_profil_id = c.profil_id))
                 and killer__norm(x.texte) = killer__norm(m.texte))))
$$;

-- Résultats de chaque mission (regroupées par texte) sur toutes les parties d'un espace : distribuée, échangée, réussie
create or replace function killer__stats(p_espace text) returns table (cle text, distribuee int, echangee int, reussie int, minutes numeric)
language sql stable security definer set search_path = public as $$
  with parts as (select id from killer_parties where espace = p_espace and id not like '%-idees'),
  dist as (select killer__norm(a.texte) cle, count(*)::int n from killer_attributions a where a.partie_id in (select id from parts) and a.texte is not null group by 1),
  ech as (select killer__norm(m.texte) cle, count(*)::int n from killer_joueurs j cross join lateral unnest(j.refus) r(mid) join killer_missions m on m.id = r.mid
          where j.partie_id in (select id from parts) group by 1),
  reu as (select killer__norm(e.mission) cle, count(*)::int n,
            avg(extract(epoch from e.cree_a - (select max(a.cree_a) from killer_attributions a where a.joueur_id = e.tueur_id and killer__norm(a.texte) = killer__norm(e.mission) and a.cree_a <= e.cree_a)) / 60) mn
          from killer_evenements e where e.type = 'elimination' and e.mission is not null and e.partie_id in (select id from parts) group by 1),
  cles as (select cle from dist union select cle from ech union select cle from reu)
  select c.cle, greatest(coalesce(d.n, 0), coalesce(x.n, 0) + coalesce(r.n, 0)), coalesce(x.n, 0), coalesce(r.n, 0), round(r.mn, 1)
  from cles c left join dist d on d.cle = c.cle left join ech x on x.cle = c.cle left join reu r on r.cle = c.cle
$$;

-- Pioche une mission pour p_tueur contre p_cible : jamais écrite par la cible, ni déjà refusée,
-- de préférence une que personne d'autre n'a en main et que le tueur n'a pas écrite lui-même
create or replace function killer__piocher(p_partie text, p_tueur int, p_cible int, p_exclure int[]) returns int
language plpgsql security definer set search_path = public as $$
declare r int; esp text;
begin
  -- 1. une mission de la partie : d'abord celles que personne n'a en main, puis jamais distribuées ce soir, puis jamais échangées,
  --    puis les moins échangées ; à égalité, celles qui réussissent le mieux d'une soirée à l'autre (avec une part de hasard)
  select espace into esp from killer_parties where id = p_partie;
  with st as (select * from killer__stats(esp))
  select m.id into r from killer_missions m left join st on st.cle = killer__norm(m.texte)
  where m.partie_id = p_partie and m.active and not killer__interdite(m.id, p_cible) and not (m.id = any(coalesce(p_exclure, '{}')))
  order by (exists (select 1 from killer_joueurs j where j.partie_id = p_partie and j.statut = 'vivant' and j.mission_id = m.id and j.id <> p_tueur)),
    (exists (select 1 from killer_attributions a where a.partie_id = p_partie and a.mission_id = m.id)),
    (select count(*) from killer_joueurs j where j.partie_id = p_partie and m.id = any(j.refus)),
    (m.auteur_id is not distinct from p_tueur),
    coalesce((st.reussie + 1.0) / (st.distribuee + 2) - st.echangee::numeric / (st.distribuee + 2), 0.5) + random() * 0.3 desc
  limit 1;
  if r is not null then return r; end if;
  -- 2. filet de sécurité : une mission déjà utilisée dans la partie
  select m.id into r from killer_missions m
  where m.partie_id = p_partie and not m.active and not killer__interdite(m.id, p_cible) and not (m.id = any(coalesce(p_exclure, '{}')))
  order by random() limit 1;
  if r is not null then return r; end if;
  -- 3. dernier recours : une mission de la banque, copiée dans la partie (l'organisateur la connaît)
  insert into killer_missions (texte, partie_id, connue_orga, theme, ordre, origine_id)
    select b.texte, p_partie, true, b.theme, b.ordre, b.id from killer_missions b
    where b.partie_id = esp || '-idees'
      and not exists (select 1 from killer_missions x where x.partie_id = p_partie and killer__norm(x.texte) = killer__norm(b.texte))
      and not exists (select 1 from killer_missions x join killer_joueurs c on c.id = p_cible
        where x.partie_id = p_partie and killer__norm(x.texte) = killer__norm(b.texte) and x.auteur_id = p_cible)
      and not exists (select 1 from killer_joueurs c join killer_parties pa on pa.id = c.partie_id where c.id = p_cible and pa.orga_profil_id = c.profil_id)
    order by random() limit 1
    returning id into r;
  return r;
end $$;

-- Vérifie qu'un joueur n'a pas en main une mission écrite par sa cible ; sinon, échange gratuit
create or replace function killer__controler(p_joueur int) returns void
language plpgsql security definer set search_path = public as $$
declare j killer_joueurs; nv int;
begin
  select * into j from killer_joueurs where id = p_joueur;
  if j.cible_id is null then return; end if;
  if j.mission_id is null or killer__interdite(j.mission_id, j.cible_id) then
    nv := killer__piocher(j.partie_id, j.id, j.cible_id, j.refus || coalesce(j.mission_id, 0));
    perform set_config('killer.cause', 'controle', true);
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
    perform set_config('killer.cause', 'heritage', true);
    -- nouvelle cible : 3 échanges de nouveau
    update killer_joueurs set cible_id = v.cible_id, mission_id = v.mission_id, echanges = 0 where id = pred;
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
  update killer_joueurs set accusations = accusations + 1 where id = d.tueur_id;   -- une mission réussie = une accusation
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
      else json_build_object('type', e.type, 'a', e.cree_a, 'mission', case when e.type = 'elimination' then e.mission end) end x   -- pendant la partie : pas de nom, seulement le gage d'une mort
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
  perform set_config('killer.cause', 'arrivee', true);
  update killer_joueurs set cible_id = c, statut = 'vivant', mission_id = killer__piocher(j.partie_id, p_id, c, j.refus) where id = p_id;
  update killer_joueurs set cible_id = p_id, echanges = 0 where id = p;
  perform killer__controler(p);
end $$;

-- ---------- Fonctions publiques : joueurs ----------

create or replace function killer__noms(p_partie text) returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'etat', (select etat from killer_parties where id = p_partie),
    'joueurs', coalesce((select json_agg(json_build_object('id', id, 'nom', nom, 'inscrit', code is not null) order by nom)
      from killer_joueurs where partie_id = p_partie and statut <> 'parti'), '[]'))
$$;

drop function if exists killer_inscrire(text, int, text);

create or replace function killer__ouvert(p_partie text) returns boolean
language sql security definer set search_path = public as $$
  select coalesce((select ouverture is null or ouverture <= now() from killer_parties where id = p_partie), true)
$$;

-- Accusations fermées quand il reste 4 joueurs ou moins
create or replace function killer__accus_closes(p_partie text) returns boolean
language sql security definer set search_path = public as $$
  select (select count(*) from killer_joueurs where partie_id = p_partie and statut = 'vivant' and code is not null) <= 4
$$;

-- Entrée par prénom tapé + code : inscription la première fois, reconnexion ensuite
create or replace function killer_entrer(p_partie text, p_nom text, p_code text, p_creer boolean) returns json
language plpgsql security definer set search_path = public, extensions as $$
-- p_partie = espace. Renvoie le profil (permanent d'une partie à l'autre).
declare n text := trim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); pr killer_profils; v text;
begin
  if length(n) < 2 or length(n) > 30 then return json_build_object('ok', false, 'err', 'Tape ton prénom (2 à 30 caractères)'); end if;
  if p_code !~ '^[0-9]{4}$' then return json_build_object('ok', false, 'err', 'Le code doit faire 4 chiffres'); end if;
  if not exists (select 1 from killer_espaces where id = p_partie) then return json_build_object('ok', false, 'err', 'Espace inconnu'); end if;
  perform killer__verrou(p_partie);
  select * into pr from killer_profils where espace = p_partie and killer__norm(nom) = killer__norm(n) order by (code is not null) desc, id limit 1;
  if found and pr.code is not null then
    v := killer__verif_profil(pr.id, p_code);
    if v = 'ok' then return json_build_object('ok', true, 'profil', pr.id, 'nom', pr.nom); end if;
    if v = 'bloque' then return json_build_object('ok', false, 'err', 'Trop d''essais : réessaie dans 5 minutes'); end if;
    return json_build_object('ok', false, 'err', 'pris', 'nom', pr.nom);
  end if;
  if not coalesce(p_creer, false) then return json_build_object('ok', false, 'err', 'nouveau', 'nom', coalesce(pr.nom, upper(left(n, 1)) || substr(n, 2))); end if;
  if pr.id is null then
    insert into killer_profils (espace, nom) values (p_partie, upper(left(n, 1)) || substr(n, 2)) returning * into pr;
  end if;
  update killer_profils set code = crypt(p_code, gen_salt('bf', 6)), essais = 0, bloque_jusqu = null where id = pr.id;
  -- lignes de joueur créées par l'organisateur avant l'inscription : elles prennent le code
  update killer_joueurs set code = (select code from killer_profils where id = pr.id) where profil_id = pr.id and code is null;
  -- s'il avait été ajouté à une partie déjà commencée, il entre dans la boucle maintenant
  perform killer__inserer(j.id) from killer_joueurs j join killer_parties pa on pa.id = j.partie_id
    where j.profil_id = pr.id and pa.etat = 'en_cours' and not pa.archivee and j.statut = 'vivant' and j.cible_id is null;
  return json_build_object('ok', true, 'profil', pr.id, 'nom', pr.nom, 'nouveau', true);
end $$;

-- Accueil d'un profil : partie en cours, et sa fiche s'il y participe
create or replace function killer_accueil(p_partie text, p_profil int, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; g text; pa killer_parties; j killer_joueurs; pr killer_profils;
begin
  select * into pr from killer_profils where id = p_profil and espace = p_partie;
  if not found then return json_build_object('ok', false, 'err', 'inconnu'); end if;
  v := killer__verif_profil(p_profil, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  g := killer__active(p_partie);
  if g is null then return json_build_object('ok', true, 'nom', pr.nom, 'partie', null); end if;
  select * into pa from killer_parties where id = g;
  select * into j from killer_joueurs where partie_id = g and profil_id = p_profil;
  return json_build_object('ok', true, 'nom', pr.nom,
    'partie', json_build_object('nom', pa.nom, 'etat', pa.etat),
    'joueur', j.id, 'renonce', j.statut = 'parti' and j.elimine_a is null,
    'moi', case when j.id is not null and j.code is not null and not (j.statut = 'parti' and j.elimine_a is null) then killer_moi(j.id, p_code) end);
end $$;

-- « Je participe » / « Rejoindre la partie en cours »
create or replace function killer_participer(p_partie text, p_profil int, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; g text; e text; jid int;
begin
  if not exists (select 1 from killer_profils where id = p_profil and espace = p_partie) then return json_build_object('ok', false, 'err', 'inconnu'); end if;
  v := killer__verif_profil(p_profil, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  g := killer__active(p_partie);
  if g is null then return json_build_object('ok', false, 'err', 'Pas de partie en ce moment'); end if;
  perform killer__verrou(g);
  select etat into e from killer_parties where id = g;
  if e = 'finie' then return json_build_object('ok', false, 'err', 'La partie est terminée'); end if;
  jid := killer__joindre(g, p_profil);
  return json_build_object('ok', true, 'joueur', jid);
end $$;

-- Public : noms (mode test) et écran télé de la partie active d'un espace
create or replace function killer_noms(p_partie text) returns json
language sql security definer set search_path = public as $$
  select coalesce(killer__noms(killer__active(p_partie)), json_build_object('etat', null, 'joueurs', '[]'::json))
$$;
create or replace function killer_tele(p_partie text) returns json
language plpgsql security definer set search_path = public as $$
declare g text := killer__active(p_partie);
begin
  if g is null then return json_build_object('etat', 'aucune', 'fil', '[]'::json); end if;
  return killer__tele(g);
end $$;

-- ---------- Organisateur : espace, parties, archives, profils ----------
create or replace function killer_admin(p_partie text, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v text; g text;
begin
  v := killer__admin_ok(p_partie, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  g := killer__active(p_partie);
  return json_build_object('ok', true, 'espace', p_partie,
    'partie', (select json_build_object('id', id, 'nom', nom, 'etat', etat, 'cree_a', cree_a) from killer_parties where id = g),
    'vue', case when g is not null then killer__admin_vue(g) end,
    'profils', coalesce((select json_agg(json_build_object('id', p.id, 'nom', p.nom, 'inscrit', p.code is not null) order by p.nom) from killer_profils p where p.espace = p_partie), '[]'),
    'nb_archives', (select count(*) from killer_parties where espace = p_partie and archivee));
end $$;

create or replace function killer_admin_action(p_partie text, p_code text, p_action text, p_id int default null, p_texte text default null) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v text; g text; e text; nid text;
begin
  perform killer__verrou(p_partie);
  v := killer__admin_ok(p_partie, p_code);
  if v <> 'ok' then return json_build_object('ok', false, 'err', v); end if;
  g := killer__active(p_partie);
  select etat into e from killer_parties where id = g;

  if p_action = 'creer_partie' then
    if g is not null and e <> 'finie' then return json_build_object('ok', false, 'err', 'Une partie est déjà en cours : termine-la d''abord'); end if;
    if coalesce(trim(p_texte), '') = '' then return json_build_object('ok', false, 'err', 'Donne un nom à la partie'); end if;
    update killer_parties set archivee = true where id = g;   -- la partie terminée part aux archives
    nid := p_partie || '-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS');
    insert into killer_parties (id, espace, nom, etat, ouverture, orga_profil_id)
      values (nid, p_partie, left(trim(p_texte), 80), 'inscription', case when p_partie = 'vraie' then '2099-01-01 00:00:00+00'::timestamptz end, p_id);
    return json_build_object('ok', true, 'partie', nid);
  elsif p_action = 'archiver' then
    if g is null or e <> 'finie' then return json_build_object('ok', false, 'err', 'Seule une partie terminée peut être archivée'); end if;
    update killer_parties set archivee = true where id = g;
    return json_build_object('ok', true);
  elsif p_action = 'mdp' then
    if length(coalesce(p_texte, '')) < 4 then return json_build_object('ok', false, 'err', 'Au moins 4 caractères'); end if;
    update killer_espaces set mdp = crypt(p_texte, gen_salt('bf', 6)) where id = p_partie;
    return json_build_object('ok', true);
  elsif p_action = 'orga_nom' then
    -- « je joue sous le nom … » : retrouve ou crée le profil
    if g is null then return json_build_object('ok', false, 'err', 'Aucune partie'); end if;
    perform killer__verrou(g);
    return killer__action(g, 'orga', killer__profil(g, p_texte), null);
  elsif p_action = 'partie_supprimer' then
    -- une partie archivée, avec tout ce qu'elle contient (participations, façons de tuer, meurtres, récit)
    if not exists (select 1 from killer_parties where id = p_texte and espace = p_partie and archivee and id not like '%-idees') then
      return json_build_object('ok', false, 'err', 'Seule une partie archivée peut être supprimée'); end if;
    delete from killer_demandes where partie_id = p_texte;
    delete from killer_evenements where partie_id = p_texte;
    delete from killer_attributions where partie_id = p_texte;
    delete from killer_journal where partie_id = p_texte;
    update killer_joueurs set mission_id = null, cible_id = null, elimine_par = null where partie_id = p_texte;
    update killer_parties set orga_joueur_id = null where id = p_texte;
    delete from killer_missions where partie_id = p_texte;
    delete from killer_joueurs where partie_id = p_texte;
    delete from killer_parties where id = p_texte;
    return json_build_object('ok', true);
  elsif p_action = 'profil_supprimer' then
    -- le profil disparaît ; son prénom reste dans le récit des parties gardées
    if not exists (select 1 from killer_profils where id = p_id and espace = p_partie) then
      return json_build_object('ok', false, 'err', 'Profil introuvable'); end if;
    if exists (select 1 from killer_joueurs j join killer_parties pa on pa.id = j.partie_id
               where j.profil_id = p_id and not pa.archivee and pa.etat <> 'finie') then
      return json_build_object('ok', false, 'err', 'Il est dans la partie en cours : retire-le d''abord de la partie'); end if;
    update killer_joueurs set profil_id = null where profil_id = p_id;
    delete from killer_profils where id = p_id;
    return json_build_object('ok', true);
  elsif p_action in ('idee_ajouter', 'idee_modifier', 'idee_supprimer', 'idees_importer') then
    declare bq text := p_partie || '-idees'; x json; n int := 0; d int := 0; o int; t text; th text;
    begin
      if p_action = 'idee_supprimer' then
        delete from killer_missions where id = p_id and partie_id = bq;
        return json_build_object('ok', true);
      end if;
      x := p_texte::json;
      if p_action = 'idee_modifier' then
        t := left(trim(x->>'texte'), 200); th := nullif(left(trim(coalesce(x->>'theme', '')), 60), '');
        if coalesce(t, '') = '' then return json_build_object('ok', false, 'err', 'Texte vide'); end if;
        update killer_missions set texte = t, theme = th where id = p_id and partie_id = bq;
        return json_build_object('ok', true);
      end if;
      if p_action = 'idee_ajouter' then x := json_build_object('lignes', json_build_array(x)); end if;
      if (x->>'remplacer')::boolean then delete from killer_missions where partie_id = bq; end if;
      select coalesce(max(ordre), 0) into o from killer_missions where partie_id = bq;
      for x in select * from json_array_elements(x->'lignes') loop
        t := left(trim(x->>'texte'), 200); th := nullif(left(trim(coalesce(x->>'theme', '')), 60), '');
        if coalesce(t, '') = '' then continue; end if;
        if exists (select 1 from killer_missions where partie_id = bq and killer__norm(texte) = killer__norm(t)) then d := d + 1; continue; end if;
        o := o + 1; n := n + 1;
        insert into killer_missions (texte, theme, ordre, partie_id) values (t, th, o, bq);
      end loop;
      return json_build_object('ok', true, 'ajoutees', n, 'doublons', d);
    end;
  elsif p_action = 'vider_test' then
    if p_partie <> 'test' then return json_build_object('ok', false, 'err', 'Réservé à l''espace test'); end if;
    update killer_parties set orga_profil_id = null where espace = 'test' and id <> 'test-idees';
    delete from killer_demandes where partie_id in (select id from killer_parties where espace = 'test' and id <> 'test-idees');
    delete from killer_evenements where partie_id in (select id from killer_parties where espace = 'test' and id <> 'test-idees');
    delete from killer_attributions where partie_id in (select id from killer_parties where espace = 'test' and id <> 'test-idees');
    delete from killer_journal where partie_id in (select id from killer_parties where espace = 'test' and id <> 'test-idees');
    update killer_joueurs set cible_id = null, elimine_par = null, mission_id = null where partie_id in (select id from killer_parties where espace = 'test' and id <> 'test-idees');
    delete from killer_missions where partie_id in (select id from killer_parties where espace = 'test' and id <> 'test-idees');
    delete from killer_joueurs where partie_id in (select id from killer_parties where espace = 'test' and id <> 'test-idees');
    delete from killer_parties where espace = 'test' and id <> 'test-idees';
    delete from killer_profils where espace = 'test';
    insert into killer_parties (id, espace, nom, etat) values ('test-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS'), 'test', 'Partie test', 'inscription');
    return json_build_object('ok', true);
  end if;

  if g is null then return json_build_object('ok', false, 'err', 'Aucune partie en cours : crée-en une'); end if;
  perform killer__verrou(g);
  return killer__action(g, p_action, p_id, p_texte);
end $$;

-- Liste des parties de l'espace (en cours et archivées)
create or replace function killer_admin_archives(p_partie text, p_code text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if killer__admin_ok(p_partie, p_code) <> 'ok' then return json_build_object('ok', false, 'err', 'code'); end if;
  return json_build_object('ok', true, 'parties', coalesce((select json_agg(json_build_object('id', pa.id, 'nom', pa.nom, 'cree_a', pa.cree_a, 'etat', pa.etat,
      'archivee', pa.archivee, 'nb', (select count(*) from killer_joueurs j where j.partie_id = pa.id and j.code is not null),
      'vainqueurs', case when pa.etat = 'finie' then killer__bilan(pa.id) -> 'vainqueurs' end) order by pa.cree_a desc)
    from killer_parties pa where pa.espace = p_partie and pa.id not in ('vraie-idees', 'test-idees')), '[]'));
end $$;

-- Récit complet d'une partie terminée (ou de n'importe quelle partie si l'organisateur n'y joue pas)
create or replace function killer_admin_partie(p_partie text, p_code text, p_id text) returns json
language plpgsql security definer set search_path = public as $$
declare pa killer_parties;
begin
  if killer__admin_ok(p_partie, p_code) <> 'ok' then return json_build_object('ok', false, 'err', 'code'); end if;
  select * into pa from killer_parties where id = p_id and espace = p_partie;
  if not found then return json_build_object('ok', false, 'err', 'Partie introuvable'); end if;
  if pa.etat <> 'finie' and not pa.archivee and pa.orga_profil_id is not null then
    return json_build_object('ok', false, 'err', 'Tu joues dans cette partie : son récit sera visible une fois terminée'); end if;
  return json_build_object('ok', true, 'nom', pa.nom, 'cree_a', pa.cree_a, 'etat', pa.etat, 'archivee', pa.archivee,
    'bilan', killer__bilan(pa.id), 'fil', killer__fil(pa.id, true),
    'joueurs', coalesce((select json_agg(json_build_object('nom', j.nom, 'statut', j.statut, 'kills', j.kills,
        'tue_par', (select nom from killer_joueurs where id = j.elimine_par),
        'victimes', coalesce((select json_agg(v.nom order by v.elimine_a) from killer_joueurs v where v.elimine_par = j.id and v.statut = 'elimine'), '[]'),
        'missions', coalesce((select json_agg(m.texte order by m.id) from killer_missions m where m.auteur_id = j.id), '[]')) order by j.kills desc, j.nom)
      from killer_joueurs j where j.partie_id = pa.id and j.code is not null), '[]'));
end $$;

-- Historique par profil (parties terminées seulement, pour ne rien révéler d'une partie en cours)
create or replace function killer_admin_profils(p_partie text, p_code text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if killer__admin_ok(p_partie, p_code) <> 'ok' then return json_build_object('ok', false, 'err', 'code'); end if;
  return json_build_object('ok', true, 'profils', coalesce((select json_agg(x order by x->>'nom') from (
    select json_build_object('id', p.id, 'nom', p.nom,
      'parties', (select count(*) from killer_joueurs j join killer_parties pa on pa.id = j.partie_id where j.profil_id = p.id and pa.etat = 'finie' and j.code is not null),
      'kills', (select coalesce(sum(j.kills), 0) from killer_joueurs j join killer_parties pa on pa.id = j.partie_id where j.profil_id = p.id and pa.etat = 'finie'),
      'victoires', (select count(*) from killer_joueurs j join killer_parties pa on pa.id = j.partie_id where j.profil_id = p.id and pa.etat = 'finie'
          and (killer__bilan(pa.id) -> 'vainqueurs')::jsonb ? j.nom),
      'detail', coalesce((select json_agg(json_build_object('partie', pa.nom, 'date', pa.cree_a, 'kills', j.kills, 'statut', j.statut,
          'tue_par', (select nom from killer_joueurs where id = j.elimine_par),
          'victimes', coalesce((select json_agg(v.nom) from killer_joueurs v where v.elimine_par = j.id and v.statut = 'elimine'), '[]')) order by pa.cree_a desc)
        from killer_joueurs j join killer_parties pa on pa.id = j.partie_id where j.profil_id = p.id and pa.etat = 'finie' and j.code is not null), '[]')) x
    from killer_profils p where p.espace = p_partie) s), '[]'));
end $$;

-- Banque : toutes les missions des parties passées de l'espace (sans doublons de texte), pour en reprendre
create or replace function killer_admin_idees(p_partie text, p_code text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if killer__admin_ok(p_partie, p_code) <> 'ok' then return json_build_object('ok', false, 'err', 'code'); end if;
  return json_build_object('ok', true, 'idees', coalesce((select json_agg(json_build_object('id', m.id, 'texte', m.texte, 'theme', m.theme,
        'distribuee', st.distribuee, 'echangee', st.echangee, 'reussie', st.reussie, 'minutes', st.minutes)
      order by (select min(x.ordre) from killer_missions x where x.partie_id = m.partie_id and x.theme is not distinct from m.theme), m.ordre, m.id)
    from killer_missions m left join killer__stats(p_partie) st on st.cle = killer__norm(m.texte) where m.partie_id = p_partie || '-idees'), '[]'));
end $$;

create or replace function killer_admin_banque(p_partie text, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare g text;
begin
  if killer__admin_ok(p_partie, p_code) <> 'ok' then return json_build_object('ok', false, 'err', 'code'); end if;
  g := killer__active(p_partie);
  return json_build_object('ok', true, 'missions', coalesce((select json_agg(json_build_object('id', id, 'texte', texte, 'auteur', auteur, 'partie', partie, 'theme', theme)
      order by (theme is null), ordre, partie_date desc, id) from (
    select distinct on (killer__norm(m.texte)) m.id, m.texte, pr.nom auteur, pa.nom partie, pa.cree_a partie_date, m.theme, m.ordre
    from killer_missions m join killer_parties pa on pa.id = m.partie_id left join killer_profils pr on pr.id = m.auteur_profil_id
    where pa.espace = p_partie and pa.id is distinct from g
      and not exists (select 1 from killer_missions x where x.partie_id = g and killer__norm(x.texte) = killer__norm(m.texte))
    order by killer__norm(m.texte), pa.cree_a desc) b), '[]'));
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
  r := json_build_object('ok', true, 'etat', e, 'nom', j.nom, 'statut', j.statut, 'kills', j.kills, 'a_accuse', j.a_accuse, 'accusations', j.accusations, 'accus_closes', killer__accus_closes(j.partie_id),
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
    -- historique pour le joueur : qui il a tué, et comment
    'victimes_det', coalesce((select json_agg(json_build_object('nom', v.nom, 'type', ev.type, 'mission', ev.mission) order by v.elimine_a)
      from killer_joueurs v left join lateral (select e2.type, e2.mission from killer_evenements e2 where e2.victime_id = v.id
        and e2.type in ('elimination', 'accusation_juste', 'accusation_fausse') order by e2.id desc limit 1) ev on true
      where v.elimine_par = p_id and v.statut = 'elimine'), '[]'),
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
  if j.accusations < 1 then return json_build_object('ok', false, 'err', 'Réussis une mission pour gagner une accusation'); end if;
  if killer__accus_closes(j.partie_id) then return json_build_object('ok', false, 'err', 'Il n''en reste que 4 : plus d''accusations, place aux missions'); end if;
  if exists (select 1 from killer_demandes where victime_id = p_id and etat in ('attente', 'contestee')) then
    return json_build_object('ok', false, 'err', 'Quelqu''un dit t''avoir éliminé·e : réponds d''abord'); end if;
  select * into s from killer_joueurs where id = p_suspect and partie_id = j.partie_id and code is not null;
  if not found or s.id = p_id then return json_build_object('ok', false, 'err', 'Joueur introuvable'); end if;
  update killer_joueurs set a_accuse = true, accusations = accusations - 1 where id = p_id;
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
    insert into killer_missions (texte, partie_id, auteur_id, auteur_profil_id) values (left(t, 200), j.partie_id, p_id, j.profil_id);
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
  perform set_config('killer.cause', 'echange', true);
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

create or replace function killer__tele(p_partie text) returns json
language plpgsql security definer set search_path = public as $$
declare e text;
begin
  select etat into e from killer_parties where id = p_partie;
  return json_build_object('etat', e, 'nom', (select nom from killer_parties where id = p_partie),
    'ouverture', (select ouverture from killer_parties where id = p_partie), 'ouvert', killer__ouvert(p_partie),
    'total', (select count(*) from killer_joueurs where partie_id = p_partie and code is not null and (statut <> 'parti' or elimine_a is not null)),
    'nb_survivants', (select count(*) from killer_joueurs where partie_id = p_partie and code is not null and statut = 'vivant'),
    -- les noms ne sont montrés qu'avant le lancement (liste des inscrits) et à la fin
    'inscrits', case when e <> 'en_cours' then coalesce((select json_agg(nom order by nom) from killer_joueurs where partie_id = p_partie and code is not null and statut <> 'parti'), '[]') end,
    'nb_missions', (select count(*) from killer_missions where partie_id = p_partie and active),
    -- une victime doit confirmer depuis… (sans dire qui)
    'attente_depuis', (select min(cree_a) from killer_demandes where partie_id = p_partie and etat = 'attente'),
    'fil', killer__fil(p_partie, e = 'finie'),
    'bilan', case when e = 'finie' then killer__bilan(p_partie) end);
end $$;

-- ---------- Fonctions publiques : organisateur (jamais de cible renvoyée) ----------

create or replace function killer__admin_vue(p_partie text) returns json
language plpgsql security definer set search_path = public as $$
declare e text; orga int;
begin
  select orga_profil_id into orga from killer_parties where id = p_partie;
  select etat into e from killer_parties where id = p_partie;
  return json_build_object('ok', true, 'etat', e,
    'ouverture', (select ouverture from killer_parties where id = p_partie), 'ouvert', killer__ouvert(p_partie),
    -- pendant la partie, l'organisateur (qui joue aussi) ne voit pas qui est éliminé
    'joueurs', coalesce((select json_agg(json_build_object('id', j.id, 'nom', j.nom, 'inscrit', j.code is not null, 'statut', case when e = 'en_cours' then null else j.statut end,
        'renonce', j.statut = 'parti' and j.elimine_a is null,
        'kills', case when e = 'finie' then j.kills end, 'profil', j.profil_id, 'nb_missions', (select count(*) from killer_missions m where m.auteur_id = j.id)) order by j.nom)
      from killer_joueurs j where j.partie_id = p_partie), '[]'),
    'nb_survivants', (select count(*) from killer_joueurs where partie_id = p_partie and code is not null and statut = 'vivant'),
    'orga', (select json_build_object('id', id, 'nom', nom) from killer_profils where id = orga),
    'nb_missions', (select count(*) from killer_missions where partie_id = p_partie and active),
    'demandes', coalesce((select json_agg(json_build_object('id', d.id, 'tueur', t.nom, 'victime', vi.nom, 'mission', m.texte,
        'etat', d.etat, 'minutes', floor(extract(epoch from now() - d.cree_a) / 60)) order by d.id)
      from killer_demandes d join killer_joueurs t on t.id = d.tueur_id join killer_joueurs vi on vi.id = d.victime_id
      left join killer_missions m on m.id = d.mission_id
      where d.partie_id = p_partie and d.etat in ('attente', 'contestee')), '[]'),   -- visibles tout de suite par l'organisateur
    -- s'il joue, l'organisateur ne voit que les missions qu'il connaît déjà (choisies dans la banque ou écrites par lui) ;
    -- les nouvelles propositions des joueurs restent secrètes. S'il ne joue pas, il voit tout.
    'missions', coalesce((select json_agg(json_build_object('id', m.id, 'texte', m.texte, 'auteur', pr.nom, 'active', m.active) order by m.id)
      from killer_missions m left join killer_profils pr on pr.id = m.auteur_profil_id
      where m.partie_id = p_partie and (orga is null or m.connue_orga)), '[]'),
    'nb_secretes', (select count(*) from killer_missions where partie_id = p_partie and active and orga is not null and not connue_orga),
    'bilan', case when e = 'finie' then killer__bilan(p_partie) end);
end $$;

create or replace function killer__action(p_partie text, p_action text, p_id int, p_texte text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare e text; ids int[]; ms int[]; n int; i int;
begin
  select etat into e from killer_parties where id = p_partie;

  if p_action = 'ajouter' then
    if coalesce(trim(p_texte), '') = '' then return json_build_object('ok', false, 'err', 'Nom vide'); end if;
    if exists (select 1 from killer_joueurs where partie_id = p_partie and killer__norm(nom) = killer__norm(p_texte)) then
      return json_build_object('ok', false, 'err', 'Ce nom est déjà dans la partie'); end if;
    perform killer__joindre(p_partie, killer__profil(p_partie, trim(p_texte)));
  elsif p_action = 'renommer' then
    update killer_profils set nom = trim(p_texte) where id = (select profil_id from killer_joueurs where id = p_id and partie_id = p_partie);
    update killer_joueurs set nom = trim(p_texte) where profil_id = (select profil_id from killer_joueurs where id = p_id and partie_id = p_partie);

  elsif p_action = 'supprimer' then
    if e <> 'inscription' then return json_build_object('ok', false, 'err', 'Partie lancée : utilise « Retirer »'); end if;
    delete from killer_joueurs where id = p_id and partie_id = p_partie;

  elsif p_action = 'reset_code' then
    -- le joueur garde sa place (et sa cible) : il recrée simplement un code
    update killer_profils set code = null, essais = 0, bloque_jusqu = null where id = (select profil_id from killer_joueurs where id = p_id and partie_id = p_partie);
    update killer_joueurs set code = null, essais = 0, bloque_jusqu = null where profil_id = (select profil_id from killer_joueurs where id = p_id and partie_id = p_partie);

  elsif p_action = 'lancer' then
    if e <> 'inscription' then return json_build_object('ok', false, 'err', 'Partie déjà lancée'); end if;
    select array_agg(id order by random()) into ids from killer_joueurs where partie_id = p_partie and code is not null and statut = 'vivant';
    n := coalesce(array_length(ids, 1), 0);
    if n < 3 then return json_build_object('ok', false, 'err', 'Il faut au moins 3 joueurs inscrits'); end if;
    if (select count(*) from killer_missions where partie_id = p_partie and active) < 2 then
      return json_build_object('ok', false, 'err', 'Pas assez de missions dans la boîte'); end if;
    for i in 1..n loop
      update killer_joueurs set cible_id = ids[(i % n) + 1], mission_id = null, echanges = 0, refus = '{}', accusations = 0,
        kills = 0, a_accuse = false, dernier_kill = null, elimine_par = null, elimine_a = null where id = ids[i];
    end loop;
    perform set_config('killer.cause', 'lancement', true);
    for i in 1..n loop
      update killer_joueurs set mission_id = killer__piocher(p_partie, ids[i], ids[(i % n) + 1], '{}') where id = ids[i];
    end loop;
    if exists (select 1 from killer_joueurs j join killer_parties pa on pa.id = j.partie_id where j.id = any(ids) and j.mission_id is null and j.profil_id = pa.orga_profil_id) then
      raise exception 'Aucune façon de tuer ne peut servir contre toi : tu les connais toutes. Il faut que des joueurs en proposent de nouvelles (que tu ne verras pas)';
    end if;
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
    update killer_joueurs set cible_id = null, mission_id = null, kills = 0, a_accuse = false, echanges = 0, refus = '{}', accusations = 0,
      dernier_kill = null, elimine_par = null, elimine_a = null where partie_id = p_partie;
    delete from killer_demandes where partie_id = p_partie;
    delete from killer_evenements where partie_id = p_partie;
    delete from killer_attributions where partie_id = p_partie;
    delete from killer_journal where partie_id = p_partie;
    update killer_missions set active = true where partie_id = p_partie;   -- la boîte est remise à neuf
    update killer_parties set etat = 'inscription', lance_a = null, fini_a = null where id = p_partie;

  elsif p_action = 'faux_joueurs' then
    if (select espace from killer_parties where id = p_partie) <> 'test' then return json_build_object('ok', false, 'err', 'Réservé à l''espace test'); end if;
    declare nb int := coalesce(nullif(p_id, 0), 15); i int; nm text; pr int; jj int;
    begin
      for i in 1..nb loop
        nm := (array['Alix','Basile','Camille','Dina','Elio','Fanny','Gaspard','Hugo','Inès','Jules','Kenza','Léon','Maya','Noé','Olga','Pablo','Rose','Sacha','Tom','Zoé'])[1 + (i - 1) % 20]
          || case when i > 20 then ' ' || i else '' end;
        if exists (select 1 from killer_joueurs where partie_id = p_partie and nom = nm) then continue; end if;
        pr := killer__profil(p_partie, nm);
        update killer_profils set code = crypt('0000', gen_salt('bf', 4)) where id = pr and code is null;
        jj := killer__joindre(p_partie, pr);
        insert into killer_missions (texte, partie_id, auteur_id, auteur_profil_id)
          select 'Mission test ' || nm || ' n°' || k, p_partie, jj, pr from generate_series(1, 2) k;
      end loop;
    end;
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
    insert into killer_journal (partie_id, joueur_id, type) values (p_partie, p_id, 'echange_rendu');
  elsif p_action = 'rendre_accusation' then
    update killer_joueurs set accusations = accusations + 1 where id = p_id and partie_id = p_partie;
    insert into killer_journal (partie_id, joueur_id, type) values (p_partie, p_id, 'accusation_rendue');
  elsif p_action = 'nouvelle_mission' then
    -- mission changée sans compter comme un échange (sans effet si le joueur n'est plus en jeu)
    perform set_config('killer.cause', 'admin', true);
    insert into killer_journal (partie_id, joueur_id, type, detail) select p_partie, p_id, 'nouvelle_mission', (select texte from killer_missions m join killer_joueurs j on j.mission_id = m.id where j.id = p_id);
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
    -- p_id = profil sous lequel l'organisateur joue (null = il ne joue pas). S'il ne jouait pas, il a pu tout lire :
    -- toutes les missions déjà présentes deviennent « connues » et ne serviront pas contre lui.
    if (select orga_profil_id from killer_parties where id = p_partie) is null and p_id is not null then
      update killer_missions set connue_orga = true where partie_id = p_partie;
    end if;
    update killer_parties set orga_profil_id = p_id where id = p_partie;
    update killer_missions set connue_orga = true where partie_id = p_partie and auteur_profil_id is not distinct from p_id and p_id is not null;
  elsif p_action = 'mission_ajouter' then
    if coalesce(trim(p_texte), '') = '' then return json_build_object('ok', false, 'err', 'Mission vide'); end if;
    insert into killer_missions (texte, partie_id, auteur_profil_id, auteur_id, connue_orga)
      values (left(trim(p_texte), 200), p_partie, (select orga_profil_id from killer_parties where id = p_partie),
        (select j.id from killer_joueurs j join killer_parties pa on pa.id = j.partie_id where j.partie_id = p_partie and j.profil_id = pa.orga_profil_id), true);
  elsif p_action = 'banque' then
    -- reprend des missions d'anciennes parties (p_texte = liste d'identifiants « 12,15,40 ») ; l'organisateur les a lues
    insert into killer_missions (texte, partie_id, auteur_profil_id, auteur_id, connue_orga, origine_id, theme, ordre)
      select o.texte, p_partie, o.auteur_profil_id, null, true, o.id, o.theme, o.ordre
      from killer_missions o join killer_parties po on po.id = o.partie_id
      where o.id = any(string_to_array(coalesce(p_texte, ''), ',')::int[]) and po.espace = (select espace from killer_parties where id = p_partie)
        and not exists (select 1 from killer_missions x where x.partie_id = p_partie and killer__norm(x.texte) = killer__norm(o.texte));
  elsif p_action = 'mission_modifier' then
    update killer_missions set texte = left(trim(p_texte), 200) where id = p_id and partie_id = p_partie
      and (connue_orga or (select orga_profil_id from killer_parties where id = p_partie) is null);
  elsif p_action = 'mission_supprimer' then
    if exists (select 1 from killer_missions where id = p_id and partie_id = p_partie and (connue_orga or (select orga_profil_id from killer_parties where id = p_partie) is null)) then
      if exists (select 1 from killer_joueurs where mission_id = p_id) or exists (select 1 from killer_demandes where mission_id = p_id) then
        update killer_missions set active = false where id = p_id;
      else
        delete from killer_missions where id = p_id;
      end if;
    end if;
  else
    return json_build_object('ok', false, 'err', 'Action inconnue');
  end if;
  return json_build_object('ok', true);
end $$;

-- Chaque gage mis entre les mains d'un joueur est noté dans le journal
create or replace function killer__trace_mission() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.mission_id is not null and (tg_op = 'INSERT' or new.mission_id is distinct from old.mission_id) then
    insert into killer_attributions (partie_id, joueur_id, mission_id, texte, cause)
      values (new.partie_id, new.id, new.mission_id, (select texte from killer_missions where id = new.mission_id),
        coalesce(nullif(current_setting('killer.cause', true), ''), 'autre'));
  end if;
  return new;
end $$;
drop trigger if exists killer_trace_mission on killer_joueurs;
create trigger killer_trace_mission after insert or update of mission_id on killer_joueurs
  for each row execute function killer__trace_mission();

-- Export complet d'une partie (même règle de lecture que le récit)
create or replace function killer_admin_export(p_partie text, p_code text, p_id text) returns json
language plpgsql security definer set search_path = public as $$
declare pa killer_parties;
begin
  if killer__admin_ok(p_partie, p_code) <> 'ok' then return json_build_object('ok', false, 'err', 'code'); end if;
  select * into pa from killer_parties where id = p_id and espace = p_partie;
  if not found then return json_build_object('ok', false, 'err', 'Partie introuvable'); end if;
  if pa.etat <> 'finie' and not pa.archivee and pa.orga_profil_id is not null then
    return json_build_object('ok', false, 'err', 'Tu joues dans cette partie : l''export sera possible une fois terminée'); end if;
  return json_build_object('ok', true, 'nom', pa.nom, 'cree_a', pa.cree_a, 'lance_a', pa.lance_a, 'fini_a', pa.fini_a, 'ouverture', pa.ouverture,
    'bilan', killer__bilan(pa.id),
    'joueurs', coalesce((select json_agg(json_build_object('nom', j.nom, 'statut', j.statut, 'kills', j.kills, 'echanges', j.echanges, 'a_accuse', j.a_accuse,
        'tue_par', (select nom from killer_joueurs where id = j.elimine_par), 'elimine_a', j.elimine_a,
        'cible_fin', (select nom from killer_joueurs where id = j.cible_id), 'gage_fin', (select texte from killer_missions where id = j.mission_id),
        'gages_recus', coalesce((select json_agg(json_build_object('a', a.cree_a, 'texte', a.texte, 'cause', a.cause) order by a.id) from killer_attributions a where a.joueur_id = j.id), '[]'),
        'coups_de_pouce', coalesce((select json_agg(json_build_object('a', x.cree_a, 'type', x.type, 'detail', x.detail) order by x.id) from killer_journal x where x.joueur_id = j.id), '[]'),
        'accusations_restantes', j.accusations,
        'gages_echanges', coalesce((select json_agg(m.texte) from unnest(j.refus) r(mid) join killer_missions m on m.id = r.mid), '[]'),
        'gages_proposes', coalesce((select json_agg(m.texte order by m.id) from killer_missions m where m.auteur_id = j.id), '[]'))
        order by j.kills desc, j.nom)
      from killer_joueurs j where j.partie_id = pa.id and j.code is not null), '[]'),
    'fil', killer__fil(pa.id, true),
    'demandes', coalesce((select json_agg(json_build_object('a', d.cree_a, 'decide_a', d.decide_a, 'tueur', t.nom, 'victime', v.nom, 'etat', d.etat, 'gage', m.texte) order by d.id)
      from killer_demandes d join killer_joueurs t on t.id = d.tueur_id join killer_joueurs v on v.id = d.victime_id left join killer_missions m on m.id = d.mission_id
      where d.partie_id = pa.id), '[]'),
    'missions', coalesce((select json_agg(json_build_object('texte', m.texte, 'auteur', coalesce(pr.nom, case when m.origine_id is not null or m.connue_orga then 'banque' end), 'utilisee', not m.active) order by m.id)
      from killer_missions m left join killer_profils pr on pr.id = m.auteur_profil_id where m.partie_id = pa.id), '[]'));
end $$;

-- ---------- Droits ----------
revoke all on function killer__verif(int, text), killer__admin_ok(text, text),
  killer__sortir(int, int, text, int, text), killer__valider(int), killer__bilan(text), killer__fil(text, boolean), killer__inserer(int), killer__ouvert(text),
  killer__piocher(text, int, int, int[]), killer__controler(int), killer__verrou(text), killer__interdite(int, int),
  killer__active(text), killer__verif_profil(int, text), killer__profil(text, text), killer__joindre(text, int),
  killer__admin_vue(text), killer__action(text, text, int, text), killer__noms(text), killer__tele(text)
  from public, anon, authenticated;
drop function if exists killer__mission_libre(text);
grant execute on function killer_noms(text), killer_entrer(text, text, text, boolean), killer_accueil(text, int, text), killer_participer(text, int, text),
  killer_moi(int, text), killer_eliminer(int, text), killer_vu_refus(int, text), killer_repondre(int, text, int, boolean), killer_accuser(int, text, int),
  killer_abandonner(int, text), killer_proposer(int, text, int, text), killer_echanger(int, text), killer_tele(text),
  killer_admin(text, text), killer_admin_action(text, text, text, int, text), killer_admin_archives(text, text), killer_admin_partie(text, text, text),
  killer_admin_profils(text, text), killer_admin_banque(text, text), killer_admin_idees(text, text), killer_admin_export(text, text, text)
  to anon, authenticated;
revoke all on function killer__trace_mission() from public, anon, authenticated;
revoke all on function killer__accus_closes(text) from public, anon, authenticated;
drop function if exists killer__note(text, text);
revoke all on function killer__stats(text) from public, anon, authenticated;

-- ---------- Données de départ et reprise de la version précédente (sans rien perdre) ----------
insert into killer_espaces (id) values ('vraie'), ('test') on conflict do nothing;
-- l'ancien code organisateur devient le mot de passe de l'espace
update killer_espaces e set mdp = p.code_admin from killer_parties p where p.id = e.id and e.mdp is null and p.code_admin is not null;

-- parties de départ : seulement à la toute première installation (un espace sans aucune partie), jamais par-dessus une partie existante
insert into killer_parties (id, ouverture, espace, nom) select 'vraie', '2099-01-01 00:00:00+00', 'vraie', 'Soirée tournoi du 19/12/2026'
  where not exists (select 1 from killer_parties where espace = 'vraie') on conflict do nothing;
insert into killer_parties (id, ouverture, espace, nom) select 'test', null, 'test', 'Partie test'
  where not exists (select 1 from killer_parties where espace = 'test') on conflict do nothing;
update killer_parties set espace = id where espace is null and id in ('vraie', 'test');
update killer_parties set nom = case id when 'vraie' then 'Soirée tournoi du 19/12/2026' else 'Partie test' end where nom is null and id in ('vraie', 'test');
update killer_parties set ouverture = '2099-01-01 00:00:00+00' where id = 'vraie' and ouverture = '2026-12-19 18:00:00+01';

-- (plus de noms pré-remplis : chacun crée son profil en tapant son prénom)
-- chaque joueur existant reçoit un profil permanent (même nom, même code)
do $$
declare j record; pid int; esp text;
begin
  for j in select * from killer_joueurs where profil_id is null order by id loop
    select espace into esp from killer_parties where id = j.partie_id;
    select id into pid from killer_profils where espace = esp and killer__norm(nom) = killer__norm(j.nom) limit 1;
    if pid is null then insert into killer_profils (espace, nom, code) values (esp, j.nom, j.code) returning id into pid; end if;
    update killer_joueurs set profil_id = pid where id = j.id;
  end loop;
end $$;
update killer_missions m set auteur_profil_id = j.profil_id from killer_joueurs j where j.id = m.auteur_id and m.auteur_profil_id is null;
-- un joueur qui se réinscrit repart d'une page vide : les missions reprises de la banque ne comptent pas comme ses propositions
update killer_missions m set auteur_id = null from killer_parties p where p.id = m.partie_id and p.etat = 'inscription' and m.origine_id is not null and m.auteur_id is not null;
update killer_parties p set orga_profil_id = j.profil_id from killer_joueurs j where j.id = p.orga_joueur_id and p.orga_profil_id is null;
update killer_missions m set connue_orga = true from killer_parties p where p.id = m.partie_id and p.orga_profil_id is not null and m.auteur_profil_id = p.orga_profil_id;
-- l'organisateur joue sous le profil « David » dans la partie du 19/12
update killer_parties set orga_profil_id = (select id from killer_profils where espace = 'vraie' and nom = 'David' limit 1)
  where id = 'vraie' and orga_profil_id is null and archivee = false;

-- nettoyage des 16 noms pré-remplis de la première version, s'ils n'ont jamais été utilisés (« David » est gardé : c'est l'organisateur)
delete from killer_joueurs j using killer_profils p
  where j.profil_id = p.id and j.partie_id = 'vraie' and p.espace = 'vraie' and p.code is null and j.code is null
    and (select etat from killer_parties where id = 'vraie') = 'inscription'
    and p.nom in ('Steph','Mélanie','Olivier','Marie','Matthieu','Claire','Benoît','Florence','Hervé','Céline','Élise (adulte)','Sophie','Marianne','Paul','Anna','Élise (enfant)')
    and not exists (select 1 from killer_missions m where m.auteur_id = j.id);
delete from killer_profils p where p.espace = 'vraie' and p.code is null
  and p.nom in ('Steph','Mélanie','Olivier','Marie','Matthieu','Claire','Benoît','Florence','Hervé','Céline','Élise (adulte)','Sophie','Marianne','Paul','Anna','Élise (enfant)')
  and not exists (select 1 from killer_joueurs j where j.profil_id = p.id);
-- l'organisateur « David » existe toujours, même sur une installation neuve
insert into killer_profils (espace, nom) select 'vraie', 'David' where not exists (select 1 from killer_profils where espace = 'vraie' and nom = 'David');
update killer_parties set orga_profil_id = (select id from killer_profils where espace = 'vraie' and nom = 'David' limit 1)
  where id = 'vraie' and orga_profil_id is null and archivee = false;

-- banque des façons de tuer : une « partie » archivée par espace, gérée depuis l'admin (écran « Banque de façons de tuer »)
insert into killer_parties (id, espace, nom, etat, archivee, cree_a) values ('vraie-idees', 'vraie', 'Banque', 'finie', true, '2026-01-01 00:00:00+00') on conflict do nothing;
insert into killer_parties (id, espace, nom, etat, archivee, cree_a) values ('test-idees', 'test', 'Banque', 'finie', true, '2026-01-01 00:00:00+00') on conflict do nothing;
update killer_parties set nom = 'Banque' where id in ('vraie-idees', 'test-idees');

-- ---------- Notifications sur le téléphone ----------
-- Les événements remplissent une file ; la fonction « killer-push » (Supabase) la vide et envoie les notifications.
-- La fonction ne fait confiance à rien de ce qu'on lui envoie : elle relit la file elle-même.
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net indisponible'; end $$;
create table if not exists killer_abos (
  endpoint text primary key,
  joueur_id int not null references killer_joueurs(id) on delete cascade,
  abonnement jsonb not null,
  cree_a timestamptz not null default now()
);
create table if not exists killer_notifs (
  id serial primary key,
  joueur_id int not null references killer_joueurs(id) on delete cascade,
  titre text not null,
  corps text not null,
  cree_a timestamptz not null default now(),
  envoye_a timestamptz
);
alter table killer_abos enable row level security;
alter table killer_notifs enable row level security;
revoke all on killer_abos, killer_notifs from anon, authenticated;

create or replace function killer_abonner(p_id int, p_code text, p_abo json) returns json
language plpgsql security definer set search_path = public as $$
begin
  if killer__verif(p_id, p_code) <> 'ok' then return json_build_object('ok', false); end if;
  if p_abo is null or (p_abo->>'endpoint') is null then return json_build_object('ok', false); end if;
  insert into killer_abos (endpoint, joueur_id, abonnement) values (p_abo->>'endpoint', p_id, p_abo::jsonb)
    on conflict (endpoint) do update set joueur_id = excluded.joueur_id, abonnement = excluded.abonnement, cree_a = now();
  return json_build_object('ok', true);
end $$;

create or replace function killer__notif(p_joueur int, p_titre text, p_corps text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from killer_abos where joueur_id = p_joueur) then
    insert into killer_notifs (joueur_id, titre, corps) values (p_joueur, p_titre, p_corps);
  end if;
end $$;

-- ce qui mérite de faire vibrer un téléphone
create or replace function killer__notif_joueur() returns trigger
language plpgsql security definer set search_path = public as $$
declare etat_p text;
begin
  if old.cible_id is not null and new.cible_id is null and new.statut = 'vivant' then return new; end if;
  select etat into etat_p from killer_parties where id = new.partie_id;
  if etat_p is distinct from 'en_cours' then return new; end if;
  if new.statut <> 'vivant' and old.statut = 'vivant' then
    perform killer__notif(new.id, 'Tu es éliminé', 'Ta partie s''arrête là. Ouvre l''appli pour voir qui t''a eu.');
  elsif new.statut = 'vivant' and new.cible_id is not null and new.cible_id is distinct from old.cible_id then
    if old.cible_id is null then
      perform killer__notif(new.id, 'La partie commence', 'Ta cible et ta mission t''attendent dans l''appli.');
    elsif (select elimine_par from killer_joueurs where id = old.cible_id) = new.id then
      perform killer__notif(new.id, 'Mission réussie', 'Bravo ! Une nouvelle cible t''attend.');
    else
      perform killer__notif(new.id, 'Nouvelle cible', 'Ta cible a changé : ouvre l''appli.');
    end if;
  elsif new.statut = 'vivant' and new.mission_id is distinct from old.mission_id and old.mission_id is not null and new.cible_id = old.cible_id
        and coalesce(current_setting('killer.cause', true), '') = 'admin' then
    perform killer__notif(new.id, 'Nouvelle mission', 'L''organisateur t''a donné une autre mission.');
  end if;
  return new;
end $$;
drop trigger if exists killer_notif_joueur on killer_joueurs;
create trigger killer_notif_joueur after update of statut, cible_id, mission_id on killer_joueurs
  for each row execute function killer__notif_joueur();

create or replace function killer__notif_demande() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.etat = 'attente' then
    perform killer__notif(new.victime_id, 'On dit t''avoir eu !', 'Quelqu''un affirme t''avoir éliminé. Ouvre l''appli pour confirmer ou contester.');
  elsif tg_op = 'UPDATE' and new.etat in ('refusee', 'contestee') and old.etat = 'attente' then
    perform killer__notif(new.tueur_id, 'Ta victime conteste', 'Elle dit que la mission n''est pas accomplie. Ouvre l''appli.');
  end if;
  return new;
end $$;
drop trigger if exists killer_notif_demande on killer_demandes;
create trigger killer_notif_demande after insert or update of etat on killer_demandes
  for each row execute function killer__notif_demande();

create or replace function killer__notif_partie() returns trigger
language plpgsql security definer set search_path = public as $$
declare j record;
begin
  if new.etat = 'en_cours' and old.etat is distinct from 'en_cours' then
    for j in select id from killer_joueurs where partie_id = new.id and statut = 'vivant' and cible_id is not null loop
      perform killer__notif(j.id, case when old.etat = 'inscription' then 'La partie commence' else 'La partie reprend' end, 'Ta cible et ta mission t''attendent dans l''appli.');
    end loop;
  elsif new.etat = 'finie' and old.etat = 'en_cours' then
    for j in select id from killer_joueurs where partie_id = new.id and code is not null loop
      perform killer__notif(j.id, 'Partie terminée', 'Regarde la télé : le grand gagnant est connu.');
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists killer_notif_partie on killer_parties;
create trigger killer_notif_partie after update of etat on killer_parties
  for each row execute function killer__notif_partie();

-- dès qu'une notification entre dans la file, on réveille la fonction d'envoi (sans jamais bloquer le jeu)
create or replace function killer__notif_envoyer() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  begin
    perform net.http_post(url := 'https://uulxfdsyxdkrjntndpql.supabase.co/functions/v1/killer-push',
      body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists killer_notif_envoyer on killer_notifs;
create trigger killer_notif_envoyer after insert on killer_notifs
  for each statement execute function killer__notif_envoyer();

revoke all on function killer__notif(int, text, text), killer__notif_joueur(), killer__notif_partie(), killer__notif_demande(), killer__notif_envoyer() from public, anon, authenticated;
grant execute on function killer_abonner(int, text, json) to anon, authenticated;

-- ---------- Mot de passe organisateur : remplace CHANGE_MOI (au moins 4 caractères) — seulement à la toute première installation ----------
update killer_espaces set mdp = extensions.crypt('CHANGE_MOI', extensions.gen_salt('bf', 6)) where mdp is null;
