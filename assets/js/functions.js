// ==========================================
// CONFIGURACIÓN GLOBAL
// ==========================================
const CONFIG = {
    API: {
        DEEZER_APP_ID: '518642',
        TIMEOUT: 4000,
        MAX_RETRIES: 2
    },
    CACHE: {
        TTL: 24 * 60 * 60 * 1000, // 24 horas
        MAX_ENTRIES: 500
    },
    PERFORMANCE: {
        MAX_CONCURRENT: 2, // Reducido para no saturar
        DEBOUNCE_MS: 500,
        IDLE_TIMEOUT: 2000
    },
    MATCHING: {
        MIN_CONFIDENCE: 0.7, // Umbral mínimo de coincidencia
        STRICT_ARTIST_MATCH: true
    }
};

// ==========================================
// UTILIDADES MODERNAS
// ==========================================

// Reemplaza $_GET obsoleto
const URLParams = new Proxy(new URLSearchParams(window.location.search), {
    get: (searchParams, prop) => searchParams.get(prop)
});

// Debounce para evitar llamadas rápidas repetidas
function debounce(fn, delay) {
    let timeoutId;
    return (...args) => {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => fn.apply(this, args), delay);
    };
}

// Hash simple para comparar tracks sin cargar objetos completos
function trackHash(artist, title) {
    return `${artist.toLowerCase().trim()}|${title.toLowerCase().trim()}`;
}

// ==========================================
// CACHÉ PERSISTENTE CON TTL
// ==========================================

class CoverCache {
    constructor(prefix = 'cover_cache_') {
        this.prefix = prefix;
        this._cleanup();
    }

    _getKey(artist, title) {
        return `${this.prefix}${trackHash(artist, title)}`;
    }

    get(artist, title) {
        try {
            const key = this._getKey(artist, title);
            const item = localStorage.getItem(key);
            if (!item) return null;
            
            const { url, timestamp } = JSON.parse(item);
            if (Date.now() - timestamp > CONFIG.CACHE.TTL) {
                this.delete(artist, title);
                return null;
            }
            return url;
        } catch { return null; }
    }

    set(artist, title, url) {
        try {
            // Limpieza si excede límite
            const keys = Object.keys(localStorage).filter(k => k.startsWith(this.prefix));
            if (keys.length >= CONFIG.CACHE.MAX_ENTRIES) {
                // Eliminar el 20% más antiguo
                const oldest = keys
                    .map(k => ({ key: k, time: JSON.parse(localStorage[k]).timestamp }))
                    .sort((a, b) => a.time - b.time)
                    .slice(0, Math.floor(keys.length * 0.2));
                oldest.forEach(({ key }) => localStorage.removeItem(key));
            }
            
            const key = this._getKey(artist, title);
            localStorage.setItem(key, JSON.stringify({ url, timestamp: Date.now() }));
        } catch (e) {
            console.warn('Cache write failed:', e);
        }
    }

    delete(artist, title) {
        localStorage.removeItem(this._getKey(artist, title));
    }

    _cleanup() {
        // Limpieza inicial de entradas expiradas
        Object.keys(localStorage)
            .filter(k => k.startsWith(this.prefix))
            .forEach(key => {
                try {
                    const { timestamp } = JSON.parse(localStorage[key]);
                    if (Date.now() - timestamp > CONFIG.CACHE.TTL) {
                        localStorage.removeItem(key);
                    }
                } catch { localStorage.removeItem(key); }
            });
    }
}

const coverCache = new CoverCache();

// ==========================================
// REQUEST MANAGER CON CANCELACIÓN
// ==========================================

class RequestManager {
    constructor(maxConcurrent = CONFIG.PERFORMANCE.MAX_CONCURRENT) {
        this.maxConcurrent = maxConcurrent;
        this.active = 0;
        this.queue = [];
        this.controllers = new Map(); // Para abortar requests pendientes
    }

    _getKey(artist, title) {
        return `${artist.toLowerCase()}|${title.toLowerCase()}`;
    }

