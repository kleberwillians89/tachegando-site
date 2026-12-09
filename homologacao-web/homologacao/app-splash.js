/* Tá Chegando · abertura do app (splash).
 * O pin viaja por uma rota tracejada até o centro, para, o balcão e o toldo aparecem em cima e então o fundo
 * abre em círculo a partir do pin, revelando o app. Roda logo que o HTML chega (este script fica logo após o #boot).
 * - Abertura "fria": sequência completa (~1,2 s) e abertura do fundo (~0,55 s). Reabertura rápida (< 30 min): pula a formação.
 * - Se o app demora, o símbolo fica parado e só a onda de localização pulsa. Nunca segura o app além do necessário.
 * - "Reduzir movimento": símbolo pronto, sem animar. Conexão lenta (> 3 s): vira o esqueleto (data-lento).
 * API: TCSplash.abrir(depois) — chamado quando o app já está pronto debaixo da splash. */
(() => {
    const boot = document.getElementById("boot");
    const raiz = boot?.querySelector(".boot-splash");
    if (!raiz) { window.TCSplash = { abrir: depois => depois?.() }; return; }
    const $ = seletor => raiz.querySelector(seletor);
    const rota = $(".bs-rota"), mascara = $(".bs-mascara"), onda = $(".bs-onda"), pin = $(".bs-pin"), ponto = $(".bs-ponto");
    const balcao = $(".bs-balcao"), toldo = $(".bs-toldo"), svg = $(".boot-svg");
    const KEY = "tc_splash";
    // Sem splash no computador (tela larga) nem com "reduzir movimento": o app abre direto.
    const reduz = matchMedia("(prefers-reduced-motion: reduce)").matches || matchMedia("(min-width: 1024px)").matches;
    let quente = false;
    try { quente = Date.now() - Number(localStorage.getItem(KEY) || 0) < 30 * 60_000; } catch { /* sem armazenamento: abertura completa */ }

    const T_ROTA = 650, T_ASSENTA = 650, T_BALCAO = 800, T_TOLDO = 900, FORMADO = 1200, T_ABRIR = 560;
    const clamp = x => Math.max(0, Math.min(1, x));
    const entra = t => 1 - Math.pow(1 - t, 3);
    const vaiEVem = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const passa = t => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
    const FIM = { x: 280, y: 334 }, PONTA = { x: 280, y: 597 };
    const S = 0.72; // escala do grupo .bs-simbolo (em volta da cabeça do pin); a rota fica fora dele
    const PONTA_TELA = { x: FIM.x + S * (PONTA.x - FIM.x), y: FIM.y + S * (PONTA.y - FIM.y) }; // onde a rota termina
    const comprimento = mascara.getTotalLength();
    mascara.style.strokeDasharray = String(comprimento);

    // Tudo é função do tempo `t` (ms desde o começo): fácil de pular para o quadro final.
    function quadro(t) {
        const p = vaiEVem(clamp(t / T_ROTA));
        const ponto1 = mascara.getPointAtLength(p * comprimento);
        const antes = mascara.getPointAtLength(Math.max(0, p * comprimento - 4)), depois = mascara.getPointAtLength(Math.min(comprimento, p * comprimento + 4));
        const inclina = Math.atan2(depois.x - antes.x, antes.y - depois.y) * 57.3 * 0.3 * (1 - p);
        const u = Math.max(0, (t - T_ASSENTA) / 1000);
        // Nasce pequeno no canto e cresce pela rota até o tamanho final.
        const escala = t < T_ROTA ? 0.18 + 0.82 * p : 1 + 0.1 * Math.exp(-8 * u) * Math.sin(16 * u);
        // A ponta do pin segue a rota (a trilha sai dela); cresce e assenta em volta da ponta.
        const eixo = PONTA;
        // O pin é desenhado com a cabeça em (280,334): leva a cabeça até o ponto da rota e escala a partir da ponta.
        pin.setAttribute("transform",
            `translate(${(ponto1.x - PONTA_TELA.x) / S} ${(ponto1.y - PONTA_TELA.y) / S}) rotate(${inclina} ${PONTA.x} ${PONTA.y}) translate(${eixo.x} ${eixo.y}) scale(${escala}) translate(${-eixo.x} ${-eixo.y})`);
        mascara.style.strokeDashoffset = String(comprimento * (1 - p));
        rota.setAttribute("opacity", String(0.85 * (1 - clamp((t - T_ROTA) / 300))));
        const b = entra(clamp((t - T_BALCAO) / 250));
        balcao.setAttribute("opacity", String(b));
        balcao.setAttribute("transform", `translate(0 ${-26 * (1 - b)})`);
        const d = clamp((t - T_TOLDO) / 300);
        toldo.setAttribute("opacity", String(Math.min(1, d * 3)));
        toldo.setAttribute("transform", `translate(0 ${-90 * (1 - passa(d))})`);
        // Onda de localização: uma ao parar e depois a cada 1,3 s enquanto espera o app.
        const fase = t < 1250 ? (t - T_ASSENTA) / 600 : ((t - 1250) % 1300) / 700;
        const w = entra(clamp(fase));
        onda.setAttribute("r", String(170 * (0.9 + 1.7 * w)));
        onda.setAttribute("opacity", fase < 0 ? "0" : String(0.55 * (1 - w)));
    }

    let inicio = performance.now() - (quente || reduz ? FORMADO : 0);
    let abrindo = false, ocioso = false;
    function laco(agora) {
        if (abrindo) return;
        quadro(agora - inicio);
        if (!ocioso) requestAnimationFrame(laco);
    }
    quadro(quente || reduz ? FORMADO : 0);
    if (reduz) ocioso = true; else requestAnimationFrame(laco);

    function fim(depois) {
        boot.hidden = true;
        try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ok */ }
        depois?.();
    }
    function abrir(depois) {
        if (abrindo) return;
        abrindo = true;
        if (reduz || boot.hasAttribute("data-lento") || document.hidden) { fim(depois); return; }
        // Espera a formação terminar (se ainda não terminou); na reabertura rápida, só um respiro.
        const espera = Math.max(quente ? 140 : 0, FORMADO - (performance.now() - inicio));
        setTimeout(() => {
            const caixa = ponto.getBoundingClientRect();
            const cx = caixa.left + caixa.width / 2, cy = caixa.top + caixa.height / 2;
            const largura = innerWidth, altura = innerHeight;
            const maximo = Math.hypot(Math.max(cx, largura - cx), Math.max(cy, altura - cy)) + 8;
            const t0 = performance.now();
            const passo = agora => {
                const k = clamp((agora - t0) / T_ABRIR);
                const raio = vaiEVem(k) * maximo;
                const mascara = `radial-gradient(circle at ${cx}px ${cy}px, transparent ${raio}px, #000 ${raio + 1.5}px)`;
                raiz.style.webkitMaskImage = mascara;
                raiz.style.maskImage = mascara;
                svg.style.opacity = String(1 - clamp(k / 0.45));
                if (k < 1) requestAnimationFrame(passo); else fim(depois);
            };
            requestAnimationFrame(passo);
        }, espera);
    }
    window.TCSplash = { abrir };
})();
