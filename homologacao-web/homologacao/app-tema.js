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
// No computador, se a última conta aberta foi a do Super Admin, o esqueleto já tem a forma do painel (menu lateral).
try {
    const raiz = document.documentElement;
    if (matchMedia("(min-width: 768px)").matches && localStorage.getItem("tc_papel") === "admin") {
        raiz.setAttribute("data-boot-desk", "");
        if (localStorage.getItem("tc_admin_sidebar") === "min" || matchMedia("(max-width: 1099px)").matches) raiz.setAttribute("data-boot-min", "");
    }
} catch { /* sem armazenamento: esqueleto padrão */ }
