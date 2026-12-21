// Killer — envoi des notifications sur les téléphones.
// GET ?cle=1 : clé publique (pour s'abonner). POST : vide la file killer_notifs (appelé par la base à chaque nouvel événement).
// Rien de ce qu'on envoie à cette fonction n'est cru : elle relit elle-même la file avec la clé de service.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const PUB = Deno.env.get("KILLER_VAPID_PUBLIC") ?? "";
const PRIV = Deno.env.get("KILLER_VAPID_PRIVATE") ?? "";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey", "Content-Type": "application/json" };
if (PUB && PRIV) webpush.setVapidDetails("https://dafleury.github.io/killer/", PUB, PRIV);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.has("cle")) return new Response(JSON.stringify({ cle: PUB }), { headers: CORS });
  if (!PUB || !PRIV) return new Response(JSON.stringify({ ok: false, err: "cles" }), { status: 500, headers: CORS });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // on prend la file (dernière heure seulement : une alerte trop vieille n'a plus de sens)
  const depuis = new Date(Date.now() - 3600e3).toISOString();
  const { data: file } = await db.from("killer_notifs").select("id").is("envoye_a", null).gte("cree_a", depuis).order("id").limit(200);
  if (!file || !file.length) return new Response(JSON.stringify({ ok: true, n: 0 }), { headers: CORS });
  // on « réserve » les lignes pour ne pas les envoyer deux fois si deux appels se croisent
  const { data: pris } = await db.from("killer_notifs").update({ envoye_a: new Date().toISOString() })
    .in("id", file.map((x) => x.id)).is("envoye_a", null).select("id, joueur_id, titre, corps");
  if (!pris || !pris.length) return new Response(JSON.stringify({ ok: true, n: 0 }), { headers: CORS });
  const { data: abos } = await db.from("killer_abos").select("endpoint, joueur_id, abonnement").in("joueur_id", [...new Set(pris.map((n) => n.joueur_id))]);
  let n = 0;
  await Promise.all(pris.flatMap((no) => (abos ?? []).filter((a) => a.joueur_id === no.joueur_id).map(async (a) => {
    try {
      await webpush.sendNotification(a.abonnement, JSON.stringify({ titre: no.titre, corps: no.corps, tag: "k" + no.id }), { TTL: 3600, urgency: "high" });
      n++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("killer_abos").delete().eq("endpoint", a.endpoint);
    }
  })));
  return new Response(JSON.stringify({ ok: true, n }), { headers: CORS });
});