    async request(artist, title, fetchFn) {
        const key = this._getKey(artist, title);
        
        // Cancelar request previo para el mismo track
        if (this.controllers.has(key)) {
            this.controllers.get(key).abort();
            this.controllers.delete(key);
        }
        
        const controller = new AbortController();
        this.controllers.set(key, controller);

        return new Promise((resolve, reject) => {
            const execute = async () => {
                try {
                    this.active++;
                    const result = await fetchFn(controller.signal);
                    resolve(result);
                } catch (error) {
                    if (error.name === 'AbortError') {
                        resolve(null); // Cancelado intencionalmente
                    } else {
                        reject(error);
                    }
                } finally {
                    this.active--;
                    this.controllers.delete(key);
                    this._processQueue();
                }
            };

            if (this.active < this.maxConcurrent) {
                execute();
            } else {
                this.queue.push(execute);
            }
        });
    }

    _processQueue() {
        while (this.active < this.maxConcurrent && this.queue.length > 0) {
            const next = this.queue.shift();
            next();
        }
    }
}

const requestManager = new RequestManager();

// ==========================================
// MATCHING MEJORADO CON SCORING
// ==========================================

class TrackMatcher {
    static normalize(str) {
        return str.toLowerCase()
            .replace(/[^\w\s]/g, '') // Eliminar puntuación
            .replace(/\s+/g, ' ')
            .trim();
    }

    static extractPrimaryArtist(fullArtist) {
        // Prioridad: feat/ft > & > , > x/with
        const patterns = [
            /\s+(?:feat\.?|featuring)\s+.*/i,
            /\s+ft\.\s+.*/i,
            /\s+[&]\s+.*/i,
            /\s+,\s+.*/i,
            /\s+(?:x|vs\.?|with)\s+.*/i
        ];
        
        for (const pattern of patterns) {
            if (pattern.test(fullArtist)) {
                return fullArtist.split(pattern)[0].trim();
            }
        }
        return fullArtist;
    }

    static calculateConfidence(deezerTrack, searchArtist, searchTitle) {
        let score = 0;
        const maxScore = 10;

        // Matching de título (4 puntos)
        const normDeezerTitle = this.normalize(deezerTrack.title);
        const normSearchTitle = this.normalize(searchTitle).replace(/\s*[\(\[].*?[\)\]]\s*/g, '');
        
        if (normDeezerTitle === normSearchTitle) score += 4;
        else if (normDeezerTitle.includes(normSearchTitle) || normSearchTitle.includes(normDeezerTitle)) score += 3;
        else if (this._levenshteinDistance(normDeezerTitle, normSearchTitle) <= 2) score += 2;

        // Matching de artista (4 puntos)
        const normDeezerArtist = this.normalize(deezerTrack.artist.name);
        const normSearchArtist = this.normalize(searchArtist);
        const primarySearch = this.normalize(this.extractPrimaryArtist(searchArtist));
        
        if (normDeezerArtist === normSearchArtist) score += 4;
        else if (normDeezerArtist === primarySearch) score += 4;
        else if (normDeezerArtist.includes(primarySearch) || primarySearch.includes(normDeezerArtist)) score += 3;
        else if (normDeezerArtist.includes(normSearchArtist) || normSearchArtist.includes(normDeezerArtist)) score += 2;

        // Bonus por tipo de álbum (2 puntos)
        if (deezerTrack.album?.type === 'album') score += 2;
        else if (deezerTrack.album?.type === 'single') score += 1;

        return score / maxScore;
    }

    static _levenshteinDistance(a, b) {
        const matrix = Array.from({ length: b.length + 1 }, () => Array(a.length + 1).fill(0));
        for (let i = 0; i <= a.length; i++) matrix[0][i] = i;
        for (let j = 0; j <= b.length; j++) matrix[j][0] = j;
        
        for (let j = 1; j <= b.length; j++) {
            for (let i = 1; i <= a.length; i++) {
                const cost = a[i-1] === b[j-1] ? 0 : 1;
                matrix[j][i] = Math.min(
                    matrix[j][i-1] + 1,
                    matrix[j-1][i] + 1,
                    matrix[j-1][i-1] + cost
                );
            }
        }
        return matrix[b.length][a.length];
    }

