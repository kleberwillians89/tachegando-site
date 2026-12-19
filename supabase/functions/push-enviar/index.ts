// Envia as notificações push da fila. Chamada pelo banco (pg_net) com "Authorization: Bearer <segredo>".
// O segredo fica só no Vault do banco (push_function_secret) e é conferido por app_push_autoriza: não existe mais PUSH_SECRET nas variáveis da função.
// Segredo da função (painel do Supabase): VAPID_PRIVATE_KEY. A chave pública, o contato e o endereço do app não são secretos e ficam aqui.
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem no ambiente das funções.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

const env = (k: string) => Deno.env.get(k) ?? "";
const VAPID_PUBLIC_KEY = "BFzLuTIc6cPLsXHKufHXxDEsD9kNQoiJqD0jTYRmXjDMtUNMA2cFc6MQj6RFUTVws9TUj8xOiruFSJ58BpIMKA8";
const APP_URL = (env("APP_URL") || "https://app.tachegandoapp.com.br/app/").replace(/\/?$/, "/");

const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

// Para onde o toque leva (campo "go" do aviso). Só caminhos do próprio app.
function destino(go: string): string {
  const limpo = /^[a-z0-9_-]{1,30}$/i.test(go) ? go : "mapa";
  return `${APP_URL}?ir=${limpo}`;
}

Deno.serve(async (req) => {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: autorizado } = await db.rpc("app_push_autoriza", { p_secret: bearer });
  if (autorizado !== true) return new Response("não autorizado", { status: 401 });

  webpush.setVapidDetails("https://app.tachegandoapp.com.br", VAPID_PUBLIC_KEY, env("VAPID_PRIVATE_KEY"));
  let enviados = 0, falhas = 0;
  // Até 4 lotes por chamada; o pg_cron chama de novo a cada minuto se sobrar fila.
  for (let lote = 0; lote < 4; lote++) {
    const { data, error } = await db.rpc("app_push_pegar", { p_limit: 50 });
    if (error || !Array.isArray(data) || data.length === 0) break;
    await Promise.all(data.map(async (e: Record<string, string | boolean>) => {
      const corpo = JSON.stringify({
        title: e.title, body: e.body, hide_text: e.hide_text, delivery: e.id,
        tag: `tc-${e.kind}`, url: destino(String(e.go)),
      });
      try {
        await webpush.sendNotification({ endpoint: String(e.endpoint), keys: { p256dh: String(e.p256dh), auth: String(e.auth) } }, corpo, { TTL: 3600, urgency: "high" });
        await db.rpc("app_push_resultado", { p_id: e.id, p_status: "sent" });
        enviados++;
      } catch (err) {
        const codigo = (err as { statusCode?: number }).statusCode;
        await db.rpc("app_push_resultado", { p_id: e.id, p_status: codigo === 404 || codigo === 410 ? "gone" : "failed", p_error: String((err as Error).message ?? err) });
        falhas++;
      }
    }));
  }
  return new Response(JSON.stringify({ enviados, falhas }), { headers: { "content-type": "application/json" } });
});
