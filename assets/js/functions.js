// ==========================================
// VARIABLES GLOBALES (MANTENIDAS)
// ==========================================

// Mantener $_GET original por compatibilidad
function $_GET(param) {
    var vars = {};
    window.location.href.replace(location.hash, '').replace(
        /[?&]+([^=&]+)=?([^&]*)?/gi,
        function (m, key, value) {
            vars[key] = value !== undefined ? value : '';
        }
    );
    if (param) return vars[param] ? vars[param] : null;
    return vars;
}

// Variables que DEBEN existir (definir por defecto si no están)
window.station = window.station || $_GET('station') || 'tu_estacion_por_defecto';
window.color = window.color || '333';
window.cover = window.cover !== undefined ? window.cover : true;
window.badges = window.badges !== undefined ? window.badges : true;
window.sender = window.sender || 'Laut.fm';
window.live = window.live || null;
window.song_str = window.song_str || '';
window.last_song_data_cache = window.last_song_data_cache || [];

// ==========================================
// CONFIGURACIÓN DE OPTIMIZACIÓN (NUEVO)
// ==========================================
const OPTIMIZE = {
    ENABLE_CACHE: true,           // Activar caché localStorage
    CACHE_TTL_HOURS: 24,          // Duración del caché
    MAX_CONCURRENT_REQUESTS: 2,   // Peticiones simultáneas máximas
    API_TIMEOUT_MS: 4000,         // Timeout para APIs
    MIN_MATCH_CONFIDENCE: 0.75,   // Confianza mínima para aceptar portada
    USE_IDLE_CALLBACK: true       // Usar requestIdleCallback si está disponible
};

// ==========================================
// CACHÉ SIMPLE CON LOCALSTORAGE (COMPATIBLE)
// ==========================================

const CoverCache = (function() {
    const PREFIX = 'lfm_cover_';
    
    function _getKey(artist, title) {
        return PREFIX + (artist + '||' + title).toLowerCase().replace(/[^a-z0-9]/g, '_');
    }
    
    function _isExpired(timestamp) {
        return Date.now() - timestamp > (OPTIMIZE.CACHE_TTL_HOURS * 60 * 60 * 1000);
    }
    
    return {
        get: function(artist, title) {
            if (!OPTIMIZE.ENABLE_CACHE) return null;
            try {
                const key = _getKey(artist, title);
                const raw = localStorage.getItem(key);
                if (!raw) return null;
                const data = JSON.parse(raw);
                if (_isExpired(data.ts)) {
                    localStorage.removeItem(key);
                    return null;
                }
                return data.url;
            } catch(e) { return null; }
        },
        set: function(artist, title, url) {
            if (!OPTIMIZE.ENABLE_CACHE) return;
            try {
                const key = _getKey(artist, title);
                localStorage.setItem(key, JSON.stringify({ url: url, ts: Date.now() }));
            } catch(e) {
                // Si localStorage está lleno, limpiar entradas antiguas
                if (e.name === 'QuotaExceededError') {
                    Object.keys(localStorage)
                        .filter(k => k.startsWith(PREFIX))
                        .slice(0, 100)
                        .forEach(k => localStorage.removeItem(k));
                }
            }
        }
    };
})();

// ==========================================
// COLA DE PETICIONES (EVITAR SATURACIÓN)
// ==========================================

const RequestQueue = (function() {
    let active = 0;
    const queue = [];
    const pending = {}; // Para evitar duplicados
    
    function process() {
        while (active < OPTIMIZE.MAX_CONCURRENT_REQUESTS && queue.length > 0) {
            active++;
            const task = queue.shift();
            task().finally(() => { active--; process(); });
        }
    }
    
    return {
        add: function(key, fn) {
            // Si ya hay una petición pendiente para esta clave, devolver esa promesa
            if (pending[key]) return pending[key];
            
            return new Promise((resolve, reject) => {
                const execute = () => fn()
                    .then(result => { delete pending[key]; resolve(result); })
                    .catch(err => { delete pending[key]; reject(err); });
                
                queue.push(execute);
                pending[key] = execute(); // Iniciar inmediatamente si hay cupo
                process();
            });
        },
        cancel: function(key) {
            if (pending[key]) {
                // Marcamos para que se ignore el resultado
                pending[key] = Promise.resolve(null);
            }
        }
    };
})();

// ==========================================
// FUNCIONES EXISTENTES (MANTENIDAS CON MEJORAS)
// ==========================================

