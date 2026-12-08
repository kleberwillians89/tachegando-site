/* Tá Chegando · tema do app: Automático (segue o aparelho), Claro ou Escuro.
 * Carrega no <head>, antes do CSS, para a tela não piscar. Escreve data-theme="light|dark" em <html>. */
(() => {
    const KEY = "tc_tema";
    const MODOS = ["auto", "light", "dark"];
    const aparelho = matchMedia("(prefers-color-scheme: dark)");
    const ler = () => {
        try { const valor = localStorage.getItem(KEY); return MODOS.includes(valor) ? valor : "auto"; }
        catch { return "auto"; }
    };
    function aplicar() {
        const modo = ler();
        const escuro = modo === "dark" || (modo === "auto" && aparelho.matches);
        const raiz = document.documentElement;
        raiz.dataset.theme = escuro ? "dark" : "light";
        raiz.dataset.temaModo = modo;
        document.dispatchEvent(new CustomEvent("tc:tema", { detail: { modo, escuro } }));
    }
    aparelho.addEventListener?.("change", () => { if (ler() === "auto") aplicar(); });
    window.TCTema = {
        get modo() { return ler(); },
        get escuro() { return document.documentElement.dataset.theme === "dark"; },
        definir(modo) {
            if (!MODOS.includes(modo)) return;
            try { localStorage.setItem(KEY, modo); } catch { /* sem armazenamento: vale só nesta visita */ }
            aplicar();
        },
    };
    aplicar();
})();

// Carregamento do app: spinner nos primeiros 3 s; se demorar mais, troca pelo esqueleto das telas.
// (Fica aqui porque este arquivo carrega no <head>, antes de qualquer outro script do app.)
setTimeout(() => document.getElementById("boot")?.setAttribute("data-lento", ""), 3000);
