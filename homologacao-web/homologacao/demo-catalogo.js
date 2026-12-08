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
        const shell = window.appShell;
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
            node.dataset.erro = String(error);
            node.textContent = text;
            node.hidden = !text || !text.endsWith("…");
            if (text && !text.endsWith("…")) shell.toast(text, error);
        }
        function setBusy(value) {
            busy = value;
            el("productSave").disabled = value;
            fileInput.disabled = value;
            form.setAttribute("aria-busy", String(value));
        }
        function photoImage(blob, label, urls, className = "") {
            const image = document.createElement("img");
            image.alt = label;
            if (className) image.className = className;
            image.src = URL.createObjectURL(blob);
            urls.push(image.src);
            return image;
        }
        function placeholder(className) {
            const box = document.createElement("span");
            box.className = className;
            box.append(shell.icon("i-foto"));
            return box;
        }
        function iconButton(label, iconId, action) {
            const node = document.createElement("button");
            node.type = "button";
            node.className = "icone-btn";
            node.setAttribute("aria-label", label);
            node.append(shell.icon(iconId));
            listen(node, "click", action);
            return node;
        }
        function renderPhotos() {
            revoke(previewUrls);
            previewUrls = [];
            el("productThumbs").replaceChildren(...photos.map((photo, index) => {
                const figure = document.createElement("figure");
                figure.append(photoImage(photo, "Foto " + (index + 1) + " do produto", previewUrls));
                const remove = document.createElement("button");
                remove.type = "button";
                remove.setAttribute("aria-label", "Retirar foto " + (index + 1));
                remove.append(shell.icon("i-fechar"));
                listen(remove, "click", () => {
                    if (busy) return;
                    photos.splice(index, 1);
                    renderPhotos();
                });
                figure.append(remove);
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
            status();
            if (open) shell.sheet.open("product", product ? "Editar produto" : "Novo produto");
            else shell.sheet.close("product");
        }

        function emptyState(title, text) {
            const box = document.createElement("div");
            box.className = "vazio";
            const ico = document.createElement("span");
            ico.className = "vazio-ico";
            ico.append(shell.icon("i-caixa"));
            const strong = document.createElement("b");
            strong.textContent = title;
            const p = document.createElement("p");
            p.textContent = text;
            box.append(ico, strong, p);
            return box;
        }

        async function adjustStock(product, delta) {
            const stock = Math.max(0, product.stock + delta);
            if (stock === product.stock) return;
            try {
                await api.saveProduct(token, {
                    id: product.id, revision: product.revision, name: product.name,
                    cents: product.cents, stock, photos: product.photos,
                });
                if (!closed) changed();
            } catch (error) {
                if (!closed) { status(error.message, true); refresh(); }
            }
        }

        function sellerCard(product) {
            const card = document.createElement("article");
            card.className = "cartao col";
            const row = document.createElement("div");
            row.className = "produto-linha";
            row.append(product.photos.length
                ? photoImage(product.photos[0], product.name, listUrls, "produto-thumb")
                : placeholder("produto-thumb"));
            const body = document.createElement("div");
            body.className = "cartao-tx";
            const name = document.createElement("b");
            name.textContent = product.name;
            const price = document.createElement("span");
            price.className = "produto-preco";
            price.textContent = money.format(product.cents / 100);
            body.append(name, price);
            row.append(body);
            if (!product.stock) {
                const tag = document.createElement("span");
                tag.className = "selo erro";
                tag.textContent = "Esgotado";
                row.append(tag);
            }
            const footer = document.createElement("div");
            footer.className = "produto-rodape";
            const stepper = document.createElement("div");
            stepper.className = "estoque";
            stepper.setAttribute("role", "group");
            stepper.setAttribute("aria-label", "Estoque de " + product.name);
            const minus = document.createElement("button");
            minus.type = "button";
            minus.setAttribute("aria-label", "Diminuir estoque");
            minus.disabled = product.stock === 0;
            minus.append(shell.icon("i-menos"));
            listen(minus, "click", () => adjustStock(product, -1));
            const value = document.createElement("output");
            value.textContent = String(product.stock);
            const plus = document.createElement("button");
            plus.type = "button";
            plus.setAttribute("aria-label", "Aumentar estoque");
            plus.append(shell.icon("i-mais"));
            listen(plus, "click", () => adjustStock(product, 1));
            stepper.append(minus, value, plus);
            const actions = document.createElement("div");
            actions.className = "icones";
            const edit = iconButton("Editar " + product.name, "i-lapis", () => setEditor(product, true));
            const remove = iconButton("Excluir " + product.name, "i-lixo", async () => {
                const ok = await shell.confirm({
                    title: "Excluir produto?", text: "“" + product.name + "” sai do seu catálogo e deixa de aparecer para os clientes.", ok: "Excluir",
                });
                if (!ok || closed) return;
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
            actions.append(edit, remove);
            footer.append(stepper, actions);
            card.append(row, footer);
            return card;
        }

        function buyerCard(product) {
            const card = document.createElement("article");
            card.className = "produto-card";
            card.append(product.photos.length
                ? photoImage(product.photos[0], product.name, listUrls, "produto-thumb")
                : placeholder("produto-thumb"));
            const body = document.createElement("div");
            const name = document.createElement("b");
            name.textContent = product.name;
            const price = document.createElement("span");
            price.className = "produto-preco";
            price.textContent = money.format(product.cents / 100);
            const stock = document.createElement("small");
            stock.textContent = product.stock ? product.stock + " disponíveis" : "Esgotado";
            body.append(name, price, stock);
            card.append(body);
            return card;
        }

        function render(products) {
            revoke(listUrls);
            listUrls = [];
            if (!products.length) {
                list.replaceChildren(vendor
                    ? emptyState("Seu catálogo está vazio", "Toque em Produto para cadastrar o primeiro.")
                    : emptyState("Sem produtos ainda", "Este vendedor ainda não cadastrou produtos."));
                return;
            }
            list.replaceChildren(...products.map(vendor ? sellerCard : buyerCard));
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

        if (vendor) {
            listen(el("productNew"), "click", () => setEditor(null, true));
            listen(el("productCancel"), "click", () => setEditor());
            listen(document, "app:sheetclose", event => {
                if (event.detail.pane === "product") { editorVersion++; editing = null; photos = []; }
            });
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
            shell.sheet.close("product");
            status();
        };
    }
    window.tachegandoCatalogUi = { connect };
})();
