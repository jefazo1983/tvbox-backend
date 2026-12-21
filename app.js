// ==========================================
// ESCUDO ANTI-ANUNCIOS Y ANTI-POPUPS ULTRA-AGRESIVO
// ==========================================
window.open = function() { return null; };
window.alert = function() {};
window.confirm = function() { return true; };
window.prompt = function() { return ""; };

let currentIndex = 0;
let hls = null;
let isFullscreen = false;
let lastBackPress = 0;
let channels = [];
let retryCount = 0;
let playbackToken = 0;
let isLoadingChannels = false;
let refreshToken = 0;
let userInteracted = false;
let needsUnmute = false;

const video = document.getElementById('videoPlayer');
const overlay = document.getElementById('loadingOverlay');
const osd = document.getElementById('zappingOsd');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const refreshBtn = document.getElementById('refreshBtn');
const channelsCountEl = document.getElementById('channelsCount');
const splashStatusEl = document.getElementById('splashStatus');

const GIST_RAW_URL = 'https://gist.githubusercontent.com/jefazo1983/31a525e12c0a5d85a8f5850bc5951c35/raw/channels.json';
const CACHE_STORAGE_KEY = 'jefazobox_channels_cache_v1';

// Pon aquí tu URL de Cloudflare Worker (déjala '' para probar directo sin proxy)
const PROXY_BASE = 'https://jefazo-proxy.gfflores11.workers.dev';
const DEFAULT_REFERER = 'https://futbollibrestvhd.org/';

function hasValidProxyBase() {
    return Boolean(PROXY_BASE && !PROXY_BASE.includes('TU-SUBDOMINIO'));
}

function shouldUseProxyFirst(channel) {
    if (!channel || !hasValidProxyBase()) return false;
    if (typeof channel.proxy === 'boolean') return channel.proxy;
    if (typeof channel.mode === 'string') {
        const mode = channel.mode.trim().toLowerCase();
        if (mode === 'proxy') return true;
        if (mode === 'direct') return false;
    }
    return !/([?&])token=/i.test(channel.url || '');
}

function buildStreamUrl(channel, useProxy = false) {
    const rawUrl = (channel && channel.url ? channel.url : '').trim();
    if (!rawUrl) return '';
    if (!useProxy || !hasValidProxyBase()) return rawUrl;

    const base = PROXY_BASE.replace(/\/+$/, '');
    const ref = (channel && channel.embed ? channel.embed : DEFAULT_REFERER).trim();
    return `${base}/?url=${encodeURIComponent(rawUrl)}&ref=${encodeURIComponent(ref)}`;
}

setInterval(() => {
    const maliciousElements = document.querySelectorAll(
        'iframe[src*="ads"], div[id*="pop"], div[class*="popup"], div[style*="z-index: 2147483647"]'
    );
    maliciousElements.forEach(el => {
        if (el !== video && (!video || !el.contains(video))) {
            el.remove();
        }
    });
}, 200);

window.addEventListener('popstate', function() {
    window.history.pushState(null, document.title, window.location.href);
}, true);
window.history.pushState(null, document.title, window.location.href);

// ==========================================
// BOTÓN FLOTANTE PARA ACTIVAR AUDIO SI QUEDA MUTE
// ==========================================
function ensureUnmuteButton() {
    const container = document.getElementById('videoContainer') || (video ? video.parentElement : null);
    if (!container) return null;

    let btn = document.getElementById('unmuteBtn');
    if (!btn) {
        btn = document.createElement('button');
        btn.id = 'unmuteBtn';
        btn.type = 'button';
        btn.innerText = '🔇 Activar sonido';
        btn.style.cssText = [
            'position:absolute',
            'bottom:16px',
            'right:16px',
            'z-index:30',
            'display:none',
            'align-items:center',
            'gap:6px',
            'padding:8px 14px',
            'background:rgba(15,23,42,0.92)',
            'color:#f8fafc',
            'border:1px solid #38bdf8',
            'border-radius:8px',
            'font-size:14px',
            'font-weight:700',
            'cursor:pointer'
        ].join(';');

        btn.onclick = (e) => {
            e.stopPropagation();
            userInteracted = true;
            needsUnmute = false;
            if (video) {
                video.muted = false;
                video.volume = 1.0;
                video.play().catch(() => {});
            }
            updateUnmuteUi();
        };

        container.appendChild(btn);
    }
    return btn;
}

