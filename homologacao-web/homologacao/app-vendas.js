(() => {
    const el = id => document.getElementById(id);
    const { formatar: money, centavos, entrada } = window.TCMoeda;
    const timeZone = "America/Sao_Paulo";
    const date = new Intl.DateTimeFormat("pt-BR", { timeZone, dateStyle: "short", timeStyle: "short" });
    const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const dayKey = value => day.formatToParts(value).filter(part => part.type !== "literal").map(part => part.value).join("-");
    const limit = 100_000_000;
    const maxBalance = 99_999_999_999;

    function demoTotals({ sales, adjustments }) {
        const today = dayKey(new Date());
        const monday = new Date(today + "T00:00:00Z");
        monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
        const weekStart = monday.toISOString().slice(0, 10);
        const totals = (after, items, dateOf) => items.filter(item => dateOf(item) >= after && dateOf(item) <= today);
        const period = after => {
            const sold = totals(after, sales, item => dayKey(new Date(item.at)));
            const cents = sold.reduce((sum, item) => sum + item.cents, 0);
            const adj = totals(after, adjustments, item => item.day).reduce((sum, item) => sum + item.delta, 0);
            return { count: sold.length, cents, balance: cents + adj };
        };
        return { today, day: period(today), week: period(weekStart), recent: sales.slice(0, 12),
            adjustments: adjustments.filter(item => item.day === today).slice(0, 12) };
    }

    async function demoRequest(userId, listProducts, action, args) {
        const key = "vendas:" + userId;
        const legacy = JSON.parse(localStorage.getItem("tc_vendas_teste:" + userId) || "[]");
        const initial = { sales: legacy, adjustments: [] };
        const database = window.tachegandoDemoData;
        if (action === "summary") return demoTotals(await database.read(key, initial));
        const products = action === "sell" ? await listProducts() : [];
        return database.update(key, initial, state => {
            if (action === "sell" && !state.sales.some(row => row.id === args.id)) {
                const product = products.find(item => item.id === args.product);
                if (!product || product.cents !== args.unit_cents) throw Object.assign(Error("O produto ou preço mudou."), { code: "TC001" });
                state.sales.unshift({ id: args.id, cents: product.cents * args.quantity, quantity: args.quantity,
                    product: product.name, at: new Date().toISOString() });
            } else if (action === "adjust" && !state.adjustments.some(row => row.id === args.id)) {
                const current = demoTotals(state);
                if (current.today !== args.day || current.day.balance !== args.previous_balance) {
                    throw Object.assign(Error("O saldo do dia mudou."), { code: "TC002" });
                }
                state.adjustments.unshift({ id: args.id, day: current.today, delta: args.balance - current.day.balance,
                    reason: args.reason, at: new Date().toISOString() });
            }
            return demoTotals(state);
        });
    }

    function start(client, userId, listProducts) {
        const events = new AbortController();
        const options = { signal: events.signal };
        const form = el("saleForm");
        const adjustment = el("saleAdjustmentForm");
        const selection = el("saleProduct");
        const quantity = el("saleQuantity");
        const amount = el("saleAdjustmentAmount");
        const reason = el("saleAdjustmentNote");
        const saveSale = form.querySelector("button[type=submit]");
        const saveAdjust = adjustment.querySelector("button[type=submit]");
        const saleButtons = [el("saleNew"), el("saleOnRoute")];
        const actionButtons = [...saleButtons, el("saleAdjust")];
        const status = el("salesStatus");
        const retry = el("salesRetry");
        const productsLink = el("saleGoProducts");
        const shell = window.appShell;
        let summary, catalog = [], busy = false, operation = 0, catalogRequest = 0, sale, edit;

        async function request(action = "summary", args = {}) {
            if (!client) return demoRequest(userId, listProducts, action, args);
            const { data, error } = await client.rpc("app_vendor_sales", { p_action: action, p_data: args });
            if (error) throw error;
            return data;
        }
        function setReady() {
            actionButtons.forEach(button => { button.disabled = !summary || busy; });
        }
        function message(id, text = "") {
            const node = el(id);
            node.textContent = text;
            node.hidden = !text;
        }
        function list(id, rows) {
            const node = el(id);
            node.replaceChildren(...rows.map(({ label, at, cents }) => {
                const row = document.createElement("li");
                const title = document.createElement("div");
                const when = document.createElement("time");
                const value = document.createElement("b");
                row.className = "linha";
                title.className = "linha-tx";
                title.textContent = label || date.format(new Date(at));
                if (label) {
                    when.className = "vendas-data";
                    when.dateTime = at;
                    when.textContent = date.format(new Date(at));
                    title.append(when);
                }
                value.textContent = money(cents);
                row.append(title, value);
                return row;
            }));
            node.hidden = el(id + "Title").hidden = !rows.length;
        }
        function render(data) {
            summary = data;
            for (const [label, period] of [["Day", data.day], ["Week", data.week]]) {
                el("sales" + label + "Total").textContent = money(period.cents);
                el("sales" + label + "Count").textContent = period.count + (period.count === 1 ? " venda" : " vendas");
                el("sales" + label + "Balance").textContent = "Saldo após ajustes " + money(period.balance);
            }
            el("salesSummary").hidden = false;
            list("salesRecent", data.recent.map(item => ({
                label: item.product ? item.quantity + " × " + item.product : "", at: item.at, cents: item.cents,
            })));
            list("salesAdjustments", data.adjustments.map(item => ({ label: item.reason, at: item.at, cents: item.delta })));
            status.textContent = data.recent.length ? "" : "Nenhuma venda registrada ainda.";
            retry.hidden = true;
            setReady();
        }
        async function refresh() {
            if (busy) return;
            const current = ++operation;
            if (!summary) status.textContent = "Carregando vendas…";
            try {
                const data = await request();
                if (!events.signal.aborted && current === operation) render(data);
            } catch (error) {
                if (events.signal.aborted || current !== operation) return;
                status.textContent = error.code === "PGRST202" ? "As vendas ainda não estão disponíveis nesta conta." : "Não foi possível carregar as vendas.";
                retry.hidden = false;
            }
        }
        function saleTotal() {
            const product = catalog.find(item => item.id === selection.value);
            const units = quantity.valueAsNumber;
            const valid = product && Number.isInteger(units) && units > 0 && units <= 999;
            const total = valid ? product.cents * units : 0;
            el("saleTotal").textContent = total > limit ? "O total supera o limite por venda de " + money(limit) + "."
                : valid ? "Total da venda " + money(total) : "";
            saveSale.disabled = busy || (!sale?.pending && (!valid || total > limit));
            return valid && total <= limit ? { product: product.id, quantity: units, unit_cents: product.cents } : null;
        }
        async function loadProducts() {
            const current = ++catalogRequest;
            const selected = selection.value;
            catalog = [];
            selection.replaceChildren(new Option("Carregando produtos…", ""));
            selection.disabled = true;
            productsLink.hidden = true;
            saleTotal();
            try {
                const products = await listProducts();
                if (events.signal.aborted || current !== catalogRequest) return;
                catalog = products.filter(item => item.cents > 0);
                selection.replaceChildren(new Option("Selecione o produto", ""),
                    ...catalog.map(item => new Option(item.name + " · " + money(item.cents), item.id)));
                if (catalog.some(item => item.id === selected)) selection.value = selected;
                else if (catalog.length === 1) selection.value = catalog[0].id;
                selection.disabled = !catalog.length;
                productsLink.hidden = Boolean(catalog.length);
                if (!catalog.length) message("saleError", "Cadastre o preço de um produto para registrar uma venda.");
                saleTotal();
            } catch {
                if (events.signal.aborted || current !== catalogRequest) return;
                selection.replaceChildren(new Option("Produtos indisponíveis", ""));
                message("saleError", "Não foi possível carregar os produtos. Feche e abra a venda novamente.");
            }
        }
        function allowed() {
            if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return false; }
            return Boolean(summary && !busy);
        }
        function openSale() {
            if (!allowed()) return;
            if (!sale) {
                form.reset();
                sale = { id: crypto.randomUUID() };
                message("saleError");
                void loadProducts();
            }
            shell.sheet.open("vendor-sale", "Registrar venda");
        }
        function openAdjustment() {
            if (!allowed()) return;
            if (!edit) {
                adjustment.reset();
                edit = { id: crypto.randomUUID(), day: summary.today, previous_balance: summary.day.balance };
                amount.value = entrada(summary.day.balance);
                el("saleAdjustmentGross").textContent = "Faturamento de hoje " + money(summary.day.cents);
                message("saleAdjustmentError");
            }
            shell.sheet.open("vendor-sale-adjustment", "Ajustar saldo de hoje");
        }
        function lock(value) {
            busy = value;
            setReady();
            selection.disabled = value || Boolean(sale?.pending) || !catalog.length;
            quantity.readOnly = value || Boolean(sale?.pending);
            amount.readOnly = reason.readOnly = value || Boolean(edit?.pending);
            saveAdjust.disabled = value;
            saleTotal();
        }
        async function write(action, args, pane, statusId, success) {
            lock(true);
            ++operation;
            message(statusId);
            try {
                const data = await request(action, args);
                if (events.signal.aborted) return;
                if (action === "sell") sale = null;
                else edit = null;
                render(data);
                shell.sheet.close(pane);
                shell.toast(success);
            } catch (error) {
                if (events.signal.aborted) return;
                if (action === "sell" && error.code === "TC001") {
                    sale.pending = null;
                    message(statusId, "O preço ou o produto mudou. Confira a lista e confirme novamente.");
                    void loadProducts();
                } else if (action === "adjust" && error.code === "TC002") {
                    edit = null;
                    shell.sheet.close(pane);
                    shell.toast("O saldo mudou. Confira o resumo e abra o ajuste novamente.", true);
                } else if (error.code === "22023") {
                    if (action === "sell") sale.pending = null;
                    else edit.pending = null;
                    message(statusId, "Confira os dados e tente salvar novamente.");
                } else {
                    message(statusId, "Ainda não foi possível confirmar. Toque em salvar novamente para repetir o mesmo envio.");
                }
            } finally {
                if (!events.signal.aborted) {
                    lock(false);
                    if (action === "adjust" && !edit) void refresh();
                }
            }
        }
        form.addEventListener("submit", event => {
            event.preventDefault();
            if (!sale || !allowed()) return;
            const details = saleTotal();
            if (!sale.pending && details) sale.pending = { id: sale.id, ...details };
            if (sale.pending) void write("sell", sale.pending, "vendor-sale", "saleError", "Venda registrada.");
        }, options);
        adjustment.addEventListener("submit", event => {
            event.preventDefault();
            if (!edit || !allowed()) return;
            if (!edit.pending) {
                const balance = centavos(amount.value);
                const note = reason.value.trim();
                if (balance === null || Math.abs(balance) > maxBalance || !note) {
                    message("saleAdjustmentError", "Informe um saldo válido e escreva uma justificativa.");
                    return;
                }
                if (balance === edit.previous_balance) {
                    message("saleAdjustmentError", "Informe um saldo diferente do atual.");
                    return;
                }
                edit.pending = { ...edit, balance, reason: note };
            }
            void write("adjust", edit.pending, "vendor-sale-adjustment", "saleAdjustmentError", "Ajuste salvo.");
        }, options);
        document.addEventListener("app:sheetclose", ({ detail: { pane } }) => {
            if (busy) return;
            if (pane === "vendor-sale" && !sale?.pending) { sale = null; ++catalogRequest; }
            if (pane === "vendor-sale-adjustment" && !edit?.pending) edit = null;
        }, options);
        for (const field of [selection, quantity]) field.addEventListener("input", saleTotal, options);
        productsLink.addEventListener("click", () => {
            shell.sheet.close("vendor-sale");
            shell.sheet.afterClose(() => shell.go("produtos"));
        }, options);
        saleButtons.forEach(button => button.addEventListener("click", openSale, options));
        el("saleAdjust").addEventListener("click", openAdjustment, options);
        retry.addEventListener("click", refresh, options);
        addEventListener("hashchange", () => { if (location.hash === "#/vendas") void refresh(); }, options);
        const timer = setInterval(() => {
            if (document.visibilityState === "visible" && location.hash === "#/vendas") void refresh();
        }, 60_000);

        setReady();
        el("salesSummary").hidden = retry.hidden = true;
        list("salesRecent", []);
        list("salesAdjustments", []);
        void refresh();
        return () => {
            events.abort();
            clearInterval(timer);
            form.reset();
            adjustment.reset();
            lock(false);
        };
    }

    window.TCVendas = { start };
})();
