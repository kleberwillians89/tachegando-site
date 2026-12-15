// ESQUELETO (não publicado). Cobrança da assinatura do vendedor pelo Mercado Pago.
//   cartão -> Preapproval (assinatura recorrente), o número do cartão NUNCA passa por aqui: o app usa o Card Payment Brick e envia só o token.
//   Pix    -> Payment com payment_method_id "pix" a cada ciclo (o Mercado Pago não tem Pix recorrente); devolve qr_code e qr_code_base64.
// O token MP_ACCESS_TOKEN fica só como secret desta função. Nunca no front.
// Contrato igual ao do mock em homologacao/app-assinatura.js: pagarPix, pagarCartao, trocarCartao, cancelar, reativar, historico.
const MP = "https://api.mercadopago.com";
const PRECO = 49.9;

Deno.serve(async (req) => {
  const token = Deno.env.get("MP_ACCESS_TOKEN");
  if (!token) return new Response("MP_ACCESS_TOKEN ausente", { status: 500 });
  // TODO: validar a sessão do vendedor (JWT do Supabase) e descobrir vendor_id/e-mail.
  // TODO action "pix": POST /v1/payments { transaction_amount: PRECO, payment_method_id: "pix", payer: { email }, external_reference: vendorId }
  // TODO action "card": POST /preapproval { reason: "Tá Chegando · assinatura do vendedor", auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: PRECO, currency_id: "BRL", free_trial: { frequency: 15, frequency_type: "days" } }, card_token_id, payer_email, external_reference: vendorId }
  // TODO action "cancel": PUT /preapproval/{id} { status: "cancelled" } e gravar cancel_at = paid_until.
  return new Response(JSON.stringify({ ok: false, erro: "não implementado" }), { status: 501, headers: { "content-type": "application/json" } });
});