function updateUnmuteUi() {
    const btn = ensureUnmuteButton();
    if (!btn || !video) return;
    const isMuted = Boolean(video.muted || needsUnmute);
    btn.style.display = isMuted ? 'inline-flex' : 'none';
}

function unlockAudioNow() {
    userInteracted = true;
    if (!video) return;
    if (video.muted || needsUnmute) {
        video.muted = false;
        video.volume = 1.0;
        needsUnmute = false;
        video.play().catch(() => {
            needsUnmute = true;
        }).finally(() => {
            updateUnmuteUi();
        });
    }
}

// ==========================================
// LOGOS DINÁMICOS SEGÚN LISTA DEL GIST
// ==========================================
function buildChannelLogo(channel) {
    const rawName = (channel && channel.name ? channel.name : 'TV').trim();
    const type = (channel && channel.type ? channel.type : '').toLowerCase();
    const lower = rawName.toLowerCase();

    let bg = '#334155';
    let badge = 'TV';

    if (type.includes('dsports') || lower.includes('dsports')) {
        bg = '#0284c7';
        if (lower.includes('+') || type.includes('plus')) badge = 'DS+';
        else if (lower.includes('2') || type.includes('2')) badge = 'DS2';
        else badge = 'DS';
    } else if (type.includes('espnprem') || lower.includes('espn premium')) {
        bg = '#7c3aed';
        badge = 'PREM';
    } else if (type.includes('espndeportes') || lower.includes('espn deportes')) {
        bg = '#b91c1c';
        badge = 'EDEP';
    } else if (lower.includes('espn')) {
        bg = lower.includes('argentina') || lower.includes('ar') ? '#991b1b' : '#dc2626';
        const numMatch = lower.match(/espn\s*(\d+)/);
        badge = numMatch ? `E${numMatch[1]}` : 'ESPN';
    } else if (lower.includes('disney') || type.includes('disney')) {
        bg = '#1e3a8a';
        badge = 'D+';
    } else if (lower.includes('tnt') || type.includes('tnt')) {
        bg = '#059669';
        badge = 'TNT';
    } else if (lower.includes('fox') || type.includes('fox')) {
        bg = '#1d4ed8';
        badge = 'FOX';
    } else if (lower.includes('tudn') || type.includes('tudn')) {
        bg = '#0f766e';
        badge = 'TUDN';
    } else {
        const clean = rawName.split('|')[0].trim().replace(/[^a-zA-Z0-9]/g, '');
        badge = (clean.slice(0, 4) || 'TV').toUpperCase();
    }

    const fontSize = badge.length >= 4 ? '5.5' : badge.length === 3 ? '6.5' : '7.5';
    return `<svg viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="${bg}"/><text x="12" y="15" text-anchor="middle" fill="#fff" font-size="${fontSize}" font-weight="900">${badge}</text></svg>`;
}

function inferChannelCategory(item) {
    const rawCat = typeof item?.category === 'string' ? item.category.trim().toLowerCase() : '';
    if (rawCat === 'fixed' || rawCat === 'fijo' || rawCat === 'fijos') return 'fixed';
    if (rawCat === 'event' || rawCat === 'evento' || rawCat === 'eventos') return 'event';

    const name = String(item?.name || '').toLowerCase();
    if (/\bvs\.?\b/.test(name) || name.includes('partido')) return 'event';
    return 'fixed';
}

function normalizeChannelsList(data) {
    if (!Array.isArray(data)) return [];
    const seenUrls = new Set();
    const fixedChannels = [];
    const eventChannels = [];

    for (const item of data) {
        if (!item || typeof item !== 'object') continue;
        const url = (item.url || '').trim();
        if (!url || seenUrls.has(url)) continue;
        seenUrls.add(url);

        const category = inferChannelCategory(item);
        const entry = {
            name: (item.name || 'Canal').trim(),
            type: (item.type || 'stream').trim(),
            category,
            embed: (item.embed || '').trim(),
            mode: typeof item.mode === 'string' ? item.mode.trim() : '',
            proxy: typeof item.proxy === 'boolean' ? item.proxy : undefined,
            url
        };

        if (category === 'event') {
            eventChannels.push(entry);
        } else {
            fixedChannels.push(entry);
        }
    }

    return [...fixedChannels, ...eventChannels];
}

