(() => {
    const api = window.tachegandoTestApi;
    const demoAccountOnly = async () => ({
        data: null, error: new Error("Abra o painel e selecione um dos perfis de demonstração."),
    });

    window.supabase = { createClient };

    function createClient() {
        let userSession = null;
        return {
            isDemo: true,
            auth: {
                signInWithPassword: demoAccountOnly,
                async getUser() {
                    return { data: { user: userSession?.user ?? null }, error: null };
                },
                async getSession() {
                    return { data: { session: userSession }, error: null };
                },
                async signOut() {
                    if (userSession) await api.signOut(userSession.access_token);
                    userSession = null;
                    api.clearProfile();
                    return { error: null };
                },
                onAuthStateChange() {},
                signUp: demoAccountOnly,
                resetPasswordForEmail: demoAccountOnly,
                resend: demoAccountOnly,
                verifyOtp: demoAccountOnly,
                updateUser: demoAccountOnly,
                signInWithOAuth: demoAccountOnly,
                exchangeCodeForSession: demoAccountOnly,
                setSession: demoAccountOnly,
            },
            async rpc(name) {
                if (name === "get_my_account_profile" && userSession) {
                    const { id, user_metadata: profile } = userSession.user;
                    return { data: { ...profile, user_id: id }, error: null };
                }
                if (name === "complete_my_profile" && userSession?.user.user_metadata.role === "consumer") {
                    return { data: null, error: null };
                }
                return demoAccountOnly();
            },
        };
    }
})();
