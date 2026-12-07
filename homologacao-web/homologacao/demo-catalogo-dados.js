(() => {
    const data = window.tachegandoDemoData;
    const photoLimit = 5;
    const keyFor = ownerId => "catalog:" + ownerId;

    function list(ownerId, defaults) {
        return data.read(keyFor(ownerId), defaults);
    }

    function save(ownerId, defaults, input) {
        const name = input.name?.trim();
        const { cents, stock, photos } = input;
        if (!name || name.length > 120) throw Error("Informe um nome com até 120 caracteres.");
        if (!Number.isSafeInteger(cents) || cents < 0) throw Error("Informe um preço válido.");
        if (!Number.isSafeInteger(stock) || stock < 0) throw Error("Informe uma quantidade inteira a partir de zero.");
        if (!Array.isArray(photos) || photos.length > photoLimit ||
            photos.some(photo => !(photo instanceof Blob) || !["image/jpeg", "image/png", "image/webp"].includes(photo.type))) {
            throw Error("Escolha até 5 fotos em JPEG, PNG ou WebP.");
        }
        return data.update(keyFor(ownerId), defaults, products => {
            const index = products.findIndex(product => product.id === input.id);
            if (input.id && (index < 0 || products[index].revision !== input.revision)) {
                throw Error("Este produto mudou em outra janela. Atualize a lista antes de editar.");
            }
            const product = {
                id: input.id || crypto.randomUUID(),
                name, cents, stock, photos,
                revision: (products[index]?.revision ?? 0) + 1,
            };
            if (index < 0) products.push(product);
            else products[index] = product;
            return product;
        });
    }

    function remove(ownerId, defaults, id, revision) {
        return data.update(keyFor(ownerId), defaults, products => {
            const index = products.findIndex(product => product.id === id);
            if (index < 0) return;
            if (products[index].revision !== revision) throw Error("Este produto mudou. Atualize a lista.");
            products.splice(index, 1);
        });
    }

    window.tachegandoDemoCatalog = { photoLimit, list, save, remove };
})();
