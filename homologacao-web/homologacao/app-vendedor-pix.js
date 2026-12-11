(() => {
    const el = id => document.getElementById(id);
    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    if (window.qrcode) window.qrcode.stringToBytes = text => Array.from(encoder.encode(text));

    function checksum(bytes) {
        let crc = 0xffff;
        for (const byte of bytes) {
            crc ^= byte << 8;
            for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
        }
        return crc.toString(16).toUpperCase().padStart(4, '0');
    }

    function campos(bytes) {
        const fields = new Map();
        for (let i = 0; i < bytes.length;) {
            const header = decoder.decode(bytes.subarray(i, i + 4));
            if (!/^\d{4}$/.test(header)) throw Error('Código Pix incompleto.');
            const id = header.slice(0, 2);
            const end = i + 4 + Number(header.slice(2));
            if (end > bytes.length || fields.has(id)) throw Error('Código Pix inválido.');
            fields.set(id, bytes.subarray(i + 4, end));
            i = end;
        }
        return fields;
    }

    function validar(code) {
        const bytes = encoder.encode(code);
        if (bytes.length < 40 || bytes.length > 512 || !/^[^\u0000-\u001f\u007f]+$/.test(code) ||
            !code.startsWith('000201') || !/6304[0-9a-f]{4}$/i.test(code)) throw Error('Cole o Pix copia e cola completo do seu banco.');
        if (checksum(bytes.subarray(0, -4)) !== code.slice(-4).toUpperCase()) {
            throw Error('Código Pix inválido. Copie novamente no app do seu banco.');
        }
        const fields = campos(bytes);
        const read = id => decoder.decode(fields.get(id));
        const accounts = [...fields].filter(([id]) => Number(id) >= 26 && Number(id) <= 51);
        const pix = accounts.map(([, value]) => campos(value)).find(item =>
            decoder.decode(item.get('00')).toLowerCase() === 'br.gov.bcb.pix' && item.get('01')?.length && !item.has('25'));
        if (!pix || read('01') === '12' || read('53') !== '986' || read('58') !== 'BR') {
            throw Error('Use um código Pix estático gerado pelo seu banco.');
        }
        if (fields.has('54')) throw Error('Gere o código no banco sem definir um valor.');
    }

    function samplePix() {
        const field = (id, value) => id + String(value.length).padStart(2, '0') + value;
        const account = field('00', 'br.gov.bcb.pix') + field('01', 'teste@example.invalid');
        const code = '000201' + field('26', account) + '5204000053039865802BR'
            + field('59', 'VENDEDOR TESTE') + field('60', 'SAO PAULO') + '62070503***6304';
        return code + checksum(encoder.encode(code));
    }

    function connect({ client, userId }) {
        const profile = el('vendorPixProfile');
        const receive = el('vendorPixReceive');
        const form = el('vendorPixForm');
        const input = el('vendorPixInput');
        const output = el('vendorPixOutput');
        const status = el('vendorPixStatus');
        const remove = el('vendorPixRemove');
        const save = el('vendorPixSave');
        const sample = el('vendorPixSample');
        const qrImage = el('vendorPixQr');
        const copyButton = el('vendorPixCopy');
        const storageKey = 'tc:vendor-pix:' + userId;
        const events = new AbortController();
        const sheet = window.appShell.sheet;
        let code;
        let reading;
        let busy = false;
        let active = true;
        let editing = false;

        async function request(action, value) {
            if (client) {
                const { data, error } = await client.rpc('app_vendor_pix', { p_action: action, p_code: value ?? null });
                if (error) throw error;
                return data;
            }
            if (action === 'save') localStorage.setItem(storageKey, value);
            if (action === 'remove') localStorage.removeItem(storageKey);
            return localStorage.getItem(storageKey);
        }

        function render() {
            receive.hidden = !code;
            remove.hidden = !code;
            el('vendorPixProfileValue').textContent = code ? 'Configurado' : 'Configurar';
        }

        function refresh() {
            reading ??= request('read').then(stored => {
                if (!active) return;
                code = stored;
                render();
            }).finally(() => { reading = undefined; });
            return reading;
        }

        function disableEditor(disabled) {
            input.disabled = save.disabled = remove.disabled = sample.disabled = disabled;
        }

        async function edit() {
            if (busy) return;
            editing = true;
            input.value = code ?? '';
            disableEditor(true);
            status.textContent = 'Carregando…';
            sheet.open('vendor-pix-edit', 'Pix para receber vendas');
            try {
                await refresh();
                if (!active || !editing) return;
                input.value = code ?? '';
                status.textContent = '';
                disableEditor(false);
                if (document.activeElement === el('vendorPixEdit')) input.focus({ preventScroll: true });
            } catch {
                if (active && editing) status.textContent = 'Não foi possível consultar seu Pix. Feche e tente de novo.';
            }
        }

        async function change(action) {
            if (busy || reading || input.disabled) return;
            status.textContent = '';
            const value = input.value.trim();
            if (action === 'save') {
                try { validar(value); }
                catch (error) { status.textContent = error.message; return; }
            }
            busy = true;
            disableEditor(true);
            try {
                const stored = await request(action, value);
                if (!active) return;
                code = stored;
                render();
                window.appShell.toast(code ? 'Pix salvo.' : 'Pix removido.');
                sheet.close('vendor-pix-edit');
            } catch {
                if (active && editing) status.textContent = 'Não foi possível atualizar seu Pix. Tente novamente.';
            } finally {
                busy = false;
                if (active && editing) disableEditor(false);
            }
        }

        async function show() {
            if (busy || !code) return;
            busy = receive.disabled = true;
            try {
                await refresh();
                if (!active) return;
                if (!code) {
                    window.appShell.toast('Configure o Pix no Perfil para receber vendas.');
                    return;
                }
                validar(code);
                const qr = window.qrcode(0, 'M');
                qr.addData(code, 'Byte');
                qr.make();
                qrImage.src = qr.createDataURL(5, 20);
                output.value = code;
                sheet.open('vendor-pix-receive', 'Receber via Pix');
            } catch {
                if (active) window.appShell.toast('Não foi possível exibir o QR Code. Confira o Pix no Perfil.');
            } finally {
                busy = false;
                if (active) receive.disabled = false;
            }
        }

        function clearPayment() {
            output.value = '';
            qrImage.removeAttribute('src');
        }

        const options = { signal: events.signal };
        const demo = !client;
        sample.hidden = !demo;
        el('vendorPixHint').textContent = demo
            ? 'Use o código fictício para testar sem fazer um pagamento.'
            : 'Gere um QR Code Pix sem valor definido no app do seu banco e cole o código aqui.';
        el('vendorPixReceiveHint').textContent = demo
            ? 'QR Code de demonstração. Use apenas para conferir como ele aparece.'
            : 'Escaneie pelo app do seu banco, confira o nome do vendedor e informe o valor da compra.';
        sample.addEventListener('click', () => {
            input.value = samplePix();
            input.focus();
        }, options);
        profile.hidden = false;
        render();
        el('vendorPixEdit').addEventListener('click', edit, options);
        receive.addEventListener('click', show, options);
        form.addEventListener('submit', event => { event.preventDefault(); void change('save'); }, options);
        remove.addEventListener('click', () => change('remove'), options);
        copyButton.addEventListener('click', async () => {
            const value = output.value;
            if (!value) return;
            try {
                await navigator.clipboard.writeText(value);
                if (active && output.value === value) window.appShell.toast('Código Pix copiado.');
            } catch {
                if (!active || output.value !== value) return;
                output.select();
                window.appShell.toast('O código foi selecionado para você copiar.');
            }
        }, options);
        document.addEventListener('app:sheetclose', event => {
            if (event.detail.pane === 'vendor-pix-receive') clearPayment();
            if (event.detail.pane === 'vendor-pix-edit') {
                editing = false;
                input.value = status.textContent = '';
            }
        }, options);
        void refresh().catch(() => {});

        return () => {
            active = false;
            events.abort();
            profile.hidden = receive.hidden = true;
            sheet.close('vendor-pix-edit');
            sheet.close('vendor-pix-receive');
            input.value = status.textContent = '';
            disableEditor(false);
            receive.disabled = false;
            clearPayment();
        };
    }

    window.TCVendedorPix = { connect, validar };
})();
