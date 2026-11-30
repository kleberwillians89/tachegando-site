(() => {
    const el = id => document.getElementById(id);
    const api = window.tachegandoTestApi;
    const photoLimit = window.tachegandoDemoCatalog.photoLimit;
    const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

    function centsFrom(text) {
        const value = text.trim().replace(/^R\$\s*/, "");
        const number = /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(value) ? value.replaceAll(".", "") : value;
        if (!/^\d+(?:[,.]\d{1,2})?$/.test(number)) throw Error("Informe um preço como 12,50.");
        const [whole, fraction = ""] = number.split(/[,.]/);
        const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
        if (!Number.isSafeInteger(cents)) throw Error("Informe um preço válido.");
        return cents;
    }

    async function preparePhoto(file) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            throw Error("Escolha fotos em JPEG, PNG ou WebP.");
        }
        let bitmap;
        try {
            bitmap = await createImageBitmap(file);
            const canvas = document.createElement("canvas");
            const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const photo = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", .85));
            if (!photo) throw Error();
            return photo;
        } catch {
            throw Error("Não foi possível abrir uma das fotos.");
        } finally {
            bitmap?.close();
        }
    }

    function connect(session) {
        const vendor = session.user.user_metadata.role === "vendor";
        const token = session.access_token;
        const events = new AbortController();
        const channel = new BroadcastChannel("tachegando-homologacao-catalogo");
        const list = el(vendor ? "sellerProducts" : "buyerProducts");
        const form = el("productForm");
        const fileInput = el("productPhotos");
        let listUrls = [];
        let previewUrls = [];
        let editing = null;
        let photos = [];
        let editorVersion = 0;
        let listVersion = 0;
        let busy = false;
        let closed = false;

        const listen = (node, event, callback) => node.addEventListener(event, callback, { signal: events.signal });
        const revoke = urls => urls.forEach(url => URL.revokeObjectURL(url));
        function status(text = "", error = false) {
            const node = el("productStatus");
            node.textContent = text;
            node.dataset.erro = String(error);
            node.hidden = !text;
        }
        function setBusy(value) {
            busy = value;
            el("productSave").disabled = value;
            fileInput.disabled = value;
            form.setAttribute("aria-busy", String(value));
        }
        function photoImage(blob, label, urls) {
            const image = document.createElement("img");
            image.alt = label;
            image.src = URL.createObjectURL(blob);
            urls.push(image.src);
            return image;
        }
        function button(label, action) {
            const node = document.createElement("button");
            node.type = "button";
            node.className = "btn sm";
            node.textContent = label;
            listen(node, "click", action);
            return node;
        }
        function renderPhotos() {
            revoke(previewUrls);
            previewUrls = [];
            el("productThumbs").replaceChildren(...photos.map((photo, index) => {
                const figure = document.createElement("figure");
                figure.append(photoImage(photo, "Foto " + (index + 1) + " do produto", previewUrls));
                figure.append(button("Retirar foto " + (index + 1), () => {
                    if (busy) return;
                    photos.splice(index, 1);
                    renderPhotos();
                }));
                return figure;
            }));
        }
        function setEditor(product = null, open = false) {
            editorVersion++;
            setBusy(false);
            editing = product;
            photos = product ? [...product.photos] : [];
            form.reset();
            el("productFormTitle").textContent = product ? "Editar produto" : "Novo produto";
            if (product) {
                el("productName").value = product.name;
                el("productPrice").value = (product.cents / 100).toFixed(2).replace(".", ",");
                el("productStock").value = product.stock;
            }
            renderPhotos();
            form.hidden = !open;
            status();
            if (open) el("productName").focus();
        }

        function render(products) {
            revoke(listUrls);
            listUrls = [];
            if (!products.length) {
                list.textContent = vendor ? "Seu catálogo ainda está vazio." : "Ainda não há produtos no catálogo.";
                return;
            }
            list.replaceChildren(...products.map(product => {
                const card = document.createElement("article");
                card.className = "catalogo-item";
                const name = document.createElement("h3");
                name.textContent = product.name;
                const price = document.createElement("p");
                price.textContent = money.format(product.cents / 100);
                const stock = document.createElement("p");
                stock.textContent = product.stock ? "Quantidade em estoque: " + product.stock : "Esgotado";
                card.append(name, price, stock);
                if (product.photos.length) {
                    const gallery = document.createElement("div");
                    gallery.className = "catalogo-fotos";
                    gallery.append(...product.photos.map(photo => photoImage(photo, product.name, listUrls)));
                    card.append(gallery);
                }
                if (vendor) {
                    const actions = document.createElement("div");
                    actions.className = "acoes-mapa";
                    const edit = button("Editar", () => setEditor(product, true));
                    edit.setAttribute("aria-label", "Editar " + product.name);
                    const remove = button("Excluir", async () => {
                        if (!confirm("Excluir “" + product.name + "” do seu catálogo?")) return;
                        try {
                            await api.removeProduct(token, product.id, product.revision);
                            if (closed) return;
                            if (editing?.id === product.id) setEditor();
                            status("Produto excluído.");
                            changed();
                        } catch (error) {
                            if (!closed) status(error.message, true);
                        }
                    });
                    remove.setAttribute("aria-label", "Excluir " + product.name);
                    actions.append(edit, remove);
                    card.append(actions);
                }
                return card;
            }));
        }

        async function refresh() {
            const version = ++listVersion;
            try {
                const products = await api.listProducts(token);
                if (!closed && version === listVersion) render(products);
            } catch (error) {
                if (!closed && version === listVersion) list.textContent = error.message;
            }
        }
        function changed() {
            channel.postMessage("atualizar");
            refresh();
        }

        el("produtos").hidden = !vendor;
        el("productsNav").hidden = !vendor;
        el("productsShortcut").hidden = !vendor;
        if (vendor) {
            listen(el("productNew"), "click", () => setEditor(null, true));
            listen(el("productCancel"), "click", () => setEditor());
            listen(fileInput, "change", async () => {
                const files = Array.from(fileInput.files);
                fileInput.value = "";
                if (!files.length) return;
                if (photos.length + files.length > photoLimit) {
                    status("Escolha até 5 fotos por produto.", true);
                    return;
                }
                const version = editorVersion;
                setBusy(true);
                status("Preparando as fotos…");
                try {
                    const added = await Promise.all(files.map(preparePhoto));
                    if (closed || version !== editorVersion) return;
                    photos.push(...added);
                    renderPhotos();
                    status();
                } catch (error) {
                    if (!closed && version === editorVersion) status(error.message, true);
                } finally {
                    if (!closed && version === editorVersion) setBusy(false);
                }
            });
            listen(form, "submit", async event => {
                event.preventDefault();
                if (busy) return;
                try {
                    const version = editorVersion;
                    const input = {
                        id: editing?.id, revision: editing?.revision,
                        name: el("productName").value,
                        cents: centsFrom(el("productPrice").value),
                        stock: el("productStock").valueAsNumber, photos: [...photos],
                    };
                    setBusy(true);
                    await api.saveProduct(token, input);
                    if (closed) return;
                    if (version === editorVersion) {
                        setEditor();
                        status("Produto salvo.");
                    }
                    changed();
                } catch (error) {
                    if (!closed) status(error.message, true);
                } finally {
                    if (!closed) setBusy(false);
                }
            });
        }
        listen(channel, "message", refresh);
        refresh();
        return () => {
            closed = true;
            events.abort();
            channel.close();
            revoke(listUrls);
            revoke(previewUrls);
            list.replaceChildren();
            el("productThumbs").replaceChildren();
            form.hidden = true;
            status();
        };
    }
    window.tachegandoCatalogUi = { connect };
})();