    static isMatch(deezerTrack, searchArtist, searchTitle, minConfidence = CONFIG.MATCHING.MIN_CONFIDENCE) {
        return this.calculateConfidence(deezerTrack, searchArtist, searchTitle) >= minConfidence;
    }
}

// ==========================================
// MOTOR DE PORTADAS OPTIMIZADO
// ==========================================

async function fetchCover(artist, title, options = {}) {
    const { priority = 'normal', skipCache = false } = options;
    
    // 1. Verificar caché primero (rápido)
    if (!skipCache) {
        const cached = coverCache.get(artist, title);
        if (cached) return cached;
    }

    // 2. Función de fetch con reintentos
    const fetchWithRetry = async (signal, fetchFn, retries = CONFIG.API.MAX_RETRIES) => {
        for (let i = 0; i <= retries; i++) {
            try {
                return await fetchFn(signal);
            } catch (error) {
                if (i === retries || error.name === 'AbortError') throw error;
                await new Promise(res => setTimeout(res, 500 * (i + 1))); // Backoff exponencial
            }
        }
    };

    // 3. Estrategia multi-fuente con prioridad
    const strategies = [
        () => fetchWithRetry(null, signal => _fetchDeezerStrict(artist, title, signal)),
        () => {
            const primary = TrackMatcher.extractPrimaryArtist(artist);
            return primary !== artist 
                ? fetchWithRetry(null, signal => _fetchDeezerStrict(primary, title, signal))
                : Promise.resolve(null);
        },
        () => fetchWithRetry(null, signal => _fetchDeezerByTitle(title, artist, signal)),
        () => _fetchItunesValidated(artist, title)
    ];

    // 4. Ejecutar estrategias secuencialmente
    for (const strategy of strategies) {
        try {
            const result = await strategy();
            if (result) {
                coverCache.set(artist, title, result);
                return result;
            }
        } catch (error) {
            console.debug('Strategy failed:', error);
            // Continuar con la siguiente estrategia
        }
    }

    return null;
}

async function _fetchDeezerStrict(artist, title, signal) {
    const query = `artist:"${artist}" track:"${title}"`;
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=20&appid=${CONFIG.API.DEEZER_APP_ID}`;
    
    const response = await fetch(url, { signal, headers: { 'Accept': 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    
    const data = await response.json();
    return _selectBestCover(data.data, artist, title);
}

async function _fetchDeezerByTitle(title, fallbackArtist, signal) {
    const query = `track:"${title}"`;
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=30&appid=${CONFIG.API.DEEZER_APP_ID}`;
    
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    
    const data = await response.json();
    // Filtrar por matching estricto antes de seleccionar
    const filtered = data.data?.filter(track => 
        TrackMatcher.isMatch(track, fallbackArtist, title, 0.8)
    ) || [];
    
    return _selectBestCover(filtered, fallbackArtist, title);
}

function _selectBestCover(tracks, artist, title) {
    if (!tracks?.length) return null;

    // Calcular confianza para cada track y ordenar
    const scored = tracks
        .map(track => ({
            track,
            confidence: TrackMatcher.calculateConfidence(track, artist, title),
            isAlbum: track.album?.type === 'album'
        }))
        .filter(item => item.confidence >= CONFIG.MATCHING.MIN_CONFIDENCE)
        .sort((a, b) => {
            // Prioridad: confianza > álbum > posición original
            if (b.confidence !== a.confidence) return b.confidence - a.confidence;
            if (b.isAlbum !== a.isAlbum) return b.isAlbum ? 1 : -1;
            return 0;
        });

    return scored[0]?.track?.album?.cover_xl || null;
}

