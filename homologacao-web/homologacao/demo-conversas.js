/* Conversas entre cliente e vendedor no modo de teste: uma conversa por par (vendedor, cliente),
 * com histórico salvo no navegador (IndexedDB). Mesmo contrato que o Supabase terá:
 * listar / abrir / enviar / marcarLida / compartilhar / watch. */
(() => {
    const data = window.tachegandoDemoData;
    const channel = new BroadcastChannel("tachegando-homologacao-conversas");
    const KEY = "conversas";
    const limite = 200;
    const tiposValidos = ["call", "on-way", "text"];
    const vazio = () => ({ conversas: [] });

    const listar = async () => (await data.read(KEY, vazio())).conversas;

    async function abrir(vendedor, cliente) {
        const conversa = await data.update(KEY, vazio(), estado => {
            let atual = estado.conversas.find(item => item.vendorId === vendedor.id && item.clientId === cliente.id);
            if (!atual) {
                atual = {
                    id: crypto.randomUUID(), vendorId: vendedor.id, vendorName: vendedor.name,
                    clientId: cliente.id, clientName: cliente.name,
                    mensagens: [], lidas: { vendor: 0, consumer: 0 }, share: null,
                };
                estado.conversas.push(atual);
            }
            atual.vendorName = vendedor.name;
            atual.clientName = cliente.name;
            return atual;
        });
        channel.postMessage({ id: conversa.id });
        return conversa;
    }

    async function enviar(id, autor, tipo, texto, requestId) {
        const limpo = String(texto ?? "").trim();
        if (!limpo || limpo.length > 280 || !tiposValidos.includes(tipo)) throw Error("Mensagem inválida.");
        if (tipo === "call" && autor !== "consumer") throw Error("Só o cliente chama.");
        if (tipo === "on-way" && autor !== "vendor") throw Error("Só o vendedor avisa que está chegando.");
        const entrada = { id: crypto.randomUUID(), at: Date.now(), author: autor, kind: tipo, text: limpo, requestId };
        await data.update(KEY, vazio(), estado => {
            const conversa = estado.conversas.find(item => item.id === id);
            if (!conversa) throw Error("Conversa não encontrada.");
            conversa.mensagens.push(entrada);
            if (conversa.mensagens.length > limite) conversa.mensagens.splice(0, conversa.mensagens.length - limite);
            conversa.lidas[autor] = entrada.at;
        });
        channel.postMessage({ id });
        return entrada;
    }

    async function marcarLida(id, papel) {
        let mudou = false;
        await data.update(KEY, vazio(), estado => {
            const conversa = estado.conversas.find(item => item.id === id);
            const ultima = conversa?.mensagens.at(-1)?.at ?? 0;
            if (conversa && conversa.lidas[papel] < ultima) { conversa.lidas[papel] = ultima; mudou = true; }
        });
        if (mudou) channel.postMessage({ id });
    }

    async function atendimento(id, action, role) {
        const chamada = estado => estado.conversas.flatMap(item => item.mensagens).find(entry => entry.id === id && entry.kind === "call");
        if (action === "status") {
            const call = chamada(await data.read(KEY, vazio()));
            return call ? (call.atendimento ?? {}) : null;
        }
        const state = await data.update(KEY, vazio(), estado => {
            const call = chamada(estado);
            if (!call) throw Error("Solicitação indisponível.");
            const item = call.atendimento ??= {};
            if (action === "arrange" && role === "vendor") item.arrangedAt ??= new Date().toISOString();
            else if (action === "receive" && role === "consumer" && item.arrangedAt) item.receivedAt ??= new Date().toISOString();
            else throw Error("Ação indisponível.");
            return item;
        });
        channel.postMessage({ requestId: id });
        return state;
    }

    // Localização compartilhada do cliente com o vendedor daquela conversa (valor null encerra).
    async function compartilhar(id, valor) {
        await data.update(KEY, vazio(), estado => {
            const conversa = estado.conversas.find(item => item.id === id);
            if (!conversa) throw Error("Conversa não encontrada.");
            conversa.share = valor;
        });
        channel.postMessage({ id });
    }

    // Não lidas para o papel: mensagens do outro lado depois da última leitura.
    const naoLidas = (conversa, papel) =>
        conversa.mensagens.filter(item => item.author !== papel && item.at > conversa.lidas[papel]).length;

    function watch(listener) {
        channel.addEventListener("message", listener);
        return () => channel.removeEventListener("message", listener);
    }

    window.tachegandoConversas = { listar, abrir, enviar, marcarLida, compartilhar, naoLidas, watch, atendimento };
})();
