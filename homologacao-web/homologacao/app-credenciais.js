(() => {
    const el = id => document.getElementById(id);

    function start(client, account) {
        const section = el("profileCredentials");
        section.hidden = !client;
        if (!client) return;
        const events = new AbortController();
        const { signal } = events;
        const inputCode = el("accountPasswordCode");
        let busy = false;

        function show(status, message) {
            status.textContent = message;
            status.hidden = !message;
        }

        function open(kind, title) {
            if (busy) return;
            const mode = kind === "email" ? "Email" : "Password";
            el("account" + mode + "Form").reset();
            show(el("account" + mode + "Status"), "");
            if (kind === "password") {
                inputCode.disabled = inputCode.closest("label").hidden = true;
            }
            window.appShell.sheet.open("account-" + kind, title);
        }

        async function submit(event, kind) {
            event.preventDefault();
            if (busy || signal.aborted) return;
            const isEmail = kind === "email";
            const status = el(isEmail ? "accountEmailStatus" : "accountPasswordStatus");
            const email = el("accountNewEmail").value.trim().toLowerCase();
            const password = el("accountNewPassword").value;
            if (isEmail && email === account.email?.toLowerCase()) {
                show(status, "Informe um e-mail diferente do atual.");
                return;
            }
            if (!isEmail && password !== el("accountConfirmPassword").value) {
                show(status, "As duas senhas precisam ser iguais.");
                return;
            }

            const form = event.currentTarget;
            const button = form.querySelector("button[type=submit]");
            const fields = [...form.querySelectorAll("input")];
            busy = button.disabled = true;
            fields.forEach(field => { field.readOnly = true; });
            show(status, "Salvando…");
            try {
                const attributes = isEmail ? { email } : { password };
                if (!isEmail && !inputCode.disabled) attributes.nonce = inputCode.value.trim();
                const { data, error } = await client.auth.updateUser(attributes, isEmail
                    ? { emailRedirectTo: location.origin + "/app/" } : undefined);
                if (signal.aborted) return;
                if (!isEmail && error?.code === "reauthentication_needed") {
                    const result = await client.auth.reauthenticate();
                    if (signal.aborted) return;
                    if (result.error) throw result.error;
                    inputCode.disabled = inputCode.closest("label").hidden = false;
                    inputCode.required = true;
                    show(status, "Digite o código enviado ao seu e-mail e salve novamente.");
                    return;
                }
                if (error) throw error;
                if (isEmail && data.user?.email !== email) {
                    show(status, "Solicitação enviada. Confira as instruções de confirmação nas caixas de entrada.");
                    return;
                }
                if (isEmail) {
                    account.email = email;
                    el("profileEmail").textContent = email; if (el("sbEmail")) el("sbEmail").textContent = email;
                }
                window.appShell.sheet.close("account-" + kind);
                window.appShell.toast(isEmail ? "E-mail atualizado." : "Senha atualizada.");
            } catch (error) {
                if (signal.aborted) return;
                const messages = {
                    email_exists: "Este e-mail já está em uso.",
                    weak_password: "Escolha uma senha mais forte.",
                    same_password: "Escolha uma senha diferente da atual.",
                    reauthentication_not_valid: "Confira o código enviado ao seu e-mail.",
                    over_email_send_rate_limit: "Aguarde alguns minutos e tente novamente.",
                };
                show(status, messages[error.code] || "Não foi possível atualizar os dados. Tente novamente.");
            } finally {
                if (!signal.aborted) {
                    busy = button.disabled = false;
                    fields.forEach(field => { field.readOnly = false; });
                }
            }
        }

        el("profileChangeEmail").addEventListener("click", () => open("email", "Alterar e-mail"), { signal });
        el("profileChangePassword").addEventListener("click", () => open("password", "Alterar senha"), { signal });
        el("accountEmailForm").addEventListener("submit", event => void submit(event, "email"), { signal });
        el("accountPasswordForm").addEventListener("submit", event => void submit(event, "password"), { signal });
        document.addEventListener("app:sheetclose", ({ detail }) => {
            if (detail.pane === "account-email") el("accountEmailForm").reset();
            if (detail.pane === "account-password") el("accountPasswordForm").reset();
        }, { signal });
        return () => {
            events.abort();
            section.hidden = true;
            for (const id of ["accountEmailForm", "accountPasswordForm"]) {
                const form = el(id);
                form.reset();
                form.querySelector("button[type=submit]").disabled = false;
                form.querySelectorAll("input").forEach(field => { field.readOnly = false; });
            }
        };
    }

    window.TCCredenciais = { start };
})();