function updateChannelsCount() {
    if (!channelsCountEl) return;
    const total = Array.isArray(channels) ? channels.length : 0;
    const eventsCount = channels.filter(c => c.category === 'event').length;
    if (eventsCount > 0) {
        channelsCountEl.innerText = `${total} canales (${eventsCount} eventos)`;
    } else {
        channelsCountEl.innerText = `${total} ${total === 1 ? 'canal' : 'canales'}`;
    }
}

// ==========================================
// RENDERIZADO DE CANALES (FIJOS PRIMERO, EVENTOS DESPUÉS)
// ==========================================
function createSectionHeader(label) {
    const header = document.createElement('div');
    header.className = 'channels-section-header';
    header.innerText = label;
    header.style.cssText = [
        'padding:8px 12px',
        'margin-top:6px',
        'font-size:11px',
        'font-weight:800',
        'letter-spacing:0.06em',
        'text-transform:uppercase',
        'color:#94a3b8',
        'border-top:1px solid rgba(148,163,184,0.18)',
        'pointer-events:none',
        'user-select:none'
    ].join(';');
    return header;
}

function renderChannels() {
    const listContainer = document.getElementById('channelsList');
    updateChannelsCount();
    if (!listContainer) return;
    listContainer.innerHTML = '';

    if (!Array.isArray(channels) || channels.length === 0) {
        listContainer.innerHTML = '<div class="channel-item">Sin canales disponibles</div>';
        return;
    }

    const fixedEntries = [];
    const eventEntries = [];
    channels.forEach((channel, index) => {
        if (channel.category === 'event') {
            eventEntries.push({ channel, index });
        } else {
            fixedEntries.push({ channel, index });
        }
    });

    const appendChannelItem = ({ channel, index }) => {
        const item = document.createElement('div');
        item.className = `channel-item ${index === currentIndex ? 'active' : ''}`;
        item.dataset.index = String(index);
        item.tabIndex = 0;

        const svgLogo = buildChannelLogo(channel);
        item.innerHTML = `
            <div class="channel-svg-logo">${svgLogo}</div>
            <span>${channel.name}</span>
        `;

        item.onclick = () => {
            userInteracted = true;
            playChannel(index);
        };
        listContainer.appendChild(item);
    };

    if (fixedEntries.length > 0) {
        if (eventEntries.length > 0) {
            listContainer.appendChild(createSectionHeader('Canales fijos'));
        }
        fixedEntries.forEach(appendChannelItem);
    }

    if (eventEntries.length > 0) {
        listContainer.appendChild(createSectionHeader('Eventos'));
        eventEntries.forEach(appendChannelItem);
    }
}

function getChannelItemByIndex(index) {
    return document.querySelector(`.channel-item[data-index="${index}"]`);
}

