// ESQUELETO (não publicado). Recebe as notificações do Mercado Pago e atualiza paid_until.
// 1) validar o cabeçalho x-signature (HMAC-SHA256 com o segredo do webhook) antes de qualquer coisa;
// 2) gravar mp_event_id em private.tc_web_payment_events (idempotência: o MP repete notificações);
// 3) buscar o pagamento/assinatura na API do MP pelo id recebido (nunca confiar só no corpo);
// 4) se aprovado: inserir em private.tc_web_payments e fazer paid_until = max(now, paid_until, trial_ends_at) + 30 dias;
// 5) se recusado: avisar o vendedor (kind 'billing_declined') e deixar a régua de atraso seguir.
Deno.serve(() => new Response(JSON.stringify({ ok: false, erro: "não implementado" }), { status: 501, headers: { "content-type": "application/json" } }));