async function _fetchItunesValidated(artist, title) {
    try {
        const query = encodeURIComponent(`${artist} ${title}`);
        const url = `https://itunes.apple.com/search?term=${query}&entity=song&limit=15&media=music`;
        
        const response = await fetch(url, { 
            signal: AbortSignal.timeout(CONFIG.API.TIMEOUT),
            headers: { 'Accept': 'application/json' }
        });
        
        const data = await response.json();
        if (!data.results?.length) return null;

        // Filtros estrictos
        const badTerms = [
            'greatest hits', 'best of', 'lo mejor', 'éxitos', 'recopilatorio',
            'collection', 'essential', 'platinum', 'gold', 'the very best',
            'live album', 'concert', 'remix', 'karaoke'
        ];

        for (const track of data.results) {
            const album = (track.collectionName || '').toLowerCase();
            const trackArtist = (track.artistName || '').toLowerCase();
            const trackTitle = (track.trackName || '').toLowerCase();
            
            // Rechazar compilaciones
            if (badTerms.some(term => album.includes(term))) continue;
            
            // Validar matching de artista y título
            if (!TrackMatcher.isMatch(
                { artist: { name: track.artistName }, title: track.trackName, album: { type: 'album' }},
                artist, title, 0.75
            )) continue;
            
            // Retornar imagen de alta calidad
            return track.artworkUrl100?.replace('100x100', '600x600') || null;
        }
    } catch (error) {
        if (error.name !== 'AbortError') console.debug('iTunes fetch failed:', error);
    }
    return null;
}

// ==========================================
// SINCRONIZACIÓN OPTIMIZADA
// ==========================================

let lastTrackHash = '';
let syncTimeout = null;

const debouncedSync = debounce(async function() {
    await syncPlayerData();
}, CONFIG.PERFORMANCE.DEBOUNCE_MS);

async function syncPlayerData() {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station}/current_song`, {
            headers: { 'Accept': 'application/json' },
            cache: 'no-store'
        });
        
        const current = await response.json();
        getLiveStatus(current);

        const newHash = trackHash(current.artist.name, current.title);
        
        // Evitar procesamiento si no hay cambios
        if (newHash === lastTrackHash) return;
        
        const isFirstLoad = !lastTrackHash;
        lastTrackHash = newHash;

        // 1. Actualizar texto inmediatamente (sin esperar portada)
        $("#api_lfm_current_song1").html(
            `<strong>${escapeHtml(current.artist.name)}</strong><br>${escapeHtml(current.title)}`
        );

        // 2. Mostrar portada de caché o fallback inmediatamente
        const cachedCover = coverCache.get(current.artist.name, current.title);
        const stationImg = $("#station_logo").attr('src');
        const displayCover = cachedCover || (isFirstLoad ? stationImg : null);
        
        if (displayCover) {
            updateCoverImages(displayCover, current.title, current.artist.name);
            updateMediaSession(current.title, current.artist.name, displayCover);
        }

        // 3. Cargar portada real en background (no bloqueante)
        if (!cachedCover) {
            // Usar requestIdleCallback para no interferir con la UI
            if ('requestIdleCallback' in window) {
                requestIdleCallback(() => {
                    fetchCover(current.artist.name, current.title).then(url => {
                        if (url && url !== displayCover) {
                            updateCoverImages(url, current.title, current.artist.name);
                            updateMediaSession(current.title, current.artist.name, url);
                        }
                    });
                }, { timeout: CONFIG.PERFORMANCE.IDLE_TIMEOUT });
            } else {
                // Fallback para navegadores antiguos
                setTimeout(() => {
                    fetchCover(current.artist.name, current.title).then(url => {
                        if (url && url !== displayCover) {
                            updateCoverImages(url, current.title, current.artist.name);
                            updateMediaSession(current.title, current.artist.name, url);
                        }
                    });
                }, 100);
            }
        }

        // 4. Cargar historial solo si cambió la canción
        if (!isFirstLoad) {
            load_last_song(station);
        }

    } catch (error) {
        if (error.name !== 'AbortError') {
            console.error("Sync error:", error);
        }
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function updateMediaSession(title, artist, artwork) {
    if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
            title, artist,
            artwork: [{ src: artwork, sizes: "600x600", type: "image/jpeg" }]
        });
    }
}

// ==========================================
// HISTORIAL CON LAZY LOADING
// ==========================================

let lastSongCache = null;

async function load_last_song(station_name) {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`, {
            headers: { 'Accept': 'application/json' }
        });
        const data = await response.json();

        // Verificar si realmente hay cambios
        const currentHash = JSON.stringify(data.slice(0, 3)); // Comparar solo las 3 más recientes
        if (currentHash === lastSongCache) return;
        lastSongCache = currentHash;

        data.shift(); // Remover canción actual
        if (!data[0]) return;

        const song = data[0];
        const fallback = $("#station_logo").attr('src');
        
        // Insertar con fallback inmediato
        const imgToUse = coverCache.get(song.artist.name, song.title) || fallback;
        prependTemplate("#song_row", 1, song.artist.name, song.title, song.type === "jingle", imgToUse);

        // Cargar portada real en background con prioridad baja
        if (!coverCache.get(song.artist.name, song.title)) {
            if ('requestIdleCallback' in window) {
                requestIdleCallback(() => {
                    fetchCover(song.artist.name, song.title, { priority: 'low' }).then(url => {
                        if (url) {
                            $('#song_row').children().first().find('img').attr('src', url);
                        }
                    });
                });
            }
        }

    } catch (error) {
        console.error("Error loading history:", error);
    }
}