function updateActiveChannelUI() {
    const items = document.querySelectorAll('.channel-item');
    items.forEach(item => {
        const idx = Number(item.dataset.index);
        const isActive = idx === currentIndex;
        item.classList.toggle('active', isActive);
        if (isActive) {
            item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    });
}

function destroyCurrentHls() {
    if (hls) {
        try { hls.stopLoad(); } catch (_) {}
        try { hls.detachMedia(); } catch (_) {}
        try { hls.destroy(); } catch (_) {}
        hls = null;
    }
}

function escapeHtmlAttr(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function showStreamFallback(channel, reasonText) {
    const loadText = document.getElementById('loadingText');
    if (!loadText) return;
    const safeUrl = escapeHtmlAttr(channel.embed || channel.url);
    loadText.innerHTML = `
        <div>${reasonText}</div>
        <div style="font-size:12px;color:#94a3b8;margin-top:4px;">Si el token caducó, usa el enlace directo o actualiza la lista.</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px;">
            <button type="button" onclick="userInteracted = true; playChannel(currentIndex)"
                style="padding:6px 12px;background:#0f172a;color:#38bdf8;border:1px solid #38bdf8;border-radius:6px;cursor:pointer;">
                Reintentar
            </button>
            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer"
                style="padding:6px 12px;background:#0284c7;color:#fff;border-radius:6px;text-decoration:none;">
                Abrir enlace directo
            </a>
        </div>
    `;
    if (overlay) overlay.style.display = 'flex';
}

function playChannel(index, forceProxy = null) {
    if (!Array.isArray(channels) || channels.length === 0) return;
    currentIndex = (index + channels.length) % channels.length;

    const isFallbackRetry = forceProxy !== null;
    if (!isFallbackRetry) {
        retryCount = 0;
        playbackToken += 1;
    }
    const token = playbackToken;

    const channel = channels[currentIndex];
    if (!channel || !channel.url) return;

    const useProxy = forceProxy !== null ? forceProxy : shouldUseProxyFirst(channel);
    const streamUrl = buildStreamUrl(channel, useProxy);
    if (!streamUrl) return;

    updateActiveChannelUI();

    const activeItem = getChannelItemByIndex(currentIndex);
    if (activeItem && document.activeElement && document.activeElement.classList.contains('channel-item')) {
        activeItem.focus({ preventScroll: true });
    }

    if (overlay) overlay.style.display = 'flex';
    const loadText = document.getElementById('loadingText');
    if (loadText) {
        loadText.innerText = useProxy
            ? `Cargando ${channel.name} (proxy)...`
            : `Cargando ${channel.name}...`;
    }

    if (!isFallbackRetry) showOsd(channel.name);

    destroyCurrentHls();
    if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
    }

    const startPlayback = () => {
        if (!video || token !== playbackToken) return;
        video.volume = 1.0;
        video.muted = !userInteracted;

        video.play()
            .then(() => {
                if (token !== playbackToken) return;
                if (overlay) overlay.style.display = 'none';
                if (userInteracted) {
                    video.muted = false;
                    needsUnmute = false;
                } else {
                    needsUnmute = Boolean(video.muted);
                }
                updateUnmuteUi();
            })
            .catch(() => {
                if (token !== playbackToken) return;
                video.muted = true;
                needsUnmute = true;
                video.play().finally(() => {
                    if (token === playbackToken && overlay) overlay.style.display = 'none';
                    updateUnmuteUi();
                });
            });
    };

    const tryProxyFallbackIfNeeded = (code) => {
        const canFallback =
            !useProxy &&
            hasValidProxyBase() &&
            channel.proxy !== false &&
            code !== 403 &&
            code !== 401;

        if (canFallback) {
            retryCount = 0;
            playChannel(currentIndex, true);
            return true;
        }
        return false;
    };

    if (typeof Hls !== 'undefined' && Hls.isSupported()) {
        hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            manifestLoadingTimeOut: 12000,
            manifestLoadingMaxRetry: 1,
            manifestLoadingRetryDelay: 700,
            fragLoadingTimeOut: 15000,
            fragLoadingMaxRetry: 1,
            fragLoadingRetryDelay: 700,
            xhrSetup: function (xhr) {
                xhr.withCredentials = false;
            }
        });

        const currentHls = hls;
        hls.loadSource(streamUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, function () {
            if (token === playbackToken && hls === currentHls) startPlayback();
        });

        hls.on(Hls.Events.ERROR, function (_event, data) {
            if (token !== playbackToken || hls !== currentHls || !data || !data.fatal) return;
            const code = data.response && data.response.code;
            console.warn('HLS ERROR:', data.type, data.details, code, useProxy ? 'proxy' : 'direct');

            if (code === 403 || code === 401) {
                if (hls === currentHls) destroyCurrentHls();
                showStreamFallback(channel, `El CDN rechazó el token/origen en ${channel.name} (${code}).`);
                return;
            }

            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && tryProxyFallbackIfNeeded(code)) {
                return;
            }

            if (retryCount < 1) {
                retryCount += 1;
                if (loadText) {
                    loadText.innerText = `Reintentando ${channel.name} (1/1)...`;
                }
                setTimeout(() => {
                    if (token !== playbackToken || hls !== currentHls) return;
                    if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                        currentHls.recoverMediaError();
                    } else {
                        currentHls.startLoad(-1);
                    }
                }, 900);
            } else {
                if (hls === currentHls) destroyCurrentHls();
                if (video && video.canPlayType('application/vnd.apple.mpegurl')) {
                    video.src = streamUrl;
                    video.addEventListener('loadedmetadata', () => {
                        if (token === playbackToken) startPlayback();
                    }, { once: true });
                    video.addEventListener('error', () => {
                        if (token !== playbackToken) return;
                        if (!tryProxyFallbackIfNeeded(0)) {
                            showStreamFallback(channel, `No se pudo reproducir ${channel.name} a la primera.`);
                        }
                    }, { once: true });
                } else {
                    showStreamFallback(channel, `No se pudo reproducir ${channel.name} a la primera (CORS/red).`);
                }
            }
        });
    } else if (video && video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = streamUrl;
        video.addEventListener('loadedmetadata', () => {
            if (token === playbackToken) startPlayback();
        }, { once: true });
        video.addEventListener('error', () => {
            if (token !== playbackToken) return;
            if (!tryProxyFallbackIfNeeded(0)) {
                showStreamFallback(channel, `Tu navegador no soporta HLS para ${channel.name}.`);
            }
        }, { once: true });
    } else {
        showStreamFallback(channel, `Tu navegador no soporta HLS para ${channel.name}.`);
    }
}

