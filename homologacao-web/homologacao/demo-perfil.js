/* Perfil editável do vendedor (nome e foto) no modo de teste, salvo no navegador (IndexedDB).
 * Mesmo contrato que o perfil real terá no Supabase: get / save / watch. */
(() => {
    const data = window.tachegandoDemoData;
    const channel = new BroadcastChannel("tachegando-homologacao-perfil");
    const keyFor = id => "perfil:" + id;
    const tipos = ["image/jpeg", "image/png", "image/webp"];

    const get = async id => ({ name: "", photo: "", ...(await data.read(keyFor(id), {})) });

    async function save(id, { name, photo }) {
        const clean = String(name ?? "").trim().replace(/\s+/g, " ");
        if (!clean || clean.length > 60) throw Error("Informe um nome com até 60 caracteres.");
        if (photo && !/^data:image\/(webp|jpeg|png);base64,/.test(photo)) throw Error("Foto inválida.");
        const profile = { name: clean, photo: photo || "" };
        // O armazém grava o próprio objeto recebido: muda no lugar, não devolve outro.
        await data.update(keyFor(id), {}, value => { Object.assign(value, profile); });
        channel.postMessage({ id });
        return profile;
    }

    // Foto quadrada 256 px (recorte central), WebP, devolvida como data URL.
    async function preparePhoto(file) {
        if (!tipos.includes(file.type)) throw Error("Escolha uma foto em JPEG, PNG ou WebP.");
        let bitmap;
        try {
            bitmap = await createImageBitmap(file);
            const side = Math.min(bitmap.width, bitmap.height);
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 256;
            canvas.getContext("2d").drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.85));
            if (!blob) throw Error();
            return await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(Error());
                reader.readAsDataURL(blob);
            });
        } catch {
            throw Error("Não foi possível abrir a foto.");
        } finally {
            bitmap?.close();
        }
    }

    // Foto de reserva (iniciais sobre a cor da marca), usada quando não há foto enviada.
    const cores = [["#BB4938", "#F0B34F"], ["#173F3C", "#F0B34F"], ["#A33D2E", "#FFF7EF"], ["#2F7D5B", "#F6EBDD"]];
    function fallbackAvatar(name, seed = name) {
        const words = String(name).split(/\s+/).filter(word => word && !/^d[aeo]s?$/i.test(word));
        const initials = (words.slice(0, 2).map(word => word[0]).join("") || "?").toUpperCase();
        let hash = 0;
        for (const char of String(seed)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
        const [fundo, destaque] = cores[hash % cores.length];
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="' + fundo + '"/>' +
            '<circle cx="104" cy="22" r="40" fill="' + destaque + '" opacity=".85"/>' +
            '<text x="64" y="80" font-family="Baloo 2, Nunito Sans, sans-serif" font-size="52" font-weight="800" text-anchor="middle" fill="#FFF7EF">' + initials + '</text></svg>';
        return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
    }

    function watch(listener) {
        channel.addEventListener("message", listener);
        return () => channel.removeEventListener("message", listener);
    }

    window.tachegandoPerfil = { get, save, preparePhoto, fallbackAvatar, watch };
})();
