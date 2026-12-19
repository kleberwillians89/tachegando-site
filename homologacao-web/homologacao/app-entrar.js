/* Tá Chegando · entrar e criar conta dentro do app.
 * Cuida da tela #login: e-mail e senha, criar conta, Google, esqueci a senha, reenviar o e-mail e o retorno
 * dos links (Google e links antigos de confirmação). A conta é confirmada por código digitado no app. Depois de entrar, avisa o app com o evento "tc:sessao".
 * O cliente do Supabase é um só (TCEntrar.client) e é o mesmo que o app usa para o resto. */
(() => {
    const el = id => document.getElementById(id);
    const config = window.TCRealConfig;
    // Todo link que volta para o app (confirmação de e-mail, Google) cai no /app/.
    const APP_URL = location.origin + "/app/";
    const GOOGLE_STORE = "tc:google-oauth:v1";
    const GOOGLE_PENDING = "tc:google-login-pending:v1";
    const GOOGLE_STARTED = "tc:google-registration-started:v1";
    const GOOGLE_ERRO = "Não deu pra entrar com o Google. Tente de novo ou use e-mail e senha.";
    const LINK_VENCIDO = "Esse link venceu ou já foi usado. Entre com seu e-mail e senha ou crie a conta de novo.";

    let client;
    let googleClient;
    let busy = false;
    let modo = "entrar";
    let cadastroInicio;
    let cooldown = 0;
    let cooldownTimer;
    // Conta esperando o código do e-mail. A senha fica só na memória, enquanto a tela do código está aberta,
    // para entrar sozinho se a pessoa confirmar pelo link (no navegador, no computador…).
    let pendente = null; // { email, senha, tipo: "signup" | "recovery" }
    let tentativaEm = 0;

    function getClient() {
        if (client) return client;
        if (!config?.enabled || !config.supabaseUrl || !config.publishableKey || !window.supabase?.createClient) return null;
        client = window.supabase.createClient(config.supabaseUrl, config.publishableKey, {
            auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
        });
        return client;
    }

    // ---------- mensagens ----------
    function msg(text, erro = false, id = "acessoMsg") {
        const node = el(id);
        if (!node) return;
        node.hidden = !text;
        node.textContent = text || "";
        node.dataset.erro = String(erro);
    }
    function legivel(error) {
        const m = String(error?.message || "").toLowerCase();
        if (error?.code === "otp_invalid") return "Código errado. Confira e tente de novo.";
        // O Supabase usa a mesma mensagem para código vencido e código errado.
        if (error?.code === "otp_expired" || m.includes("token has expired") || (m.includes("invalid") && (m.includes("token") || m.includes("otp")))) return "Esse código venceu ou não confere. Confira ou toque em Reenviar código.";
        if (m.includes("email not confirmed")) return "Falta confirmar seu e-mail com o código que enviamos.";
        if (m.includes("invalid login credentials")) return "E-mail ou senha não conferem.";
        if (m.includes("rate limit") || m.includes("too many") || error?.status === 429) return "Muitas tentativas. Espere um pouco e tente de novo.";
        if (m.includes("password") && (m.includes("weak") || m.includes("least"))) return "Essa senha é fraca. Use pelo menos 8 caracteres, com letras e números.";
        if (m.includes("network") || m.includes("fetch")) return "Sem conexão agora. Confira a internet e tente de novo.";
        return "Não foi possível agora. Confira os dados e tente de novo.";
    }
    function ocupado(flag) {
        busy = flag;
        for (const id of ["acessoEnviar", "acessoEsqueci", "acessoTroca", "confirmeEnviar", "confirmeJaConfirmei"]) { if (el(id)) el(id).disabled = flag; }
        el("acessoEnviar")?.setAttribute("aria-busy", String(flag));
    }

    // ---------- telas: entrar / criar / confirme ----------
    function mostrarModo(novo) {
        el("acessoEscolha").hidden = true;
        el("acessoConta").hidden = false;
        modo = novo;
        const criar = novo === "criar";
        if (criar) cadastroInicio ??= Date.now();
        el("acessoConta").dataset.modo = novo;
        el("acessoTitulo").textContent = criar ? "Criar sua conta" : "Entrar na sua conta";
        el("acessoSub").textContent = criar ? "É grátis e leva menos de um minuto." : "Use o e-mail e a senha que você cadastrou.";
        el("acessoEnviar").textContent = criar ? "Criar conta" : "Entrar";
        el("acessoSenha").autocomplete = criar ? "new-password" : "current-password";
        el("acessoSenha").placeholder = criar ? "Crie uma senha" : "Sua senha";
        el("acessoSenha").closest(".campo").querySelector("span").textContent = criar ? "Crie uma senha" : "Senha";
        el("acessoDica").hidden = !criar;
        pintarRegra();
        el("acessoTermosLinha").hidden = !criar;
        el("acessoEsqueci").hidden = criar;
        el("acessoTrocaTx").textContent = criar ? "Já tem conta?" : "Ainda não tem conta?";
        el("acessoTroca").textContent = criar ? "Entrar" : "Criar conta";
        msg("");
    }
    // Regra da senha ao vivo no "criar conta": mostra quanto falta para 8 caracteres.
    function pintarRegra() {
        const falta = Math.max(0, 8 - el("acessoSenha").value.length);
        el("acessoDica").dataset.ok = String(falta === 0);
        el("acessoDicaTx").textContent = falta ? "Pelo menos 8 caracteres" + (el("acessoSenha").value ? " (falta" + (falta > 1 ? "m " : " ") + falta + ")" : "") : "Pelo menos 8 caracteres";
    }
    // "Abrir meu e-mail": só para provedores com caixa de entrada na web conhecida (no celular abre o app deles).
    const CAIXAS = { "gmail.com": "https://mail.google.com/mail/u/0/#inbox", "googlemail.com": "https://mail.google.com/mail/u/0/#inbox",
        "outlook.com": "https://outlook.live.com/mail/", "hotmail.com": "https://outlook.live.com/mail/", "live.com": "https://outlook.live.com/mail/",
        "yahoo.com": "https://mail.yahoo.com/", "yahoo.com.br": "https://mail.yahoo.com/", "icloud.com": "https://www.icloud.com/mail", "uol.com.br": "https://email.uol.com.br/", "bol.com.br": "https://email.bol.uol.com.br/" };
    // Tela do código: "signup" confirma a conta; "recovery" cria uma senha nova. Tudo dentro do app.
    function mostrarConfirme(email, tipo = "signup", senha = null) {
        pendente = { email, senha: tipo === "signup" ? senha : null, tipo };
        tentativaEm = 0;
        const recuperar = tipo === "recovery";
        el("acessoConta").hidden = true;
        el("acessoConfirme").hidden = false;
        el("acessoConfirme").dataset.tipo = tipo;
        el("confirmeTitulo").textContent = recuperar ? "Crie uma senha nova" : "Digite o código";
        const negrito = document.createElement("b");
        negrito.id = "confirmeEmail";
        negrito.textContent = email;
        el("confirmeTexto").replaceChildren(
            recuperar ? "Se esse e-mail tiver conta, mandamos um código para " : "Mandamos um código de 6 números para ",
            negrito,
            recuperar ? ". Digite o código e a senha nova." : ". Digite aqui para ativar sua conta.");
        el("confirmeCodigo").value = "";
        el("confirmeSenha").value = "";
        el("confirmeSenha").type = "password";
        pintarOlho("confirmeSenha", "confirmeOlho");
        el("confirmeSenhaNova").hidden = !recuperar;
        el("confirmeEnviar").textContent = recuperar ? "Salvar e entrar" : "Confirmar";
        el("confirmeJaConfirmei").hidden = recuperar || !senha;
        const caixa = CAIXAS[String(email).split("@")[1]?.toLowerCase()];
        el("confirmeAbrir").hidden = !caixa;
        if (caixa) el("confirmeAbrir").href = caixa;
        msg("", false, "confirmeMsg");
        esfriar(60);
        el("confirmeCodigo").focus({ preventScroll: true });
    }
    function sairDoConfirme() {
        pendente = null;
        el("confirmeCodigo").value = "";
        el("confirmeSenha").value = "";
        el("acessoConfirme").hidden = true;
        el("acessoConta").hidden = false;
    }
    function voltarDoConfirme() {
        const tipo = pendente?.tipo;
        sairDoConfirme();
        mostrarModo(tipo === "recovery" ? "entrar" : "criar");
        el("acessoEmail").focus();
    }
    function esfriar(segundos) {
        clearInterval(cooldownTimer);
        cooldown = segundos;
        const botao = el("confirmeReenviar");
        const pintar = () => {
            botao.disabled = cooldown > 0;
            botao.textContent = cooldown > 0 ? "Reenviar em " + Math.floor(cooldown / 60) + ":" + String(cooldown % 60).padStart(2, "0") : "Reenviar código";
        };
        pintar();
        cooldownTimer = setInterval(() => { cooldown -= 1; pintar(); if (cooldown <= 0) clearInterval(cooldownTimer); }, 1000);
    }
    // Volta a tela de entrada ao estado inicial (depois de sair da conta).
    function reiniciar() {
        sairDoConfirme();
        el("acessoConta").hidden = true;
        el("acessoEscolha").hidden = false;
        el("acessoSenha").value = "";
        el("acessoSenha").type = "password";
        pintarOlho();
        msg("");
    }

    function pintarOlho(campoId = "acessoSenha", botaoId = "acessoOlho") {
        const visivel = el(campoId).type === "text";
        const botao = el(botaoId);
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
        use.setAttribute("href", visivel ? "#i-olho-off" : "#i-olho");
        svg.append(use);
        botao.replaceChildren(svg);
        botao.setAttribute("aria-label", visivel ? "Ocultar senha" : "Mostrar senha");
        botao.setAttribute("aria-pressed", String(visivel));
    }

    const avisarSessao = () => document.dispatchEvent(new CustomEvent("tc:sessao"));
    const emailValido = valor => /^\S+@\S+\.\S+$/.test(valor);

    // ---------- e-mail e senha ----------
    async function enviar(event) {
        event.preventDefault();
        if (busy) return;
        const c = getClient();
        if (!c) { msg("O login não está disponível agora. Recarregue a página.", true); return; }
        const email = el("acessoEmail").value.trim();
        const senha = el("acessoSenha").value;
        if (!emailValido(email)) { msg("Confira o e-mail. Parece que falta alguma coisa.", true); el("acessoEmail").focus(); return; }
        if (modo === "entrar") {
            if (!senha) { msg("Digite a sua senha.", true); el("acessoSenha").focus(); return; }
            ocupado(true);
            msg("Entrando…");
            try {
                const { error } = await c.auth.signInWithPassword({ email, password: senha });
                if (error) throw error;
                el("acessoSenha").value = "";
                msg("");
                avisarSessao();
            } catch (error) {
                if (String(error?.message || "").toLowerCase().includes("email not confirmed")) {
                    el("acessoSenha").value = "";
                    msg("");
                    const { error: falha } = await c.auth.resend({ type: "signup", email, options: { emailRedirectTo: APP_URL } });
                    mostrarConfirme(email, "signup", senha);
                    msg(falha ? legivel(falha) : "Sua conta ainda não foi confirmada. Mandamos um código novo.", !!falha, "confirmeMsg");
                    return;
                }
                msg(legivel(error), true);
            } finally {
                ocupado(false);
            }
            return;
        }
        if (senha.length < 8) { msg("A senha precisa ter pelo menos 8 caracteres.", true); el("acessoSenha").focus(); return; }
        if (senha.length > 128) { msg("A senha pode ter até 128 caracteres.", true); return; }
        if (!el("acessoTermos").checked) { msg("Para criar a conta, aceite os Termos e a Privacidade.", true); return; }
        ocupado(true);
        msg("Criando sua conta…");
        try {
            // Sem "role": quem escolhe o perfil é a pessoa, na próxima tela.
            const { data, error } = await c.auth.signUp({
                email, password: senha,
                options: { emailRedirectTo: APP_URL, data: { registration_contract: "app-v1", journey_started_ms: cadastroInicio ?? Date.now() } },
            });
            if (error) throw error;
            el("acessoSenha").value = "";
            msg("");
            if (data?.session) avisarSessao(); // confirmação por e-mail desligada no projeto: já entra
            else mostrarConfirme(email, "signup", senha);
        } catch (error) {
            msg(legivel(error), true);
        } finally {
            ocupado(false);
        }
    }

    async function esqueci() {
        if (busy) return;
        const c = getClient();
        const email = el("acessoEmail").value.trim();
        if (!c) return;
        if (!emailValido(email)) { msg("Escreva seu e-mail acima e toque de novo em “Esqueci minha senha”.", true); el("acessoEmail").focus(); return; }
        ocupado(true);
        try {
            const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: config.recoveryUrl });
            if (error) throw error;
            msg("");
            mostrarConfirme(email, "recovery");
        } catch (error) {
            msg(legivel(error), true);
        } finally {
            ocupado(false);
        }
    }

    async function reenviar() {
        const c = getClient();
        if (!c || cooldown > 0 || !pendente) return;
        try {
            const { error } = pendente.tipo === "recovery"
                ? await c.auth.resetPasswordForEmail(pendente.email, { redirectTo: config.recoveryUrl })
                : await c.auth.resend({ type: "signup", email: pendente.email, options: { emailRedirectTo: APP_URL } });
            if (error) throw error;
            msg("Pronto, mandamos outro código.", false, "confirmeMsg");
            el("confirmeCodigo").value = "";
            esfriar(60);
        } catch (error) {
            msg(legivel(error), true, "confirmeMsg");
        }
    }

    // ---------- código do e-mail ----------
    const soDigitos = valor => String(valor || "").replace(/\D/g, "");
    async function confirmarCodigo(event) {
        event?.preventDefault();
        if (busy || !pendente) return;
        const c = getClient();
        if (!c) { msg("O login não está disponível agora. Recarregue a página.", true, "confirmeMsg"); return; }
        const token = soDigitos(el("confirmeCodigo").value);
        if (token.length < 6) { msg("Digite os 6 números do código.", true, "confirmeMsg"); el("confirmeCodigo").focus(); return; }
        const recuperar = pendente.tipo === "recovery";
        const senhaNova = el("confirmeSenha").value;
        if (recuperar && senhaNova.length < 8) { msg("A senha nova precisa ter pelo menos 8 caracteres.", true, "confirmeMsg"); el("confirmeSenha").focus(); return; }
        if (recuperar && senhaNova.length > 128) { msg("A senha pode ter até 128 caracteres.", true, "confirmeMsg"); return; }
        ocupado(true);
        msg("Conferindo…", false, "confirmeMsg");
        try {
            const { error } = await c.auth.verifyOtp({ email: pendente.email, token, type: recuperar ? "recovery" : "signup" });
            if (error) throw error;
            if (recuperar) {
                const { error: falha } = await c.auth.updateUser({ password: senhaNova });
                if (falha) throw falha;
            }
            sairDoConfirme();
            msg("");
            avisarSessao();
        } catch (error) {
            msg(legivel(error), true, "confirmeMsg");
            el("confirmeCodigo").select();
        } finally {
            ocupado(false);
        }
    }
    // Confirmou pelo link em outro lugar (navegador, computador): entra com o e-mail e a senha que ficaram na memória.
    async function tentarEntrarPendente(manual) {
        if (busy || !pendente?.senha || pendente.tipo !== "signup") return;
        if (!manual) {
            if (Date.now() - tentativaEm < 10000) return; // sem insistir: o login tem limite de tentativas
            tentativaEm = Date.now();
        }
        const c = getClient();
        if (!c) return;
        if (manual) { ocupado(true); msg("Conferindo…", false, "confirmeMsg"); }
        try {
            const { error } = await c.auth.signInWithPassword({ email: pendente.email, password: pendente.senha });
            if (error) throw error;
            sairDoConfirme();
            avisarSessao();
        } catch (error) {
            if (!manual) return;
            const naoConfirmado = String(error?.message || "").toLowerCase().includes("email not confirmed");
            msg(naoConfirmado ? "Ainda não aparece como confirmado. Digite o código ou toque no link do e-mail." : legivel(error), true, "confirmeMsg");
        } finally {
            if (manual) ocupado(false);
        }
    }

    // ---------- Google ----------
    // O verificador PKCE fica num cliente à parte, só neste navegador, para não misturar com os links de e-mail.
    function clienteGoogle() {
        googleClient ??= window.supabase.createClient(config.supabaseUrl, config.publishableKey, {
            auth: { flowType: "pkce", storage: sessionStorage, storageKey: GOOGLE_STORE, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
        });
        return googleClient;
    }
    function limparGoogle() {
        try { sessionStorage.removeItem(GOOGLE_PENDING); sessionStorage.removeItem(GOOGLE_STORE); sessionStorage.removeItem(GOOGLE_STARTED); } catch { /* sem armazenamento */ }
    }
    async function entrarComGoogle() {
        if (busy || !getClient()) return;
        ocupado(true);
        msg("Abrindo o Google…");
        const inicio = cadastroInicio ?? Date.now();
        try {
            const resposta = await fetch(config.supabaseUrl + "/auth/v1/settings", { headers: { apikey: config.publishableKey }, cache: "no-store" });
            if (!resposta.ok) throw new Error();
            const ajustes = await resposta.json();
            if (ajustes.external?.google !== true) {
                msg("O login com Google ainda não está disponível. Use e-mail e senha.", true);
                ocupado(false);
                return;
            }
            const { data, error } = await clienteGoogle().auth.signInWithOAuth({
                provider: "google",
                options: { redirectTo: APP_URL, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
            });
            if (error || !data?.url) throw new Error();
            sessionStorage.setItem(GOOGLE_PENDING, "1");
            sessionStorage.setItem(GOOGLE_STARTED, String(inicio));
            location.assign(data.url);
        } catch {
            limparGoogle();
            msg(GOOGLE_ERRO, true);
            ocupado(false);
        }
    }

    // ---------- retorno dos links ----------
    // Confirmação de e-mail (tokens no #) e Google (?code=). Devolve um aviso para a tela de entrada, ou null.
    async function consumirLink() {
        const c = getClient();
        if (!c) return null;
        const query = new URLSearchParams(location.search);
        const frag = new URLSearchParams(location.hash.replace(/^#\/?/, ""));
        const erro = query.get("error") || frag.get("error");
        const codigos = query.getAll("code");
        const acesso = frag.get("access_token");
        const renovacao = frag.get("refresh_token");
        if (!erro && !codigos.length && !acesso) return null;
        history.replaceState(null, "", location.pathname);

        if (acesso && renovacao) {
            const { error } = await c.auth.setSession({ access_token: acesso, refresh_token: renovacao });
            return error ? LINK_VENCIDO : null;
        }
        const pendente = (() => { try { return sessionStorage.getItem(GOOGLE_PENDING); } catch { return null; } })();
        const inicioGoogle = (() => { try { return Number(sessionStorage.getItem(GOOGLE_STARTED)); } catch { return 0; } })();
        try { sessionStorage.removeItem(GOOGLE_PENDING); } catch { /* ignora */ }
        if (erro === "access_denied" && pendente) { limparGoogle(); return "Login com o Google cancelado. Você pode tentar de novo."; }
        if (erro || !pendente || codigos.length !== 1 || !codigos[0]) { limparGoogle(); return pendente ? GOOGLE_ERRO : LINK_VENCIDO; }
        try {
            const flowId = query.get("sb_flow_id");
            const { data, error } = await clienteGoogle().auth.exchangeCodeForSession(codigos[0], flowId ? { flowId } : undefined);
            const sessao = data?.session;
            if (error || !sessao?.access_token || !sessao.refresh_token) throw new Error();
            const { error: falha } = await c.auth.setSession({ access_token: sessao.access_token, refresh_token: sessao.refresh_token });
            if (falha) throw new Error();
            if (inicioGoogle > 0 && inicioGoogle <= Date.now()) {
                Promise.resolve(c.rpc("app_journey_observe", {
                    p_event: "signup_started", p_started_at: new Date(inicioGoogle).toISOString(),
                })).catch(() => {});
            }
            return null;
        } catch {
            return GOOGLE_ERRO;
        } finally {
            limparGoogle();
        }
    }

    // ---------- ligações ----------
    el("acessoPrimeiraVez").addEventListener("click", () => {
        mostrarModo("criar");
        el("acessoEmail").focus();
    });
    el("acessoJaTemConta").addEventListener("click", () => {
        mostrarModo("entrar");
        el("acessoEmail").focus();
    });
    el("acessoForm").addEventListener("submit", enviar);
    el("acessoTroca").addEventListener("click", () => mostrarModo(modo === "entrar" ? "criar" : "entrar"));
    el("acessoSenha").addEventListener("input", pintarRegra);
    // Voltar (no topo): do formulário para a escolha inicial; da confirmação do e-mail para o "criar conta".
    el("acessoVoltar").addEventListener("click", () => {
        if (!el("acessoConfirme").hidden) { voltarDoConfirme(); return; }
        if (busy) return;
        el("acessoConta").hidden = true;
        el("acessoEscolha").hidden = false;
        msg("");
    });
    el("acessoEsqueci").addEventListener("click", esqueci);
    el("acessoGoogle").addEventListener("click", entrarComGoogle);
    el("confirmeReenviar").addEventListener("click", reenviar);
    el("confirmeForm").addEventListener("submit", confirmarCodigo);
    el("confirmeCodigo").addEventListener("input", () => {
        const campo = el("confirmeCodigo");
        const limpo = soDigitos(campo.value).slice(0, 10);
        if (campo.value !== limpo) campo.value = limpo;
        // Conta nova: com os 6 números, confirma sozinho. Senha nova: espera a pessoa escrever a senha.
        if (limpo.length === 6 && pendente?.tipo === "signup") el("confirmeForm").requestSubmit();
    });
    el("confirmeJaConfirmei").addEventListener("click", () => tentarEntrarPendente(true));
    el("confirmeOlho").addEventListener("click", () => {
        const campo = el("confirmeSenha");
        campo.type = campo.type === "password" ? "text" : "password";
        pintarOlho("confirmeSenha", "confirmeOlho");
        campo.focus({ preventScroll: true });
    });
    // Voltou para o app (depois de abrir o e-mail): se a conta já foi confirmada pelo link, entra sozinho.
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && !el("acessoConfirme").hidden) tentarEntrarPendente(false);
    });
    el("confirmeVoltar").addEventListener("click", voltarDoConfirme);
    el("acessoOlho").addEventListener("click", () => {
        const campo = el("acessoSenha");
        campo.type = campo.type === "password" ? "text" : "password";
        pintarOlho("acessoSenha", "acessoOlho");
        campo.focus({ preventScroll: true });
    });
    pintarOlho();
    // Voltar para a página (botão voltar do navegador) com o Google "travado": solta o botão.
    addEventListener("pageshow", event => {
        if (event.persisted && busy) { limparGoogle(); ocupado(false); msg("Você pode tentar entrar com o Google de novo."); }
    });
    // ?perfil=apoio (link da página da Rede de Apoio) já abre em "criar conta".
    if (new URLSearchParams(location.search).get("modo") === "criar" || new URLSearchParams(location.search).get("perfil")) mostrarModo("criar");

    // Registro de uso (RPC app_track): etapas do cadastro, instalação do app, busca na Rede de Apoio. Nunca atrapalha o app.
    const PEND = "tc_track_pend";
    const guardados = () => { try { return JSON.parse(localStorage.getItem(PEND) || "[]"); } catch { return []; } };
    const salvar = lista => { try { localStorage.setItem(PEND, JSON.stringify(lista.slice(-5))); } catch { /* sem armazenamento */ } };
    async function enviarEvento(kind, meta) {
        try { const { error } = await getClient().rpc("app_track", { p_kind: kind, p_meta: meta }); return !error; } catch { return false; }
    }
    window.TCTrack = async (kind, meta = {}, { guardar = false } = {}) => {
        const ok = await enviarEvento(kind, meta);
        if (!ok && guardar) salvar([...guardados(), { kind, meta }]);
        return ok;
    };
    window.TCTrack.flush = async () => {
        const lista = guardados();
        if (!lista.length) return;
        salvar([]);
        for (const e of lista) if (!(await enviarEvento(e.kind, e.meta))) salvar([...guardados(), e]);
    };
    window.addEventListener("tc:pwa-event", ev => {
        const d = ev.detail ?? {};
        const plataforma = d.platform === "android" || d.platform === "ios" ? d.platform : "desktop";
        if (d.event === "app_installed") window.TCTrack("pwa_install", { platform: plataforma }, { guardar: true });
        else if (d.event === "standalone_open") window.TCTrack("pwa_open", { platform: plataforma });
    });

    window.TCEntrar = {
        client: getClient,
        consumirLink,
        aviso: texto => {
            if (!el("acessoEscolha").hidden) mostrarModo("entrar");
            msg(texto, true);
        },
        reiniciar,
        appUrl: APP_URL,
    };
})();
