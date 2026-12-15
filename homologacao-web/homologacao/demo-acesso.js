(() => {
    const data = window.tachegandoDemoData;
    const presenceWindow = 60_000;
    const sessionLifetime = 30 * 24 * 60 * 60_000; // 30 dias: o app de teste não pede entrada a cada abertura
    const empty = () => ({ profiles: {}, sessions: {} });

    function blocked(state, account) {
        return state.profiles[account.id]?.suspended === true;
    }

    // Histórico por conta (últimos 20 eventos): entrada, saída, suspensão e reativação.
    function log(state, accountId, tipo, text) {
        const profile = state.profiles[accountId] ??= {};
        profile.log = [{ at: Date.now(), tipo, text }, ...(profile.log ?? [])].slice(0, 20);
    }

    function current(state, token, now) {
        const session = state.sessions[token];
        return session && session.startedAt + sessionLifetime > now ? session : null;
    }

    async function signIn(account, token) {
        const now = Date.now();
        return data.update("access", empty(), state => {
            if (blocked(state, account)) return false;
            for (const token of Object.keys(state.sessions)) {
                if (!current(state, token, now)) delete state.sessions[token];
            }
            const profile = state.profiles[account.id] ??= {};
            profile.lastLogin = now;
            log(state, account.id, "entrada", "Entrou no app");
            state.sessions[token] = { accountId: account.id, startedAt: now, seenAt: now };
            return true;
        });
    }

    async function accountId(token) {
        if (!token) return null;
        const state = await data.read("access", empty());
        const id = current(state, token, Date.now())?.accountId;
        return id && !state.profiles[id]?.suspended ? id : null;
    }

    async function heartbeat(token) {
        const now = Date.now();
        return data.update("access", empty(), state => {
            const session = current(state, token, now);
            if (!session || state.profiles[session.accountId]?.suspended) return false;
            session.seenAt = now;
            return true;
        });
    }

    function signOut(token) {
        return data.update("access", empty(), state => {
            const session = state.sessions[token];
            if (session) log(state, session.accountId, "saida", "Saiu do app");
            delete state.sessions[token];
        });
    }

    async function profiles(token, accounts) {
        const state = await data.read("access", empty());
        const now = Date.now();
        const actor = accounts.find(account => account.id === current(state, token, now)?.accountId);
        if (actor?.role !== "admin") throw Error("Acesso restrito ao Super Admin.");
        return accounts.map(({ id, name, email, role }) => {
            const open = Object.values(state.sessions).filter(session =>
                session.accountId === id && session.startedAt + sessionLifetime > now &&
                session.seenAt + presenceWindow > now);
            return {
                id, name, email, role,
                onlineSince: open.length ? Math.min(...open.map(session => session.startedAt)) : null,
                lastLogin: state.profiles[id]?.lastLogin ?? null,
                suspended: state.profiles[id]?.suspended === true,
                reason: state.profiles[id]?.reason ?? "",
                history: state.profiles[id]?.log ?? [],
            };
        });
    }

    function setVendorAccess(token, accounts, id, suspended, reason) {
        return data.update("access", empty(), state => {
            const actor = accounts.find(account => account.id === current(state, token, Date.now())?.accountId);
            if (actor?.role !== "admin") {
                throw Error("Acesso restrito ao Super Admin.");
            }
            const vendor = accounts.find(account => account.id === id);
            if (vendor?.role !== "vendor") throw Error("Selecione um perfil de vendedor.");
            const profile = state.profiles[vendor.id] ??= {};
            profile.suspended = suspended;
            profile.reason = suspended ? reason : "";
            log(state, vendor.id, suspended ? "suspensao" : "reativacao",
                (suspended ? "Acesso suspenso por " : "Acesso reativado por ") + actor.name + (suspended && reason ? ". Motivo: " + reason : ""));
            if (suspended) {
                for (const [token, session] of Object.entries(state.sessions)) {
                    if (session.accountId === vendor.id) delete state.sessions[token];
                }
            }
        });
    }

    window.tachegandoDemoAccess = { signIn, accountId, heartbeat, signOut, profiles, setVendorAccess };
})();
