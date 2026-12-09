/* Ajuste de foto: arrastar, pinçar e dar zoom antes de usar a imagem (foto de perfil redonda e foto de produto 4:3).
 * Sem biblioteca: Pointer Events + canvas. TCRecorte.abrir(arquivo, opções) devolve a imagem recortada,
 * ou null se a pessoa cancelar. A tela cobre tudo (inclusive as folhas), então vale dentro do editor de produto. */
(() => {
    const el = id => document.getElementById(id);
    const TIPOS = ["image/jpeg", "image/png", "image/webp"];
    const ZOOM_MAX = 3;
    let aberto = false;

    // opções: forma "redonda" (quadrado com máscara redonda) | "retangular"; aspecto largura/altura (retangular);
    // lado: maior lado da saída em px; tipo: "image/jpeg" | "image/webp"; qualidade; saida: "dataurl" | "blob".
    function abrir(arquivo, opcoes = {}) {
        const { forma = "redonda", aspecto = 4 / 3, lado = 256, tipo = "image/webp", qualidade = 0.85, saida = "dataurl" } = opcoes;
        if (aberto) return Promise.resolve(null);
        if (!TIPOS.includes(arquivo?.type)) return Promise.reject(Error("Escolha uma foto em JPEG, PNG ou WebP."));
        const tela = el("recorteTela");
        const quadro = el("recorteQuadro");
        const img = el("recorteImg");
        const zoomInput = el("recorteZoom");
        const redonda = forma === "redonda";
        const proporcao = redonda ? 1 : aspecto;
        const url = URL.createObjectURL(arquivo);

        return new Promise((resolve, reject) => {
            let nw = 0, nh = 0, fw = 0, fh = 0;
            let zoom = 1, x = 0, y = 0;
            const dedos = new Map();
            let distAntes = 0;
            const ac = new AbortController();
            const on = (alvo, evento, fn, opts = {}) => alvo.addEventListener(evento, fn, { signal: ac.signal, ...opts });

            const escala = () => Math.max(fw / nw, fh / nh) * zoom; // sempre cobre o quadro
            function limitar() {
                const s = escala();
                const mx = Math.max(0, (nw * s - fw) / 2), my = Math.max(0, (nh * s - fh) / 2);
                x = Math.min(mx, Math.max(-mx, x));
                y = Math.min(my, Math.max(-my, y));
            }
            function pintar() {
                limitar();
                const s = escala();
                img.style.width = nw * s + "px";
                img.style.height = nh * s + "px";
                img.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
                zoomInput.value = String(zoom);
                zoomInput.setAttribute("aria-valuetext", Math.round(zoom * 100) + "%");
            }
            function mudarZoom(valor) {
                zoom = Math.min(ZOOM_MAX, Math.max(1, valor));
                pintar();
            }
            function medir() {
                const r = quadro.getBoundingClientRect();
                fw = r.width; fh = r.height;
                pintar();
            }

            function fechar(resultado) {
                if (!aberto) return;
                aberto = false;
                ac.abort();
                tela.hidden = true;
                img.removeAttribute("src");
                URL.revokeObjectURL(url);
                resolve(resultado);
            }

            async function confirmar() {
                const s = escala();
                const sw = fw / s, sh = fh / s;
                // O quadro sempre fica dentro da imagem (limitar()), então o recorte é um retângulo da própria foto.
                const sx = Math.max(0, Math.min(nw - sw, nw / 2 - (fw / 2 + x) / s));
                const sy = Math.max(0, Math.min(nh - sh, nh / 2 - (fh / 2 + y) / s));
                const w = proporcao >= 1 ? lado : Math.round(lado * proporcao);
                const h = proporcao >= 1 ? Math.round(lado / proporcao) : lado;
                const canvas = document.createElement("canvas");
                canvas.width = w; canvas.height = h;
                const ctx = canvas.getContext("2d");
                ctx.fillStyle = "#fff";
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
                try {
                    if (saida === "blob") {
                        const blob = await new Promise(ok => canvas.toBlob(ok, tipo, qualidade));
                        if (!blob) throw Error();
                        fechar(blob);
                    } else {
                        fechar(canvas.toDataURL(tipo, qualidade));
                    }
                } catch {
                    fechar(null);
                    reject(Error("Não foi possível preparar a foto."));
                }
            }

            img.onload = () => {
                nw = img.naturalWidth; nh = img.naturalHeight;
                if (!nw || !nh) { img.onerror(); return; }
                aberto = true;
                tela.dataset.forma = redonda ? "redonda" : "retangular";
                quadro.style.setProperty("--recorte-aspecto", String(proporcao));
                zoom = 1; x = 0; y = 0;
                el("recorteTitulo").textContent = redonda ? "Ajustar foto de perfil" : "Ajustar foto";
                tela.hidden = false;
                medir();
                el("recorteUsar").focus({ preventScroll: true });
                window.TCMotion?.anima?.(tela.querySelector(".recorte-cx"), { opacity: [0, 1], transform: ["translateY(24px)", "translateY(0)"] }, window.TCMotion.mola.firme);

                on(window, "resize", medir);
                // Botão voltar do aparelho: cancela o ajuste (a folha por baixo reage ao mesmo gesto, como em qualquer voltar).
                on(window, "popstate", () => fechar(null));
                on(document, "keydown", event => {
                    if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); fechar(null); }
                }, { capture: true });
                on(el("recorteCancelar"), "click", () => fechar(null));
                on(el("recorteUsar"), "click", confirmar);
                on(zoomInput, "input", () => mudarZoom(Number(zoomInput.value)));
                on(quadro, "wheel", event => { event.preventDefault(); mudarZoom(zoom - event.deltaY * 0.002); }, { passive: false });
                on(quadro, "keydown", event => {
                    const passo = 12;
                    const mover = { ArrowLeft: [passo, 0], ArrowRight: [-passo, 0], ArrowUp: [0, passo], ArrowDown: [0, -passo] }[event.key];
                    if (mover) { event.preventDefault(); x += mover[0]; y += mover[1]; pintar(); }
                    else if (event.key === "+" || event.key === "=") { event.preventDefault(); mudarZoom(zoom + 0.1); }
                    else if (event.key === "-") { event.preventDefault(); mudarZoom(zoom - 0.1); }
                });
                on(quadro, "pointerdown", event => {
                    quadro.setPointerCapture?.(event.pointerId);
                    dedos.set(event.pointerId, { x: event.clientX, y: event.clientY });
                    if (dedos.size === 2) { const [a, b] = [...dedos.values()]; distAntes = Math.hypot(a.x - b.x, a.y - b.y); }
                });
                on(quadro, "pointermove", event => {
                    const antes = dedos.get(event.pointerId);
                    if (!antes) return;
                    const agora = { x: event.clientX, y: event.clientY };
                    dedos.set(event.pointerId, agora);
                    if (dedos.size === 1) {
                        x += agora.x - antes.x; y += agora.y - antes.y; pintar();
                    } else if (dedos.size === 2) {
                        const [a, b] = [...dedos.values()];
                        const dist = Math.hypot(a.x - b.x, a.y - b.y);
                        if (distAntes) mudarZoom(zoom * (dist / distAntes));
                        distAntes = dist;
                    }
                });
                const soltar = event => { dedos.delete(event.pointerId); distAntes = 0; };
                on(quadro, "pointerup", soltar);
                on(quadro, "pointercancel", soltar);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(Error("Não foi possível abrir a foto."));
            };
            img.src = url;
        });
    }

    window.TCRecorte = { abrir };
})();
