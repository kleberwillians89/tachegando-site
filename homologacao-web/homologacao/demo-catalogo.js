(() => {
    const el = id => document.getElementById(id);
    const photoLimit = window.tachegandoDemoCatalog.photoLimit;

    // backend: catálogo real (conta de verdade); sem ele, valem os produtos de teste do navegador.
    function connect(session, backend) {
        const api = backend ?? window.tachegandoTestApi;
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
        let viewUrls = [];
        let returnPane = null;
        let editing = null;
        let photos = [];
        let editorVersion = 0;
        let listVersion = 0;
        let busy = false;
        let closed = false;
        let viewing;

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
            // Foto de exemplo (caminho do app) ou foto enviada pelo vendedor (Blob).
            if (typeof blob === "string") image.src = blob;
            else {
                image.src = URL.createObjectURL(blob);
                urls.push(image.src);
            }
            return image;
        }
        function placeholder(className) {
            const box = document.createElement("span");
            box.className = className;
            box.append(shell.icon("i-foto"));
            return box;
        }
        // Miniatura que abre as fotos em tamanho grande (só quando o produto tem foto).
        function thumb(product) {
            if (!product.photos.length) return placeholder("produto-thumb");
            const button = document.createElement("button");
            button.type = "button";
            button.className = "foto-btn";
            button.setAttribute("aria-label", "Ver " + (product.photos.length > 1 ? "as " + product.photos.length + " fotos" : "a foto") + " de " + product.name);
            button.append(photoImage(product.photos[0], "", listUrls, "produto-thumb"));
            if (product.photos.length > 1) {
                const count = document.createElement("span");
                count.className = "foto-qtd";
                count.textContent = String(product.photos.length);
                button.append(count);
            }
            listen(button, "click", () => openPhotos(product));
            return button;
        }
        function openPhotos(product) {
            revoke(viewUrls);
            viewUrls = [];
            returnPane = shell.sheet.current === "vendor" ? "vendor" : null;
            const gallery = el("photoGallery");
            const dots = el("photoDots");
            const count = el("photoCount");
            count.hidden = product.photos.length < 2;
            gallery.replaceChildren(...product.photos.map((photo, index) =>
                photoImage(photo, product.name + ", foto " + (index + 1) + " de " + product.photos.length, viewUrls)));
            dots.replaceChildren(...product.photos.map(() => document.createElement("i")));
            dots.hidden = product.photos.length < 2;
            const mark = () => {
                const index = Math.round(gallery.scrollLeft / Math.max(1, gallery.clientWidth));
                [...dots.children].forEach((dot, i) => i === index ? dot.setAttribute("aria-current", "true") : dot.removeAttribute("aria-current"));
                count.textContent = "Foto " + (index + 1) + " de " + product.photos.length;
            };
            gallery.onscroll = mark;
            gallery.scrollLeft = 0;
            mark();
            el("photoBack").hidden = !returnPane;
            shell.sheet.open("photo", product.name);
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
                el("productPrice").value = product.cents > 0 ? window.TCMoeda.entrada(product.cents) : "";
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

        function sellerCard(product) {
            const card = document.createElement("article");
            card.className = "cartao";
            card.append(thumb(product));
            const body = document.createElement("div");
            body.className = "cartao-tx";
            const name = document.createElement("b");
            name.textContent = product.name;
            const info = document.createElement("small");
            info.textContent = product.cents > 0 ? window.TCMoeda.formatar(product.cents) : "Sem preço";
            body.append(name, info);
            const actions = document.createElement("div");
            actions.className = "icones";
            const edit = iconButton("Editar " + product.name, "i-lapis", () => { if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return; } setEditor(product, true); });
            const remove = iconButton("Excluir " + product.name, "i-lixo", async () => {
                if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return; }
                const ok = await shell.confirm({
                    title: "Excluir produto?", text: "“" + product.name + "” sai da sua ficha e deixa de aparecer para os clientes.", ok: "Excluir",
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
            card.append(body, actions);
            return card;
        }

        function buyerCard(product) {
            const card = document.createElement("article");
            card.className = "produto-card";
            card.append(thumb(product));
            const body = document.createElement("div");
            const name = document.createElement("b");
            name.textContent = product.name;
            body.append(name);
            card.append(body);
            return card;
        }

        function render(products) {
            list.removeAttribute("aria-busy");
            revoke(listUrls);
            listUrls = [];
            if (!products.length) {
                list.replaceChildren(vendor
                    ? emptyState("Você ainda não mostrou nada", "Toque em Produto para adicionar o primeiro, com nome e fotos.")
                    : emptyState("Sem produtos ainda", "Este vendedor ainda não cadastrou produtos."));
                return;
            }
            list.replaceChildren(...products.map(vendor ? sellerCard : buyerCard));
        }

        async function refresh() {
            const version = ++listVersion;
            try {
                const products = await api.listProducts(token, viewing);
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
            listen(el("productNew"), "click", () => { if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return; } setEditor(null, true); });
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
                    // Uma por vez: cada foto passa pelo ajuste (4:3, como o cartão do produto). Cancelar pula só aquela.
                    const added = [];
                    for (const file of files) {
                        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw Error("Escolha fotos em JPEG, PNG ou WebP.");
                        const ajustada = await window.TCRecorte.abrir(file, { forma: "retangular", aspecto: 4 / 3, lado: 960, tipo: "image/webp", saida: "blob" });
                        if (ajustada) added.push(ajustada);
                        if (closed || version !== editorVersion) return;
                    }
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
                if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return; }
                try {
                    const version = editorVersion;
                    const price = el("productPrice").value.trim();
                    const cents = price ? window.TCMoeda.centavos(price) : 0;
                    if (cents === null || (price && cents <= 0) || cents > 100_000_000) {
                        el("productPrice").focus();
                        throw Error("Informe um preço entre R$ 0,01 e R$ 1.000.000,00.");
                    }
                    const input = {
                        id: editing?.id, revision: editing?.revision,
                        name: el("productName").value, photos: [...photos], cents,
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
        listen(el("photoBack"), "click", () => { if (returnPane) shell.sheet.open(returnPane, "Vendedor"); });
        listen(document, "app:sheetclose", () => { revoke(viewUrls); viewUrls = []; });
        listen(channel, "message", refresh);
        list.replaceChildren(...shell.skeleton(vendor ? "produto" : "grade", vendor ? 3 : 2));
        list.setAttribute("aria-busy", "true");
        refresh();
        // Cliente: escolhe de qual vendedor mostrar os produtos (ficha do vendedor).
        const disconnect = () => {
            closed = true;
            events.abort();
            channel.close();
            revoke(listUrls);
            revoke(previewUrls);
            revoke(viewUrls);
            list.replaceChildren();
            el("productThumbs").replaceChildren();
            shell.sheet.close("product");
            status();
        };
        disconnect.view = id => {
            if (vendor || viewing === id) return;
            viewing = id;
            list.replaceChildren(...shell.skeleton("grade", 2));
            refresh();
        };
        return disconnect;
    }
    window.tachegandoCatalogUi = { connect };
})();
