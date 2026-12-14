(() => {
    const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
    function centavos(value) {
        const raw = value.trim();
        if (!/^-?(?:\d+(?:[,.]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/.test(raw)) return null;
        const normalized = raw.includes(",") ? raw.replaceAll(".", "").replace(",", ".") : raw;
        const [whole, fraction = ""] = normalized.replace(/^-/, "").split(".");
        const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
        return Number.isSafeInteger(cents) ? cents * (raw.startsWith("-") ? -1 : 1) : null;
    }

    window.TCMoeda = {
        centavos,
        formatar: cents => moeda.format(cents / 100),
        entrada: cents => (cents / 100).toFixed(2).replace(".", ","),
    };
})();
