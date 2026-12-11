(() => {
    const el = id => document.getElementById(id);
    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    if (window.qrcode) window.qrcode.stringToBytes = text => Array.from(encoder.encode(text));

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
        let crc = 0xffff;
        for (const byte of bytes.subarray(0, -4)) {
            crc ^= byte << 8;
            for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
        }
        if (crc !== parseInt(code.slice(-4), 16)) throw Error('Código Pix inválido. Copie novamente no app do seu banco.');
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

    function connect({ client, userId }) {
        const profile = el('vendorPixProfile');
        const receive = el('vendorPixReceive');
        const form = el('vendorPixForm');
        const input = el('vendorPixInput');
        const output = el('vendorPixOutput');
        const status = el('vendorPixStatus');
        const remove = el('vendorPixRemove');
        const save = el('vendorPixSave');
        const qrImage = el('vendorPixQr');
        const copyButton = el('vendorPixCopy');
        const storageKey = 'tc:vendor-pix:' + userId;
        const events = new AbortController();
        const sheet = window.appShell.sheet;
        let code;
        let busy = false;
        let active = true;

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

        async function edit() {
            input.value = code ?? '';
            input.disabled = save.disabled = code === undefined;
            status.textContent = code === undefined ? 'Carregando…' : '';
            sheet.open('vendor-pix-edit', 'Pix para receber vendas');
            if (code !== undefined) return;
            try {
                const stored = await request('read');
                if (!active) return;
                code = stored;
                input.value = code ?? '';
                status.textContent = '';
                render();
            } catch {
                if (active) status.textContent = 'Não foi possível consultar seu Pix. Feche e tente de novo.';
            } finally {
                if (active && code !== undefined) input.disabled = save.disabled = false;
            }
        }

        async function change(action) {
            if (busy) return;
            busy = true;
            save.disabled = remove.disabled = true;
            status.textContent = '';
            const value = input.value.trim();
            try {
                if (action === 'save') validar(value);
                const stored = await request(action, value);
                if (!active) return;
                code = stored;
                input.value = code ?? '';
                render();
                window.appShell.toast(code ? 'Pix salvo.' : 'Pix removido.');
                sheet.close('vendor-pix-edit');
            } catch (error) {
                if (active) status.textContent = error instanceof Error && action === 'save' && !error.code
                    ? error.message : 'Não foi possível atualizar seu Pix. Tente novamente.';
            } finally {
                if (active) save.disabled = remove.disabled = busy = false;
            }
        }

        function show() {
            if (!code) return;
            try {
                validar(code);
                const qr = window.qrcode(0, 'M');
                qr.addData(code, 'Byte');
                qr.make();
                qrImage.src = qr.createDataURL(5, 20);
                output.value = code;
                sheet.open('vendor-pix-receive', 'Receber via Pix');
            } catch {
                window.appShell.toast('Não foi possível exibir o QR Code. Confira o Pix no Perfil.');
            }
        }

        const options = { signal: events.signal };
        profile.hidden = false;
        render();
        el('vendorPixEdit').addEventListener('click', edit, options);
        receive.addEventListener('click', show, options);
        form.addEventListener('submit', event => { event.preventDefault(); void change('save'); }, options);
        remove.addEventListener('click', () => change('remove'), options);
        copyButton.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(output.value);
                window.appShell.toast('Código Pix copiado.');
            } catch {
                output.select();
                window.appShell.toast('Selecione e copie o código Pix.');
            }
        }, options);
        void request('read').then(stored => {
            if (active && code === undefined && !busy) { code = stored; render(); }
        }).catch(() => {});

        return () => {
            active = false;
            events.abort();
            profile.hidden = receive.hidden = true;
            input.value = output.value = status.textContent = '';
            input.disabled = save.disabled = remove.disabled = false;
            qrImage.removeAttribute('src');
        };
    }

    window.TCVendedorPix = { connect, validar };
})();
