(() => {
    const el = id => document.getElementById(id);
    const api = window.tachegandoTestApi;
    const roleNames = { vendor: "Vendedor", consumer: "Cliente", admin: "Super Admin" };
    const clock = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

    function elapsed(start) {
        const seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
        if (seconds < 60) return seconds + " s";
        const minutes = Math.floor(seconds / 60);
        if (minutes < 60) return minutes + " min";
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return hours + " h " + (minutes % 60) + " min";
        return Math.floor(hours / 24) + " d " + (hours % 24) + " h";
    }

    function connect(session) {
        const token = session.access_token;
        const events = new AbortController();
        const form = el("accessForm");
        const body = el("adminProfiles");
        let selected;
        let busy = false;
        let closed = false;
        let version = 0;
        const listen = (node, event, callback) => node.addEventListener(event, callback, { signal: events.signal });
        const status = (text = "", error = false) => {
            el("adminStatus").textContent = text;
            el("adminStatus").dataset.erro = String(error);
            el("adminStatus").hidden = !text;
        };

        function cell(value, secondary = "", className = "") {
            const td = document.createElement("td");
            td.className = className;
            const primary = document.createElement("strong");
            primary.textContent = value;
            td.append(primary);
            if (secondary) {
                const note = document.createElement("small");
                note.textContent = secondary;
                td.append(note);
            }
            return td;
        }

        function closeForm() {
            selected = null;
            form.hidden = true;
            form.reset();
        }
        async function changeAccess(profile, suspended, reason = "") {
            if (busy) return;
            busy = true;
            form.setAttribute("aria-busy", "true");
            status();
            try {
                await api.setVendorAccess(token, profile.id, suspended, reason);
                if (closed) return;
                closeForm();
                status(suspended ? "Acesso suspenso." : "Acesso reativado.");
            } catch (error) {
                if (!closed) status(error.message, true);
            } finally {
                busy = false;
                form.setAttribute("aria-busy", "false");
                if (!closed) refresh();
            }
        }
        function row(profile) {
            const tr = document.createElement("tr");
            const action = document.createElement("td");
            if (profile.role === "vendor") {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "btn sm " + (profile.suspended ? "az" : "or");
                button.textContent = profile.suspended ? "Reativar acesso" : "Suspender acesso";
                button.dataset.profileId = profile.id;
                button.disabled = busy;
                listen(button, "click", () => {
                    if (profile.suspended) changeAccess(profile, false);
                    else {
                        selected = profile;
                        el("accessTitle").textContent = "Suspender acesso de " + profile.name;
                        form.hidden = false;
                        el("accessReason").focus();
                    }
                });
                action.append(button);
            } else action.textContent = "—";
            tr.append(
                cell(profile.name, roleNames[profile.role] + " · " + profile.email),
                profile.onlineSince ? cell("Conectado", "Há " + elapsed(profile.onlineSince), "online") : cell("Offline"),
                profile.lastLogin ? cell("Há " + elapsed(profile.lastLogin), clock.format(profile.lastLogin)) : cell("Ainda não entrou"),
                profile.suspended ? cell("Suspenso", profile.reason, "suspenso") : cell("Ativo"),
                action
            );
            return tr;
        }
        async function refresh() {
            const request = ++version;
            try {
                const profiles = await api.listProfiles(token);
                if (!closed && request === version) {
                    const focusId = body.contains(document.activeElement) ? document.activeElement.dataset.profileId : null;
                    body.replaceChildren(...profiles.map(row));
                    if (focusId) {
                        [...body.querySelectorAll("button[data-profile-id]")]
                            .find(button => button.dataset.profileId === focusId)?.focus({ preventScroll: true });
                    }
                }
            } catch (error) {
                if (!closed && request === version) status(error.message, true);
            }
        }

        el("perfis").hidden = false;
        listen(form, "submit", event => {
            event.preventDefault();
            if (selected) changeAccess(selected, true, el("accessReason").value.trim());
        });
        listen(el("accessCancel"), "click", closeForm);
        const interval = setInterval(refresh, 3_000);
        const unwatch = api.watchAccess(refresh);
        refresh();
        return () => {
            closed = true;
            clearInterval(interval);
            unwatch();
            events.abort();
            body.replaceChildren();
            closeForm();
            status();
            el("perfis").hidden = true;
        };
    }

    window.tachegandoAdminUi = { connect };
})();