function extractPrimaryArtist(fullArtist) {
    if (!fullArtist) return '';
    const separators = [
        /\s+[&]\s+/i, /\s+feat\.?\s+/i, /\s+ft\.?\s+/i,
        /\s+featuring\s+/i, /\s+,\s+/, /\s+x\s+/i,
        /\s+vs\.?\s+/i, /\s+with\s+/i
    ];
    for (const sep of separators) {
        const parts = fullArtist.split(sep);
        if (parts.length > 1) return parts[0].trim();
    }
    return fullArtist.trim();
}

function artistMatches(deezerArtist, searchArtist) {
    if (!deezerArtist || !searchArtist) return false;
    const a = deezerArtist.toLowerCase().trim();
    const b = searchArtist.toLowerCase().trim();
    if (a === b) return true;
    if (a.includes(b) || b.includes(a)) return true;
    const primaryB = extractPrimaryArtist(searchArtist).toLowerCase();
    if (a.includes(primaryB) || primaryB.includes(a)) return true;
    return false;
}

function coverKey(artist, title) {
    return (artist + "||" + title).toLowerCase();
}

// ==========================================
// FETCH DE PORTADAS (OPTIMIZADO PERO COMPATIBLE)
// ==========================================

async function fetchDeezerCover(artist, title) {
    if (!artist || !title) return null;
    
    const key = coverKey(artist, title);
    
    // 1. Verificar caché primero
    const cached = CoverCache.get(artist, title);
    if (cached) return cached;
    
    // 2. Usar cola para limitar peticiones simultáneas
    return RequestQueue.add(key, async () => {
        try {
            const result = await _fetchCoverMultiStrategy(artist, title);
            if (result) CoverCache.set(artist, title, result);
            return result;
        } catch (e) {
            console.debug('Cover fetch error:', e);
            return null;
        }
    });
}

async function _fetchCoverMultiStrategy(artist, title) {
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
    const primaryArtist = extractPrimaryArtist(artist);
    
    // Estrategia 1: Búsqueda exacta artista + título
    let result = await _fetchFromDeezer(artist, cleanTitle);
    if (result) return result;
    
    // Estrategia 2: Intentar con artista principal si era diferente
    if (primaryArtist && primaryArtist !== artist) {
        result = await _fetchFromDeezer(primaryArtist, cleanTitle);
        if (result) return result;
    }
    
    // Estrategia 3: Solo por título (con validación estricta de artista)
    result = await _fetchFromDeezerTrackOnly(cleanTitle, artist);
    if (result) return result;
    
    // Estrategia 4: Fallback a iTunes
    return await fetchItunesSafeCover(artist, title);
}

async function _fetchFromDeezer(artist, title) {
    return new Promise((resolve) => {
        const query = `artist:"${artist}" track:"${title}"`;
        const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=10&appid=518642`;
        
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), OPTIMIZE.API_TIMEOUT_MS);
        
        fetch(url, { signal: controller.signal })
            .then(res => {
                clearTimeout(timeout);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(data => resolve(_pickBestCover(data, artist, title)))
            .catch(() => { clearTimeout(timeout); resolve(null); });
    });
}

async function _fetchFromDeezerTrackOnly(title, originalArtist) {
    return new Promise((resolve) => {
        const query = `track:"${title}"`;
        const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=20&appid=518642`;
        
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), OPTIMIZE.API_TIMEOUT_MS);
        
        fetch(url, { signal: controller.signal })
            .then(res => {
                clearTimeout(timeout);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(data => {
                // Filtrar resultados con matching estricto del artista
                const filtered = (data.data || []).filter(track => 
                    artistMatches(track.artist?.name, originalArtist)
                );
                if (filtered.length > 0) {
                    data.data = filtered;
                }
                resolve(_pickBestCover(data, originalArtist, title));
            })
            .catch(() => { clearTimeout(timeout); resolve(null); });
    });
}

