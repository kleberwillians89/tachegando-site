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

    // Foto de reserva do vendedor: a cabana da marca sobre uma cor por nome (mesmo avatar do app).
    const fallbackAvatar = name => window.appShell.avatarFallback(name, "vendor");

    function watch(listener) {
        channel.addEventListener("message", listener);
        return () => channel.removeEventListener("message", listener);
    }

    window.tachegandoPerfil = { get, save, preparePhoto, fotoTipo: "image/webp", fallbackAvatar, watch };
})();
