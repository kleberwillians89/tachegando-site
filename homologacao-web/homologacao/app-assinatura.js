/* Assinatura do vendedor: R$ 49,90/mês, 15 dias grátis. Taxa fixa, sem comissão por venda.
 *
 * Este arquivo tem duas partes:
 *  1. estado(): a régua de datas (teste, em dia, atraso, bloqueio). É a MESMA regra do servidor
 *     (função tc_web_billing_state, em supabase/migrations/…_assinaturas.sql).
 *  2. mock: o "gateway" de teste, que guarda tudo no navegador (IndexedDB) para a equipe ver as telas.
 *     O contrato (status, assinar, pagarPix, pagarCartao, cancelar...) é o que o Mercado Pago vai implementar
 *     (cartão: Preapproval; Pix: Payment com payment_method_id "pix"; confirmação por webhook). */
(() => {
    const DAY = 86_400_000;
    const HOUR = 3_600_000;
    const PRECO_CENTAVOS = 4990;
    const TRIAL_DIAS = 15;
    const AVISO_VENCIMENTO_DIAS = 3;
    const AVISO_FINAL_HORAS = 48;   // 2 dias sem pagar: "em até 24h você perde o acesso"
    const BLOQUEIO_HORAS = 72;      // 3 dias: acesso pausado (entra, mas não usa)

    const brl = cents => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const dia = ms => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

    // ---------- 1. a régua ----------
    function estado(sub, now = Date.now()) {
        const paidUntil = sub.paidUntil || 0;
        const out = (code, extra = {}) => ({
            code, bloqueado: code === "bloqueado" || code === "cancelado", atraso: false, ...extra,
        });
        if (paidUntil > now) {
            const dias = Math.ceil((paidUntil - now) / DAY);
            if (sub.cancelAt) return out("ativo", { cancelando: true, dias, venceEm: paidUntil });
            if (sub.method === "pix" && dias <= AVISO_VENCIMENTO_DIAS) return out("vencendo", { dias, venceEm: paidUntil });
            return out("ativo", { dias, venceEm: paidUntil });
        }
        if (sub.cancelAt && paidUntil) return out("cancelado", { venceEm: paidUntil });
        const due = paidUntil || sub.trialEndsAt;
        if (now < due) {
            const dias = Math.ceil((due - now) / DAY);
            return out(dias <= AVISO_VENCIMENTO_DIAS ? "teste_acabando" : "teste", { dias, venceEm: due });
        }
        const horas = (now - due) / HOUR;
        const base = { atraso: true, venceEm: due, horasAtraso: horas, doTeste: !paidUntil };
        if (horas < AVISO_FINAL_HORAS) return out("atrasado", base);
        if (horas < BLOQUEIO_HORAS) return out("ultimo_aviso", { ...base, horasParaBloquear: Math.max(1, Math.ceil(BLOQUEIO_HORAS - horas)) });
        return out("bloqueado", base);
    }

    // ---------- validações do cartão (mesmas que o Brick do Mercado Pago faz) ----------
    const digits = text => String(text ?? "").replace(/\D/g, "");
    function luhn(number) {
        const n = digits(number);
        if (n.length < 13) return false;
        let sum = 0;
        for (let i = 0; i < n.length; i++) {
            let d = Number(n[n.length - 1 - i]);
            if (i % 2) { d *= 2; if (d > 9) d -= 9; }
            sum += d;
        }
        return sum % 10 === 0;
    }
    function cpfValido(value) {
        const n = digits(value);
        if (n.length !== 11 || /^(\d)\1+$/.test(n)) return false;
        const check = length => {
            let sum = 0;
            for (let i = 0; i < length; i++) sum += Number(n[i]) * (length + 1 - i);
            return ((sum * 10) % 11) % 10;
        };
        return check(9) === Number(n[9]) && check(10) === Number(n[10]);
    }
    function brandOf(number) {
        const n = digits(number);
        if (/^4/.test(n)) return "Visa";
        if (/^(5[1-5]|2[2-7])/.test(n)) return "Mastercard";
        if (/^(636368|438935|504175|451416|636297|5067|4576|4011|506699)/.test(n)) return "Elo";
        if (/^3[47]/.test(n)) return "Amex";
        return "Cartão";
    }
    function validarCartao(card, now = new Date()) {
        const number = digits(card.number);
        if (!luhn(number)) return "Confira o número do cartão.";
        const m = /^(\d{2})\s*\/?\s*(\d{2})$/.exec(String(card.expiry ?? "").trim());
        if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return "Confira a validade (MM/AA).";
        const end = new Date(2000 + Number(m[2]), Number(m[1]), 1);
        if (end <= now) return "Este cartão está vencido.";
        if (!/^\d{3,4}$/.test(digits(card.cvv))) return "Confira o código de segurança.";
        if (String(card.name ?? "").trim().length < 3) return "Informe o nome como está no cartão.";
        if (!cpfValido(card.cpf)) return "Confira o CPF do titular.";
        return "";
    }

    // QR de teste: desenho determinístico, NÃO é lido por banco nenhum (o real vem do Mercado Pago).
    function qrFalso(text, size = 29) {
        let h = 2166136261;
        for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
        const rnd = () => (h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0, (h & 0xffff) / 0xffff);
        const finder = (x, y) => {
            for (const [fx, fy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
                const dx = x - fx, dy = y - fy;
                if (dx >= 0 && dx < 7 && dy >= 0 && dy < 7) return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx > 1 && dx < 5 && dy > 1 && dy < 5);
                if (dx >= -1 && dx < 8 && dy >= -1 && dy < 8) return false;
            }
            return null;
        };
        let cells = "";
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const f = finder(x, y);
            if (f === true || (f === null && rnd() > 0.52)) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
        }
        return `<svg viewBox="-1 -1 ${size + 2} ${size + 2}" role="img" aria-label="QR code Pix de teste" shape-rendering="crispEdges"><rect x="-1" y="-1" width="${size + 2}" height="${size + 2}" fill="#fff"/><g fill="#171416">${cells}</g></svg>`;
    }

    // ---------- 2. gateway de teste ----------
    const CARTAO_RECUSADO = "4000000000000002";
    const CARTAO_OK = "4242 4242 4242 4242";

    function mock(vendorId) {
        const key = "assinatura:" + vendorId;
        const initial = () => ({
            trialEndsAt: Date.now() + TRIAL_DIAS * DAY, paidUntil: 0, method: null, card: null, cancelAt: null,
            pix: null, payments: [], declinedAt: 0,
        });
        const data = window.tachegandoDemoData;
        const channel = new BroadcastChannel("tachegando-homologacao-assinatura");
        const watchers = new Set();
        const update = mutate => data.update(key, initial(), mutate).then(result => { channel.postMessage(vendorId); refresh(); return result; });
        channel.onmessage = event => { if (event.data === vendorId) refresh(); };
        const status = () => data.read(key, initial());
        async function refresh() { const sub = await status(); watchers.forEach(callback => callback(sub)); }
        // Reavalia a régua de tempos em tempos (a data pode virar com o app aberto).
        const timer = setInterval(refresh, 60_000);

        function charge(sub, method, extra = {}) {
            const now = Date.now();
            // Pagar durante o teste não desperdiça os dias grátis: a cobrança de 30 dias começa quando o teste acaba.
            const start = Math.max(now, sub.paidUntil || 0, sub.paidUntil ? 0 : sub.trialEndsAt);
            sub.paidUntil = start + 30 * DAY;
            sub.method = method;
            sub.cancelAt = null;
            sub.pix = null;
            sub.declinedAt = 0;
            const payment = { id: "pg_" + Math.random().toString(36).slice(2, 10), at: now, amountCents: PRECO_CENTAVOS, method, status: "pago", validUntil: sub.paidUntil, ...extra };
            sub.payments.unshift(payment);
            return payment;
        }

        return {
            gateway: "mock",
            status,
            watch(callback) { watchers.add(callback); refresh(); return () => watchers.delete(callback); },
            async pagarPix() {
                return update(sub => {
                    const code = "00020126580014br.gov.bcb.pix0136tachegando-teste-" + vendorId.slice(0, 8) + "-" + Date.now().toString(36) + "5204000053039865406" + "49.90" + "5802BR5913TA CHEGANDO6009SAO PAULO";
                    sub.pix = { id: "pix_" + Date.now().toString(36), code, expiresAt: Date.now() + 30 * 60_000 };
                    return { ...sub.pix, qr: qrFalso(code) };
                });
            },
            // Só existe no teste: no real, quem confirma o Pix é o webhook do Mercado Pago.
            async simularPixPago() {
                return update(sub => { if (!sub.pix) throw Error("Gere o Pix antes."); return charge(sub, "pix"); });
            },
            async pagarCartao(card) {
                const invalid = validarCartao(card);
                if (invalid) throw Error(invalid);
                const number = digits(card.number);
                if (number === CARTAO_RECUSADO) {
                    await update(sub => { sub.declinedAt = Date.now(); });
                    throw Error("O banco recusou o cartão. Tente outro cartão ou pague com Pix.");
                }
                const cardInfo = { brand: brandOf(number), last4: number.slice(-4) };
                return update(sub => { sub.card = cardInfo; return charge(sub, "card", { card: cardInfo }); });
            },
            async trocarCartao(card) {
                const invalid = validarCartao(card);
                if (invalid) throw Error(invalid);
                const number = digits(card.number);
                if (number === CARTAO_RECUSADO) throw Error("O banco recusou o cartão. Tente outro cartão.");
                return update(sub => { sub.card = { brand: brandOf(number), last4: number.slice(-4) }; sub.method = "card"; return sub.card; });
            },
            async cancelar() {
                return update(sub => { if (!sub.paidUntil || sub.paidUntil < Date.now()) throw Error("Não há assinatura ativa."); sub.cancelAt = sub.paidUntil; });
            },
            async reativar() { return update(sub => { sub.cancelAt = null; }); },
            async historico() { return (await status()).payments; },
            // Admin
            async estenderTeste(dias) {
                return update(sub => { sub.trialEndsAt = Math.max(sub.trialEndsAt, Date.now()) + dias * DAY; });
            },
            // Simulador da equipe (/homologacao): coloca a assinatura num ponto da linha do tempo.
            async simular(cenario) {
                const now = Date.now();
                const base = { paidUntil: 0, method: null, card: null, cancelAt: null, pix: null, payments: [], declinedAt: 0 };
                const cenarios = {
                    dia1: { trialEndsAt: now + TRIAL_DIAS * DAY - 60_000 },
                    faltam3: { trialEndsAt: now + 2.5 * DAY },
                    ultimoDia: { trialEndsAt: now + 5 * HOUR },
                    atraso1: { trialEndsAt: now - 26 * HOUR },
                    atraso2: { trialEndsAt: now - 50 * HOUR },
                    bloqueado: { trialEndsAt: now - 80 * HOUR },
                    emDia: { trialEndsAt: now - 20 * DAY, paidUntil: now + 20 * DAY, method: "card", card: { brand: "Visa", last4: "4242" },
                        payments: [{ id: "pg_demo", at: now - 10 * DAY, amountCents: PRECO_CENTAVOS, method: "card", status: "pago", card: { brand: "Visa", last4: "4242" } }] },
                    pixVencendo: { trialEndsAt: now - 40 * DAY, paidUntil: now + 2 * DAY, method: "pix",
                        payments: [{ id: "pg_demo", at: now - 28 * DAY, amountCents: PRECO_CENTAVOS, method: "pix", status: "pago" }] },
                };
                if (!cenarios[cenario]) throw Error("Cenário desconhecido.");
                return update(sub => { Object.assign(sub, base, cenarios[cenario]); });
            },
            dispose() { clearInterval(timer); channel.close(); watchers.clear(); },
        };
    }

    window.TCAssinatura = {
        PRECO_CENTAVOS, TRIAL_DIAS, AVISO_VENCIMENTO_DIAS, AVISO_FINAL_HORAS, BLOQUEIO_HORAS, CARTAO_OK, CARTAO_RECUSADO,
        brl, dia, estado, validarCartao, brandOf, luhn, cpfValido, mock,
        // Admin lê a assinatura de um vendedor (teste) sem abrir canal próprio.
        async ler(vendorId) { return window.tachegandoDemoData.read("assinatura:" + vendorId, null); },
    };
})();