function _pickBestCover(data, artist, title) {
    if (!data || !data.data || data.data.length === 0) return null;
    
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim().toLowerCase();
    let bestMatch = null;
    let albumMatch = null;
    let anyMatch = null;
    
    for (const track of data.data) {
        if (!track.album?.cover_xl) continue;
        
        const trackTitle = (track.title || '').toLowerCase();
        const titleMatch = trackTitle.includes(cleanTitle) || cleanTitle.includes(trackTitle);
        const artistMatch = artistMatches(track.artist?.name, artist);
        
        if (!titleMatch) continue;
        
        // Coincidencia perfecta: título + artista + álbum
        if (artistMatch && track.album.type === 'album') {
            return track.album.cover_xl;
        }
        
        // Guardar mejores alternativas por prioridad
        if (track.album.type === 'album' && !albumMatch) {
            albumMatch = track.album.cover_xl;
        }
        if (artistMatch && track.album.type === 'single' && !bestMatch) {
            bestMatch = track.album.cover_xl;
        }
        if (artistMatch && !anyMatch) {
            anyMatch = track.album.cover_xl;
        }
    }
    
    // Retornar por orden de preferencia
    return albumMatch || bestMatch || anyMatch;
}

async function fetchItunesSafeCover(artist, title) {
    return new Promise((resolve) => {
        const query = encodeURIComponent((artist || '') + ' ' + (title || ''));
        const url = `https://itunes.apple.com/search?term=${query}&entity=song&limit=10`;
        
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), OPTIMIZE.API_TIMEOUT_MS);
        
        fetch(url, { signal: controller.signal })
            .then(res => res.json())
            .then(data => {
                clearTimeout(timeout);
                if (!data.results || data.results.length === 0) {
                    resolve(null);
                    return;
                }
                
                const badWords = ['greatest hits', 'best of', 'lo mejor de', 'los exitos', 
                    'grandes exitos', 'recopilatorio', 'coleccion', 'collection', 'essential', 
                    'platinum', 'gold', 'number ones', 'the very best', 'icon', 'legend'];
                
                // Buscar primero resultados válidos
                for (const track of data.results) {
                    const album = (track.collectionName || '').toLowerCase();
                    const isBad = badWords.some(word => album.includes(word));
                    if (track.artworkUrl100 && !isBad) {
                        resolve(track.artworkUrl100.replace('100x100', '600x600'));
                        return;
                    }
                }
                // Fallback al primero si no hay mejores opciones
                const first = data.results[0];
                resolve(first.artworkUrl100 ? first.artworkUrl100.replace('100x100', '600x600') : null);
            })
            .catch(() => { clearTimeout(timeout); resolve(null); });
    });
}

// Función updateCoverImages original (mantenida)
function updateCoverImages(img_url, title, artist) {
    if (!img_url) return;
    const altText = `${title || ''}, ${artist || ''}`;
    $("#cover-background, #cover").attr({ 
        src: img_url, 
        alt: altText, 
        width: 320, 
        height: 320 
    }).css('opacity', 1); // Asegurar visibilidad
}

// ==========================================
// FUNCIONES LAUT.FM (MANTENIDAS SIN CAMBIOS)
// ==========================================

function getLiveStatus(json_song) {
    if (json_song && json_song['live']) {
        if (window.live != json_song['live'].toString()) {
            if (json_song['live'] == true) { 
                $('#live p i').removeClass('notLive').addClass('blink-2'); 
                $('#live p span').html('On Live'); 
            } else { 
                $('#live p i').removeClass('blink-2').addClass('notLive'); 
                $('#live p span').html('Off Live'); 
            }
            window.live = json_song['live'].toString();
        }
    }
}

function setDisplayName(apiData) { 
    if (apiData?.display_name) $("#api_lfm_display_name").html(apiData.display_name); 
}

function handleApiError(_function) { 
    try { if (typeof _function === 'function') _function(); } catch (e) { console.error(e); } 
}

function setStationInformation(apiData) {
    if (!apiData) return;
    $("#station_logo").attr('src', apiData.images?.station_640x640 || apiData.images?.station_120x120 || '');
    $("#station_displayname").html(apiData.display_name || '');
    
    handleApiError(() => {
        if (apiData.third_parties?.facebook?.page) {
            $("#fb-link").attr('href', apiData.third_parties.facebook.page);
        } else { $("#fb-link").hide(); }
    });
    handleApiError(() => {
        if (apiData.third_parties?.twitter?.name) {
            $("#tw-link").attr('href', "https://twitter.com/" + apiData.third_parties.twitter.name);
        } else { $("#tw-link").hide(); }
    });
    handleApiError(() => {
        if (apiData.third_parties?.instagram?.name) {
            $("#ig-link").attr('href', "https://instagram.com/" + apiData.third_parties.instagram.name);
        } else { $("#ig-link").hide(); }
    });
}

