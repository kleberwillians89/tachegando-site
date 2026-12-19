(() => {
    const maps = new WeakMap();
    const saoPaulo = [-23.5505, -46.6333];
    const attribution = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
    const tileUrl = document.querySelector('meta[name="tachegando-map-tiles"]').content;

    function mount(element, onMapClick, onVendorClick) {
        element.setAttribute('aria-label', 'Mapa Tá Chegando');
        if (!window.L) {
            element.textContent = 'Mapa indisponível. Recarregue a página para tentar novamente.';
            return;
        }

        const map = L.map(element, { scrollWheelZoom: false }).setView(saoPaulo, 12);
        const loader = document.createElement('div');
        loader.className = 'map-loading';
        loader.hidden = true;
        loader.setAttribute('role', 'status');
        const icon = document.createElement('span');
        icon.className = 'walking-mark';
        icon.setAttribute('aria-hidden', 'true');
        loader.append(icon, document.createTextNode('Carregando mapa…'));
        element.append(loader);
        L.tileLayer(tileUrl, { attribution, maxZoom: 19 })
            .on('loading', () => { loader.hidden = false; })
            .on('load', () => { loader.hidden = true; })
            .addTo(map);
        map.on('click', ({ latlng }) => onMapClick(latlng.lat, latlng.lng));
        const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
        observer.observe(element);

        maps.set(element, {
            map,
            observer,
            loader,
            onVendorClick,
            vendorMarkers: new Map(),
            otherLayers: L.layerGroup().addTo(map),
            route: L.polyline([], { color: '#ff6b00', weight: 4 }).addTo(map),
            traveled: L.polyline([], {
                color: '#7c3aed', weight: 5, opacity: 0.9, interactive: false
            }).addTo(map),
            userMarker: null,
            centered: false
        });
    }

    function vendorIcon(symbol, avatar) {
        const label = document.createElement('span');
        let extra = '';
        if (avatar) {
            const image = document.createElement('img');
            image.alt = '';
            image.src = avatar;
            label.append(image);
            extra = ' com-foto';
        } else if (symbol && symbol.startsWith('#')) {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
            use.setAttribute('href', symbol);
            svg.append(use);
            label.append(svg);
            if (symbol === '#i-usuario') extra = ' cliente';
        } else {
            label.textContent = symbol || '📍';
        }
        return L.divIcon({
            html: label,
            className: 'tachegando-map-marker' + extra,
            iconSize: [34, 34],
            iconAnchor: [17, 17]
        });
    }

    function updateVendors(state, vendors) {
        const activeIds = new Set(vendors.map(vendor => vendor.id));
        for (const [id, { marker }] of state.vendorMarkers) {
            if (!activeIds.has(id)) {
                marker.remove();
                state.vendorMarkers.delete(id);
            }
        }

        for (const vendor of vendors) {
            const existing = state.vendorMarkers.get(vendor.id);
            if (existing && existing.name === vendor.name && existing.symbol === vendor.symbol && existing.avatar === vendor.avatar) {
                existing.marker.setLatLng(vendor.location);
                existing.marker.getElement()?.classList.toggle('selecionado', Boolean(vendor.selected));
                existing.marker.getElement()?.classList.toggle('em-movimento', vendor.moving === true);
                continue;
            }
            existing?.marker.remove();
            const tooltip = document.createElement('span');
            tooltip.textContent = vendor.name;
            const marker = L.marker(vendor.location, {
                icon: vendorIcon(vendor.symbol, vendor.avatar),
                title: vendor.name,
                bubblingMouseEvents: false
            }).bindTooltip(tooltip)
                .on('click', () => state.onVendorClick(vendor.id))
                .addTo(state.map);
            marker.getElement()?.classList.toggle('selecionado', Boolean(vendor.selected));
            marker.getElement()?.classList.toggle('em-movimento', vendor.moving === true);
            state.vendorMarkers.set(vendor.id, { marker, name: vendor.name, symbol: vendor.symbol, avatar: vendor.avatar });
        }
    }

    function update(element, rawData) {
        const state = maps.get(element);
        if (!state || state.rawData === rawData) return;
        state.rawData = rawData;
        const { user, vendors, route, traveled = [], locations, heatZones } = JSON.parse(rawData);
        const center = user || vendors[0]?.location || route[0];
        if (center && !state.centered) {
            state.map.setView(center, 15);
            state.centered = true;
        }

        if (user) {
            if (state.userMarker) {
                state.userMarker.setLatLng(user);
            } else {
                state.userMarker = L.circleMarker(user, {
                    color: '#fff', fillColor: '#1b2a4a', fillOpacity: 1, radius: 8, interactive: false
                }).addTo(state.map);
            }
        } else if (state.userMarker) {
            state.userMarker.remove();
            state.userMarker = null;
        }

        state.route.setLatLngs(route);
        state.traveled.setLatLngs(traveled);
        state.otherLayers.clearLayers();
        for (const location of locations) {
            L.circleMarker(location, { color: '#ff6b00', radius: 7 }).addTo(state.otherLayers);
        }
        for (const zone of heatZones) {
            // Quadra (bounds) vira retângulo sem borda; zona com raio continua como círculo.
            if (zone.bounds) {
                const r = L.rectangle(zone.bounds, {
                    stroke: false, fillColor: zone.color || '#ef476f', fillOpacity: zone.intensity * 0.75, interactive: Boolean(zone.label)
                }).addTo(state.otherLayers);
                if (zone.label) r.bindTooltip(zone.label);
                continue;
            }
            L.circle(zone.location, {
                radius: zone.radius, color: zone.color || '#ef476f', fillOpacity: zone.intensity * 0.6, interactive: false
            }).addTo(state.otherLayers);
        }
        updateVendors(state, vendors);
    }

    function release(element) {
        const state = maps.get(element);
        if (!state) return;
        state.observer.disconnect();
        state.map.remove();
        state.loader.remove();
        maps.delete(element);
    }

    function focus(element, position, zoom = 16) {
        maps.get(element)?.map.setView(position, zoom);
    }

    // Enquadra uma lista de pontos [lat, lng] (ex.: todas as quadras do mapa de calor).
    function fit(element, points, maxZoom = 15) {
        const state = maps.get(element);
        if (!state || !points?.length) return;
        state.centered = true;
        state.map.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom });
    }

    window.tachegandoMap = { mount, update, focus, fit, release };
})();
