(() => {
    const el = id => document.getElementById(id);
    const timeZone = "America/Sao_Paulo";
    const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
    const date = new Intl.DateTimeFormat("pt-BR", { timeZone, dateStyle: "short", timeStyle: "short" });
    const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const dayKey = value => day.formatToParts(value).filter(part => part.type !== "literal").map(part => part.value).join("-");
    const money = cents => currency.format(cents / 100);

    function demoSales(userId, id, cents) {
        const key = "tc_vendas_teste:" + userId;
        const history = JSON.parse(localStorage.getItem(key) || "[]");
        if (id && !history.some(item => item.id === id)) {
            history.unshift({ id, cents, at: new Date().toISOString() });
            localStorage.setItem(key, JSON.stringify(history));
        }
        const today = dayKey(new Date());
        const monday = new Date(today + "T00:00:00Z");
        monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
        const weekStart = monday.toISOString().slice(0, 10);
        const periods = { day: { count: 0, cents: 0 }, week: { count: 0, cents: 0 } };
        for (const item of history) {
            const sold = dayKey(new Date(item.at));
            for (const period of [sold === today && periods.day, sold >= weekStart && sold <= today && periods.week]) {
                if (period) { period.count++; period.cents += item.cents; }
            }
        }
        return { ...periods, recent: history.slice(0, 12) };
    }

    function start(client, userId) {
        const events = new AbortController();
        const options = { signal: events.signal };
        const form = el("saleForm");
        const amount = el("saleAmount");
        const errorText = el("saleError");
        const submit = form.querySelector("button[type=submit]");
        const saleButtons = [el("saleNew"), el("saleOnRoute")];
        const status = el("salesStatus");
        const retry = el("salesRetry");
        const recent = el("salesRecent");
        let saleId, ready = false, busy = false, operation = 0;

        async function request(id = null, cents = null) {
            if (!client) return demoSales(userId, id, cents);
            const { data, error } = await client.rpc("app_vendor_sales", { p_sale_id: id, p_amount_cents: cents });
            if (error) throw error;
            return data;
        }
        function setReady(value) {
            ready = value;
            saleButtons.forEach(button => { button.disabled = !value; });
        }
        function render(data) {
            for (const [label, period] of [["Day", data.day], ["Week", data.week]]) {
                el("sales" + label + "Total").textContent = money(period.cents);
                el("sales" + label + "Count").textContent = period.count + (period.count === 1 ? " venda" : " vendas");
            }
            el("salesSummary").hidden = false;
            recent.replaceChildren(...data.recent.map(item => {
                const row = document.createElement("li");
                const when = document.createElement("time");
                const value = document.createElement("b");
                row.className = "linha";
                when.className = "linha-tx";
                when.dateTime = item.at;
                when.textContent = date.format(new Date(item.at));
                value.textContent = money(item.cents);
                row.append(when, value);
                return row;
            }));
            el("salesRecentTitle").hidden = recent.hidden = !data.recent.length;
            status.textContent = data.recent.length ? "" : "Você ainda não registrou vendas.";
            retry.hidden = true;
            setReady(true);
        }
        async function refresh() {
            if (busy) return;
            const current = ++operation;
            if (!ready) status.textContent = "Carregando vendas…";
            try {
                const data = await request();
                if (!events.signal.aborted && current === operation) render(data);
            } catch (error) {
                if (events.signal.aborted || current !== operation) return;
                status.textContent = error.code === "PGRST202" ? "As vendas ainda não estão disponíveis nesta conta." : "Não foi possível carregar as vendas.";
                retry.hidden = false;
            }
        }
        function open() {
            if (!ready || busy) return;
            if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return; }
            if (!saleId) {
                form.reset();
                errorText.hidden = true;
                saleId = crypto.randomUUID();
            }
            window.appShell.sheet.open("vendor-sale", "Registrar venda");
        }
        async function save(event) {
            event.preventDefault();
            if (!saleId || busy) return;
            if (window.TCAssinaturaUi?.bloqueado()) { window.appShell.sheet.close("vendor-sale"); window.TCAssinaturaUi.aviso(); return; }
            const raw = amount.value.trim();
            const cents = Math.round(Number(raw.replace(",", ".")) * 100);
            if (!/^\d{1,7}(?:[,.]\d{1,2})?$/.test(raw) || cents < 1 || cents > 100_000_000) {
                errorText.textContent = "Informe um valor entre R$ 0,01 e R$ 1.000.000,00.";
                errorText.hidden = false;
                return;
            }
            busy = true;
            ++operation;
            errorText.hidden = true;
            amount.readOnly = submit.disabled = true;
            setReady(false);
            try {
                const data = await request(saleId, cents);
                if (events.signal.aborted) return;
                saleId = null;
                form.reset();
                render(data);
                window.appShell.sheet.close("vendor-sale");
                window.appShell.toast("Venda registrada.");
            } catch {
                if (events.signal.aborted) return;
                errorText.textContent = "Não foi possível confirmar a venda. Tente salvar novamente.";
                errorText.hidden = false;
            } finally {
                if (!events.signal.aborted) {
                    busy = false;
                    submit.disabled = false;
                    setReady(true);
                }
            }
        }

        form.reset();
        errorText.hidden = true;
        amount.readOnly = false;
        setReady(false);
        el("salesSummary").hidden = retry.hidden = recent.hidden = el("salesRecentTitle").hidden = true;
        recent.replaceChildren();
        saleButtons.forEach(button => button.addEventListener("click", open, options));
        form.addEventListener("submit", save, options);
        retry.addEventListener("click", refresh, options);
        addEventListener("hashchange", () => { if (location.hash === "#/vendas") void refresh(); }, options);
        const timer = setInterval(() => {
            if (document.visibilityState === "visible" && location.hash === "#/vendas") void refresh();
        }, 60_000);
        void refresh();
        return () => {
            events.abort();
            clearInterval(timer);
            form.reset();
            amount.readOnly = submit.disabled = false;
        };
    }

    window.TCVendas = { start };
})();