function changeFavicon(apiData) {
    if (!apiData?.images?.station) return;
    document.head = document.head || document.getElementsByTagName('head')[0];
    let link = document.createElement('link'), oldLink = document.getElementById('dynamic-favicon');
    link.id = 'dynamic-favicon'; link.rel = 'shortcut icon'; link.href = apiData.images.station;
    if (oldLink) document.head.removeChild(oldLink);
    document.head.appendChild(link);
}

function createWebApp(apiData) {
    if (!apiData?.images) return;
    const setMeta = (id, tag, attrs) => {
        let el = document.getElementById(id);
        if (!el) { el = document.createElement(tag); el.id = id; document.head.appendChild(el); }
        Object.keys(attrs).forEach(key => { 
            if(key === 'content' || key === 'href') el[key] = attrs[key]; 
            else el.setAttribute(key, attrs[key]); 
        });
    };
    setMeta('dynamic-webapp-1', 'link', { rel: 'icon', type: 'image/png', sizes: '96x96', href: apiData.images.station_120x120 });
    setMeta('dynamic-webapp-2', 'link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: apiData.images.station_80x80 });
    setMeta('dynamic-webapp-3', 'meta', { name: 'theme-color', content: '#' + (window.color || '333') });
    setMeta('dynamic-webapp-4', 'link', { rel: 'apple-touch-icon', sizes: '180x180', href: apiData.images.station });
    setMeta('dynamic-webapp-5', 'meta', { name: 'msapplication-TileColor', content: '#' + (window.color || '333') });
    setMeta('dynamic-webapp-6', 'meta', { name: 'msapplication-TileImage', content: apiData.images.station });
    setMeta('dynamic-webapp-7', 'link', { rel: 'shortcut icon', sizes: '1024x1024', href: apiData.images.station_640x640 });
}

function crawleLautApi(station_name) {
    if (!station_name) return;
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
        setDisplayName(data); 
        changeFavicon(data); 
        createWebApp(data);
        document.title = (data.display_name || 'Radio').toUpperCase() + " - PLAYER";
        if (typeof window.station_info !== 'undefined' && window.station_info) setStationInformation(data);
    }).fail(function() {
        console.warn('No se pudo cargar la información de la estación');
    });
}

// ==========================================
// REPRODUCTOR (MANTENIDO)
// ==========================================

function audiobtn(autoplay, station) {
    if (!station) return;
    let aud = $('audio')[0];
    if (!aud) return;
    aud.src = 'https://stream.laut.fm/' + station;
    aud.title = (window.sender || '') + ' - LIVE';
    if (autoplay) { 
        aud.play().catch(() => {}); // Ignorar error de autoplay
        $('.play-pause').removeClass('fa-play').addClass('fa-stop'); 
        $('.icon.audio').removeClass('hidden'); 
    }
    $('.playbtn').off('click').on('click', function () {
        if (aud.paused) { aud.play().catch(() => {}); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); }
        else { aud.pause(); $('.play-pause').removeClass('fa-stop').addClass('fa-play'); $('.icon.audio').addClass('hidden'); }
    });
    $('.mutebtn').off('click').on('click', function () {
        if (aud.muted == false) { aud.muted = true; $('.mute-unmute').removeClass('fa-volume-up').addClass('fa-volume-mute').addClass('muted'); }
        else { aud.muted = false; $('.mute-unmute').removeClass('fa-volume-mute').removeClass('muted').addClass('fa-volume-up'); }
    });
}

function getWidth() {
    let wrapper = $("#nowplaying").width();
    let playing = $("#api_lfm_display_name").width() + $("#nowplaying span").width();
    $("#api_lfm_current_song1").width(wrapper - playing);
}

// ==========================================
// SINCRONIZACIÓN OPTIMIZADA (COMPATIBLE)
// ==========================================

let currentTrackStr = "";
let syncInProgress = false;