['click', 'keydown', 'pointerdown'].forEach(evt => {
    document.addEventListener(evt, () => {
        unlockAudioNow();
    });
});

if (video) {
    video.addEventListener('volumechange', updateUnmuteUi);
    video.addEventListener('playing', updateUnmuteUi);
}

let osdTimeout;
function showOsd(text) {
    if (!osd) return;
    osd.innerText = text;
    osd.style.display = 'block';
    clearTimeout(osdTimeout);
    osdTimeout = setTimeout(() => {
        osd.style.display = 'none';
    }, 2500);
}

// ==========================================
// CARGA DINÁMICA DESDE GIST + CACHÉ LOCAL
// ==========================================
function loadChannelsFromGist(manualRefresh = false) {
    if (isLoadingChannels) return Promise.resolve();
    isLoadingChannels = true;
    const myRefreshToken = ++refreshToken;

    playbackToken += 1;
    destroyCurrentHls();

    const loadText = document.getElementById('loadingText');
    if (manualRefresh) {
        if (overlay) overlay.style.display = 'flex';
        if (loadText) loadText.innerText = 'Actualizando lista desde Gist...';
        showOsd('Actualizando canales...');
    } else if (loadText) {
        loadText.innerText = 'Cargando lista de canales...';
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);
    const urlSinCache = `${GIST_RAW_URL}?t=${Date.now()}`;

    return fetch(urlSinCache, { signal: controller.signal, cache: 'no-store' })
        .then(response => {
            clearTimeout(timeoutId);
            if (!response.ok) throw new Error('Error al conectar con el Gist');
            return response.json();
        })
        .then(data => {
            if (myRefreshToken !== refreshToken) return;
            const validas = normalizeChannelsList(data);
            if (validas.length === 0) throw new Error('Lista vacía o sin URLs');
            channels = validas;
            try {
                localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(validas));
            } catch (_) {}
            if (splashStatusEl) splashStatusEl.innerText = `${channels.length} canales listos`;
        })
        .catch(error => {
            clearTimeout(timeoutId);
            if (myRefreshToken !== refreshToken) return;
            console.warn('Fallo al cargar Gist, intentando caché local:', error);
            try {
                const cached = JSON.parse(localStorage.getItem(CACHE_STORAGE_KEY) || '[]');
                channels = normalizeChannelsList(cached);
            } catch (_) {
                channels = [];
            }
            if (splashStatusEl) {
                splashStatusEl.innerText = channels.length
                    ? 'Cargando caché local...'
                    : 'Sin conexión a la lista';
            }
        })
        .finally(() => {
            if (myRefreshToken === refreshToken) {
                isLoadingChannels = false;
                currentIndex = 0;
                renderChannels();

                if (channels.length > 0) {
                    playChannel(0);
                    const firstItem = getChannelItemByIndex(0);
                    if (firstItem) firstItem.focus({ preventScroll: true });
                } else {
                    destroyCurrentHls();
                    if (loadText) loadText.innerText = 'No hay canales disponibles en este momento.';
                }
            }
            const splash = document.getElementById('customSplash');
            if (splash) splash.classList.add('hidden');
        });
}

