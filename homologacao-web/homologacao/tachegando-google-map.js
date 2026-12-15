(() => {
    const fallback = window.tachegandoMap;
    const settings = window.tachegandoGoogleMaps;
    // A chave é restrita por domínio no Google Cloud: só estes endereços usam o Google; os demais ficam com o mapa reserva.
    const dominios = ['app.tachegandoapp.com.br', 'tachegando-teste.vercel.app'];
    if (!dominios.includes(location.hostname) || !settings?.key || !settings.mapId) return;

    const instances = new WeakMap();
    const point = ([lat, lng]) => ({ lat, lng });
    let loading;

    function loadGoogle() {
        if (loading) return loading;
        loading = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            const timeout = setTimeout(() => reject(Error('Google Maps indisponível')), 8000);
            window.gm_authFailure = () => {
                clearTimeout(timeout);
                reject(Error('Google Maps recusou a credencial'));
                window.dispatchEvent(new Event('tc:google-maps-auth-failure'));
            };
            window.tachegandoGoogleReady = () => {
                clearTimeout(timeout);
                resolve(window.google.maps);
            };
            script.onerror = () => {
                clearTimeout(timeout);
                reject(Error('Falha ao carregar Google Maps'));
            };
            const url = new URL('https://maps.googleapis.com/maps/api/js');
            url.search = new URLSearchParams({
                key: settings.key, libraries: 'marker', loading: 'async',
                callback: 'tachegandoGoogleReady', v: 'quarterly', language: 'pt-BR', region: 'BR'
            });
            script.src = url.href;
            script.async = true;
            document.head.append(script);
        });
        return loading;
    }

    function vendorContent(vendor) {
        const label = document.createElement('span');
        label.className = 'tachegando-map-marker google-pin';
        if (vendor.avatar) {
            const image = document.createElement('img');
            image.alt = '';
            image.src = vendor.avatar;
            label.classList.add('com-foto');
            label.append(image);
        } else if (vendor.symbol?.startsWith('#')) {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            const use = document.createElementNS(svg.namespaceURI, 'use');
            use.setAttribute('href', vendor.symbol);
            svg.append(use);
            label.append(svg);
        } else {
            label.textContent = vendor.symbol || '📍';
        }
        return label;
    }

    function googleAdapter(api, element, onMapClick, onVendorClick) {
        const map = new api.Map(element, {
            center: point([-23.5505, -46.6333]), zoom: 12,
            mapId: settings.mapId, disableDefaultUI: true, gestureHandling: 'greedy'
        });
        map.addListener('click', ({ latLng }) => {
            if (latLng) onMapClick(latLng.lat(), latLng.lng());
        });
        const routeLine = new api.Polyline({ map, strokeColor: '#ff6b00', strokeWeight: 4 });
        const trailLine = new api.Polyline({ map, strokeColor: '#7c3aed', strokeWeight: 5, clickable: false });
        const vendorsById = new Map();
        const userPin = new api.marker.AdvancedMarkerElement({ title: 'Sua localização' });
        let layers = [];
        let centered = false;
        let previous;

        function focus(position, zoom = 16) {
            map.setCenter(point(position));
            map.setZoom(zoom);
        }

        function update(rawData) {
            if (rawData === previous) return;
            previous = rawData;
            const { user, vendors, route, traveled = [], locations, heatZones } = JSON.parse(rawData);
            const center = user || vendors[0]?.location || route[0];
            if (center && !centered) {
                focus(center, 15);
                centered = true;
            }
            if (user) userPin.position = point(user);
            userPin.map = user ? map : null;
            routeLine.setPath(route.map(point));
            trailLine.setPath(traveled.map(point));

            const ids = new Set(vendors.map(vendor => vendor.id));
            for (const [id, entry] of vendorsById) {
                if (ids.has(id)) continue;
                entry.pin.map = null;
                vendorsById.delete(id);
            }
            for (const vendor of vendors) {
                let entry = vendorsById.get(vendor.id);
                const appearance = JSON.stringify([vendor.name, vendor.symbol, vendor.avatar]);
                if (entry?.appearance !== appearance) {
                    if (entry) entry.pin.map = null;
                    const content = vendorContent(vendor);
                    const pin = new api.marker.AdvancedMarkerElement({
                        map, title: vendor.name, content, gmpClickable: true,
                        position: point(vendor.location), anchorTop: '-50%'
                    });
                    pin.addEventListener('gmp-click', () => onVendorClick(vendor.id));
                    entry = { pin, content, appearance };
                    vendorsById.set(vendor.id, entry);
                }
                entry.pin.position = point(vendor.location);
                entry.content.classList.toggle('selecionado', Boolean(vendor.selected));
                entry.content.classList.toggle('em-movimento', vendor.moving === true);
            }

            for (const layer of layers) layer.setMap(null);
            layers = [
                ...locations.map(location => new api.Circle({
                    map, center: point(location), radius: 12, strokeColor: '#ff6b00'
                })),
                ...heatZones.map(zone => zone.bounds ? new api.Rectangle({
                    map, bounds: { south: zone.bounds[0][0], west: zone.bounds[0][1], north: zone.bounds[1][0], east: zone.bounds[1][1] },
                    strokeWeight: 0, fillColor: zone.color || '#ef476f', fillOpacity: zone.intensity * 0.75, clickable: false
                }) : new api.Circle({
                    map, center: point(zone.location), radius: zone.radius,
                    strokeColor: zone.color || '#ef476f', fillColor: zone.color || '#ef476f',
                    fillOpacity: zone.intensity * 0.6, clickable: false
                }))
            ];
        }

        function release() {
            api.event.clearInstanceListeners(map);
            userPin.map = null;
            for (const { pin } of vendorsById.values()) pin.map = null;
            for (const layer of [routeLine, trailLine, ...layers]) layer.setMap(null);
            element.replaceChildren();
        }
        function fit(points, maxZoom = 15) {
            if (!points?.length) return;
            centered = true;
            const bounds = new api.LatLngBounds();
            for (const p of points) bounds.extend(point(p));
            map.fitBounds(bounds, 28);
            api.event.addListenerOnce(map, 'idle', () => { if (map.getZoom() > maxZoom) map.setZoom(maxZoom); });
        }
        return { update, focus, fit, release };
    }

    function mount(element, onMapClick, onVendorClick) {
        element.setAttribute('aria-label', 'Mapa Tá Chegando');
        const state = {};
        instances.set(element, state);
        function replay() {
            if (state.data !== undefined) state.adapter.update(state.data);
            if (state.position) state.adapter.focus(...state.position);
            if (state.fit) state.adapter.fit?.(...state.fit);
        }

        function useFallback() {
            if (instances.get(element) !== state || state.usingFallback) return;
            state.usingFallback = true;
            state.stopWatching();
            state.adapter?.release();
            element.replaceChildren();
            fallback.mount(element, onMapClick, onVendorClick);
            state.adapter = {
                update: data => fallback.update(element, data),
                focus: (position, zoom) => fallback.focus(element, position, zoom),
                fit: (points, maxZoom) => fallback.fit(element, points, maxZoom),
                release: () => fallback.release(element)
            };
            replay();
        }

        state.stopWatching = () => window.removeEventListener('tc:google-maps-auth-failure', useFallback);
        window.addEventListener('tc:google-maps-auth-failure', useFallback);
        loadGoogle().then(api => {
            if (instances.get(element) !== state || state.usingFallback) return;
            state.adapter = googleAdapter(api, element, onMapClick, onVendorClick);
            replay();
        }).catch(useFallback);
    }

    window.tachegandoMap = {
        mount,
        update(element, data) {
            const state = instances.get(element);
            if (!state) return;
            state.data = data;
            state.adapter?.update(data);
        },
        focus(element, position, zoom) {
            const state = instances.get(element);
            if (!state) return;
            state.position = zoom ? [position, zoom] : [position];
            state.fit = null;
            state.adapter?.focus(position, zoom);
        },
        fit(element, points, maxZoom) {
            const state = instances.get(element);
            if (!state) return;
            state.fit = [points, maxZoom];
            state.position = null;
            state.adapter?.fit?.(points, maxZoom);
        },
        release(element) {
            const state = instances.get(element);
            state?.stopWatching();
            state?.adapter?.release();
            instances.delete(element);
        }
    };
})();