async function syncPlayerData() {
    // Evitar ejecuciones simultáneas
    if (syncInProgress) return;
    syncInProgress = true;
    
    try {
        const response = await fetch(`https://api.laut.fm/station/${window.station}/current_song`, {
            cache: 'no-store',
            headers: { 'Accept': 'application/json' }
        });
        
        if (!response.ok) throw new Error('API error');
        const current = await response.json();
        
        getLiveStatus(current);

        const newTrackStr = `${current.title || ''} - ${current.artist?.name || ''}`;
        if (currentTrackStr === newTrackStr) { syncInProgress = false; return; }

        const isFirstLoad = (currentTrackStr === "");
        currentTrackStr = newTrackStr;
        window.song_str = (current.title || '') + " " + (current.artist?.name || '');
        
        const station_img = $("#station_logo").attr('src') || "";

        // 1. Actualizar texto inmediatamente
        $("#api_lfm_current_song1").html(
            "<strong>" + (current.artist?.name || 'Desconocido') + "</strong><br>" + (current.title || 'Sin título')
        );

        // 2. Mostrar portada de caché o fallback inmediatamente
        const cachedCover = CoverCache.get(current.artist?.name, current.title);
        
        if (cachedCover) {
            updateCoverImages(cachedCover, current.title, current.artist?.name);
            _updateMediaSession(current.title, current.artist?.name, cachedCover);
        } else if (isFirstLoad) {
            updateCoverImages(station_img, current.title, current.artist?.name);
            _updateMediaSession(current.title, current.artist?.name, station_img);
        }
        // Si no es primera carga y no hay caché: mantener portada anterior (sin flash)

        // 3. Cargar portada real en background (no bloqueante)
        if (!cachedCover) {
            const loadCover = () => {
                fetchDeezerCover(current.artist?.name, current.title).then(realCoverUrl => {
                    if (realCoverUrl && realCoverUrl !== station_img) {
                        updateCoverImages(realCoverUrl, current.title, current.artist?.name);
                        _updateMediaSession(current.title, current.artist?.name, realCoverUrl);
                    }
                });
            };
            
            if (OPTIMIZE.USE_IDLE_CALLBACK && 'requestIdleCallback' in window) {
                requestIdleCallback(loadCover, { timeout: 2000 });
            } else {
                setTimeout(loadCover, 100);
            }
        }

        if (!isFirstLoad && typeof load_last_song === 'function') {
            load_last_song(window.station);
        }

    } catch (error) { 
        console.debug("Sync error (no crítico):", error.message); 
    } finally {
        syncInProgress = false;
    }
}

function _updateMediaSession(title, artist, artwork) {
    if ('mediaSession' in navigator && title && artist) {
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: title,
                artist: artist,
                artwork: [{ src: artwork, sizes: "600x600", type: "image/jpeg" }]
            });
        } catch(e) {}
    }
}

// ==========================================
// HISTORIAL (MANTENIDO CON PEQUEÑAS MEJORAS)
// ==========================================

async function load_last_song(station_name) {
    if (!station_name) return;
    
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`);
        const part_data = await response.json();

        // Verificación simple de cambios
        const currentHash = JSON.stringify(part_data.slice(0, 2));
        if (currentHash === window._lastHistoryHash) return;
        window._lastHistoryHash = currentHash;

        part_data.shift(); // Remover canción actual
        if (!part_data[0]) return;

        $("#song_row div.col-md-4:last-child").remove();
        
        if (!window.cover) {
            $("#song_row").children().each(function () {
                $(".track_nr", this).text(parseInt($(".track_nr", this).text(), 10) + 1);
            });
        }

        const song = part_data[0];
        const fallback = $("#station_logo").attr('src');
        const cached = window.cover ? CoverCache.get(song.artist?.name, song.title) : null;
        const imgToUse = (window.cover && cached) ? cached : (window.cover ? fallback : false);

        if (typeof prependTemplate === 'function') {
            prependTemplate("#song_row", 1, song.artist?.name || '', song.title || '', song.type === "jingle", imgToUse);
        }

        // Cargar portada real en background si no está en caché
        if (window.cover && !cached) {
            const loadCover = () => {
                fetchDeezerCover(song.artist?.name, song.title).then(img_url => {
                    if (img_url) {
                        $('#song_row').children().first().find('img').attr('src', img_url);
                    }
                });
            };
            if (OPTIMIZE.USE_IDLE_CALLBACK && 'requestIdleCallback' in window) {
                requestIdleCallback(loadCover);
            } else {
                setTimeout(loadCover, 150);
            }
        }

    } catch (error) { console.debug("Error cargando última canción:", error); }
    
    if ($('[data-toggle="popover"]').length && $.fn.popover) {
        $('[data-toggle="popover"]').popover({ trigger: 'focus', html: true });
    }
}

async function load_last_songs_fully(station_name) {
    if (!station_name) return;
    
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`);
        const full_data = await response.json();

        window._lastHistoryHash = JSON.stringify(full_data.slice(0, 2));
        full_data.shift();

        const fallback = $("#station_logo").attr("src");
        const coverPromises = [];

        // Insertar elementos con fallback inmediato
        full_data.forEach((song, index) => {
            const cached = window.cover ? CoverCache.get(song.artist?.name, song.title) : null;
            const imgToUse = (window.cover && cached) ? cached : (window.cover ? fallback : false);
            
            if (typeof appendTemplate === 'function') {
                appendTemplate("#song_row", index + 2, song.artist?.name || '', song.title || '', song.type === "jingle", imgToUse);
            }
            
            // Precargar solo las primeras 3 portadas, el resto bajo demanda
            if (window.cover && !cached && index < 3) {
                coverPromises.push(
                    fetchDeezerCover(song.artist?.name, song.title).then(img_url => {
                        if (img_url) {
                            $(`#song_row`).children().eq(index).find('img').attr('src', img_url);
                        }
                    })
                );
            }
        });

    } catch (error) {
        console.debug(`Error cargando historial:`, error);
    }
    
    if ($('[data-toggle="popover"]').length && $.fn.popover) {
        $('[data-toggle="popover"]').popover({ trigger: 'focus', html: true });
    }
}