if (refreshBtn) {
    refreshBtn.onclick = () => {
        userInteracted = true;
        loadChannelsFromGist(true);
    };
}

// ==========================================
// GESTIÓN DE PANTALLA COMPLETA Y FOCO DERECHO
// ==========================================
if (fullscreenBtn) {
    fullscreenBtn.onclick = () => {
        userInteracted = true;
        toggleFullscreen();
    };
}

function toggleFullscreen() {
    isFullscreen = !isFullscreen;
    const container = document.getElementById('videoContainer');

    if (isFullscreen) {
        document.body.classList.add('fullscreen-mode');
        if (channels[currentIndex]) showOsd(channels[currentIndex].name);

        if (container && container.requestFullscreen) {
            container.requestFullscreen().catch(() => {});
        } else if (container && container.webkitRequestFullscreen) {
            container.webkitRequestFullscreen();
        } else if (video && video.webkitEnterFullscreen) {
            video.webkitEnterFullscreen();
        }
    } else {
        document.body.classList.remove('fullscreen-mode');

        if (document.fullscreenElement || document.webkitFullscreenElement) {
            if (document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            }
        }

        if (fullscreenBtn) {
            fullscreenBtn.focus();
        }
    }
}

document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        isFullscreen = false;
        document.body.classList.remove('fullscreen-mode');
        if (fullscreenBtn) {
            fullscreenBtn.focus();
        }
    }
});

document.addEventListener('keydown', (e) => {
    unlockAudioNow();
    const activeElement = document.activeElement;
    const isInSidebar = activeElement && activeElement.classList.contains('channel-item');
    const isFocusOnRight = activeElement === fullscreenBtn;

    const isBackKey = e.key === 'Escape' || e.key === 'BrowserBack' || e.keyCode === 8 || e.keyCode === 461 || e.code === 'Back' || e.key === 'GoBack';

    if (isBackKey) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        if (isFullscreen) {
            toggleFullscreen();
        } else {
            const currentTime = new Date().getTime();
            if (currentTime - lastBackPress < 1000) {
                try { window.history.go(-1); } catch (err) {}
                window.close();
            } else {
                lastBackPress = currentTime;
                showOsd("Presiona Atrás nuevamente para salir");
            }
        }
        return false;
    }

    if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        loadChannelsFromGist(true);
        return;
    }

    if (e.key === 'ArrowRight' && isInSidebar) {
        e.preventDefault();
        if (fullscreenBtn) fullscreenBtn.focus();
        return;
    }

    if (e.key === 'ArrowLeft' && isFocusOnRight && !isFullscreen) {
        e.preventDefault();
        const currentItem = getChannelItemByIndex(currentIndex);
        if (currentItem) currentItem.focus();
        return;
    }

    if (e.key === 'Enter') {
        e.preventDefault();
        if (isInSidebar) {
            playChannel(currentIndex);
        } else if (isFocusOnRight || activeElement === video) {
            toggleFullscreen();
        }
        return;
    }

    if (!channels.length) return;

    if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (isFullscreen) {
            playChannel(currentIndex - 1);
        } else if (isInSidebar) {
            currentIndex = (currentIndex - 1 + channels.length) % channels.length;
            updateActiveChannelUI();
            const item = getChannelItemByIndex(currentIndex);
            if (item) item.focus();
        }
    } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (isFullscreen) {
            playChannel(currentIndex + 1);
        } else if (isInSidebar) {
            currentIndex = (currentIndex + 1) % channels.length;
            updateActiveChannelUI();
            const item = getChannelItemByIndex(currentIndex);
            if (item) item.focus();
        }
    }
}, true);

window.onload = () => {
    ensureUnmuteButton();
    loadChannelsFromGist(false);
};
window.onload = () => {
    ensureUnmuteButton();
    loadChannelsFromGist(false);
};
