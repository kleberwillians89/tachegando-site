/* Localização exata: ao entrar no mapa, uma folha explica por que o app precisa dela e só então
 * dispara o pedido do navegador (a partir de um toque do usuário). Vale para cliente e vendedor. */
(() => {
    const el = id => document.getElementById(id);
    const SKIP_BASE = "tc_loc_dispensada";
    const labels = { granted: "Ativada", denied: "Bloqueada" };

    const copy = {
        consumer: "Para mostrar os vendedores que estão perto de você e centralizar o mapa, o Tá Chegando precisa da sua localização exata. Ela só é usada com o app aberto.",
        vendor: "Para mostrar sua posição aos clientes e registrar o trajeto da rota, o Tá Chegando precisa da sua localização exata. Ela só é compartilhada quando você fica online.",
    };
    const blocked = "A localização está bloqueada neste aparelho. Libere o acesso nas configurações do navegador (ícone de cadeado ao lado do endereço) e toque em Tentar de novo.";

    // ctx: { role, read():Promise<[lat,lng]>, onPosition(pos) }. Devolve a função que desliga tudo.
    function start(ctx) {
        const shell = window.appShell;
        const allow = el("locAllow");
        const skip = el("locSkip");
        const row = el("profileLocation");
        const faixa = el("locFaixa");
        // A dispensa vale por conta (perfis de teste e outras contas no mesmo aparelho não calam a pergunta).
        const SKIP_KEY = SKIP_BASE + ":" + (ctx.userId ?? "teste");
        const dispensar = () => { try { localStorage.setItem(SKIP_KEY, "1"); } catch { /* ignora */ } };
        const value = el("profileLocationValue");
        const events = new AbortController();
        let permission = null;
        let busy = false;
        let stopped = false;
        let askedGranted = false;

        const listen = (target, event, callback) => target.addEventListener(event, callback, { signal: events.signal });

        async function query() {
            try {
                permission = await navigator.permissions.query({ name: "geolocation" });
                permission.onchange = paint;
                return permission.state;
            } catch {
                return "unknown";
            }
        }
        const state = () => permission?.state ?? "unknown";
        function paint() {
            if (stopped) return;
            value.textContent = labels[state()] ?? "Ativar";
            row.dataset.estado = state();
            // Cliente sem localização ativa: faixa fixa no mapa, para nunca ficar sem saída.
            if (faixa) faixa.hidden = ctx.role === "vendor" || state() === "granted";
        }

        async function locate() {
            if (busy) return;
            busy = true;
            allow.disabled = true;
            allow.setAttribute("aria-busy", "true");
            el("locText").textContent = "Aguardando a resposta do navegador…";
            try {
                const position = await ctx.read();
                if (stopped) return;
                await query();
                paint();
                ctx.onPosition(position);
                shell.sheet.close("localizacao");
                shell.toast("Localização ativada");
            } catch (error) {
                if (stopped) return;
                await query();
                paint();
                el("locText").textContent = state() === "denied" ? blocked : error.message;
                allow.textContent = "Tentar de novo";
            } finally {
                busy = false;
                allow.disabled = false;
                allow.removeAttribute("aria-busy");
            }
        }

        function openSheet() {
            el("locText").textContent = state() === "denied" ? blocked : copy[ctx.role] ?? copy.consumer;
            allow.textContent = state() === "denied" ? "Tentar de novo" : "Ativar localização exata";
            shell.sheet.open("localizacao", "Localização exata");
        }

        // Ao entrar no mapa: já concedida, usa em silêncio; senão pergunta uma vez neste aparelho.
        async function onMap(force = false) {
            if (stopped || shell.role === "admin") return;
            const current = await query();
            paint();
            if (current === "granted") {
                if (askedGranted && !force) return;
                askedGranted = true;
                try { ctx.onPosition(await ctx.read()); } catch { /* sem posição por enquanto */ }
                if (force) shell.toast("Localização já está ativada");
                return;
            }
            // Pergunta uma vez só neste aparelho; depois, só pela linha "Localização" do Perfil.
            let seen = null;
            try { seen = localStorage.getItem(SKIP_KEY); } catch { /* sem armazenamento: pergunta nesta visita */ }
            if (!force && seen) return;
            openSheet();
        }

        listen(allow, "click", locate);
        listen(skip, "click", () => { dispensar(); shell.sheet.close("localizacao"); });
        // Fechar a folha de qualquer jeito (X, fora, Esc, voltar) também conta como "agora não"; ativar com sucesso não precisa perguntar de novo.
        listen(document, "app:sheetclose", event => { if (event.detail.pane === "localizacao") dispensar(); });
        if (faixa) listen(faixa, "click", () => onMap(true));
        listen(row, "click", () => onMap(true));
        const off = shell.onView(view => { if (view === "mapa") onMap(); });
        query().then(paint);
        if (shell.view === "mapa") onMap();

        return () => {
            stopped = true;
            events.abort();
            off();
            if (permission) permission.onchange = null;
            shell.sheet.close("localizacao");
        };
    }

    window.TCLocation = { start };
})();