// ==========================================
// TEMPLATES (MANTENIDOS SIN CAMBIOS)
// ==========================================

function appendTemplate(append_selector, track_nr, artist, title, jingle = false, cover_url = false) {
    if (!$(append_selector).length) return;
    let template = !cover_url ? "#song_detailed" : "#song_detailed_cover";
    if (!$(template).length) return; // Si no existe el template, salir
    
    let appended = $(append_selector).append(
        $(template).html()
            .replace("{{track_nr}}", track_nr)
            .replace("{{artist}}", artist || '')
            .replace("{{title}}", title || '')
    );
    if (cover_url) appended.find('[src*="{{cover}}"]').each(function () { $(this).attr("src", cover_url); });
    if (typeof replaceInPopover === 'function') replaceInPopover(appended, { artist: artist, title: title, jingle: jingle });
}

function prependTemplate(prepend_selector, track_nr, artist, title, jingle = false, cover_url = false) {
    if (!$(prepend_selector).length) return;
    let template = !cover_url ? "#song_detailed" : "#song_detailed_cover";
    if (!$(template).length) return;
    
    let prepended = $(prepend_selector).prepend(
        $(template).html()
            .replace("{{track_nr}}", track_nr)
            .replace("{{artist}}", artist || '')
            .replace("{{title}}", title || '')
    );
    if (cover_url) prepended.find('[src*="{{cover}}"]').each(function () { $(this).attr("src", cover_url); });
    if (typeof replaceInPopover === 'function') replaceInPopover(prepended, { artist: artist, title: title, jingle: jingle });
}

function replaceInPopover(DOMElement, data) {
    if (!DOMElement?.length) return;
    DOMElement.find('[title*="{{artist}}"]').each(function () { $(this).attr("title", data.artist || ''); });
    DOMElement.find('[data-content*="{{title}}"]').each(function () {
        let content = data.title || '';
        if (typeof window.badges !== 'undefined' && window.badges) {
            content += '<br /><span class="badge badge-pill ' + (data.jingle ? 'badge-info">Jingle' : 'badge-danger">Musik') + '</span>';
        }
        $(this).attr("data-content", content);
    });
}

// ==========================================
// INICIALIZACIÓN (COMPATIBLE + MEJORAS)
// ==========================================

$(function () {
    // Asegurar que jQuery está listo
    if (typeof window.station !== 'undefined' && window.station) {
        // Inicializar reproductor si existe la función
        if (typeof audiobtn === 'function') {
            audiobtn(false, window.station);
        }
        
        crawleLautApi(window.station);
        syncPlayerData(); // Carga inicial
        
        // Configurar polling inteligente
        _setupSmartPolling();
    }
    
    // Recalcular anchos al redimensionar
    $(window).on('resize', function() {
        if (typeof getWidth === 'function') getWidth();
    });
});

function _setupSmartPolling() {
    let pollInterval = 8000;
    
    const poll = async () => {
        // Reducir frecuencia si la pestaña está oculta
        if (document.hidden) {
            pollInterval = 30000;
        } else {
            pollInterval = 8000;
        }
        
        await syncPlayerData();
        setTimeout(poll, pollInterval);
    };
    
    // Refrescar al volver a la pestaña
    document.addEventListener('visibilitychange', function() {
        if (!document.hidden && typeof syncPlayerData === 'function') {
            syncPlayerData();
        }
    });
    
    poll();
}