// Para carga inicial del historial completo: cargar solo las primeras 5 portadas, el resto bajo demanda
async function load_last_songs_fully(station_name) {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`);
        const full_data = await response.json();
        
        lastSongCache = JSON.stringify(full_data.slice(0, 3));
        full_data.shift();

        const fallback = $("#station_logo").attr("src");
        const coverPromises = [];

        // Insertar todos los elementos con fallback
        full_data.forEach((song, index) => {
            const cached = coverCache.get(song.artist.name, song.title);
            const imgToUse = cached || fallback;
            appendTemplate("#song_row", index + 2, song.artist.name, song.title, song.type === "jingle", imgToUse);
            
            // Solo precargar las primeras 5 portadas, el resto bajo scroll
            if (!cached && index < 5) {
                coverPromises.push(
                    fetchCover(song.artist.name, song.title, { priority: 'low' }).then(url => {
                        if (url) {
                            $(`#song_row`).children().eq(index).find('img').attr('src', url);
                        }
                    })
                );
            }
        });

        // Lazy load para el resto: observar cuando entren en viewport
        if ('IntersectionObserver' in window && full_data.length > 5) {
            const observer = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        const img = entry.target;
                        const song = full_data[Array.from(img.closest('#song_row').children).indexOf(img.closest('div'))];
                        if (song && !coverCache.get(song.artist.name, song.title)) {
                            fetchCover(song.artist.name, song.title).then(url => {
                                if (url) img.src = url;
                            });
                            observer.unobserve(img);
                        }
                    }
                });
            }, { rootMargin: '100px' });

            $('#song_row img[src*="fallback"], #song_row img[src*="{{cover}}"]').each(function() {
                observer.observe(this);
            });
        }

    } catch (error) {
        console.error("Error loading full history:", error);
    }
}

// ==========================================
// INICIALIZACIÓN
// ==========================================

$(function() {
    if (typeof station !== 'undefined' && station) {
        crawleLautApi(station);
        syncPlayerData(); // Carga inicial
        
        // Reemplazar setInterval por polling inteligente
        setupSmartPolling();
    }
});

function setupSmartPolling() {
    // Polling con verificación de visibilidad y actividad
    const poll = async () => {
        // No pollear si la pestaña está oculta (ahorro de recursos)
        if (document.hidden) {
            setTimeout(poll, 30000); // Polling lento en background
            return;
        }
        
        await debouncedSync();
        setTimeout(poll, 8000); // Intervalo normal cuando está visible
    };
    
    // Escuchar cambios de visibilidad para ajustar frecuencia
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            // Refrescar inmediatamente al volver a la pestaña
            debouncedSync();
        }
    });
    
    poll();
}
