// ==========================================
// VARIABLES GLOBALES
// ==========================================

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

// ==========================================
// EXTRACTOR DE ARTISTA PRINCIPAL
// ==========================================

function extractPrimaryArtist(fullArtist) {
    const separators = [
        /\s+[&]\s+/i,           // " & "
        /\s+feat\.?\s+/i,       // "feat." / "feat "
        /\s+ft\.?\s+/i,         // "ft." / "ft "
        /\s+featuring\s+/i,     // "featuring"
        /\s+,\s+/,              // ", "
        /\s+x\s+/i,             // " x " (colaboraciones)
        /\s+vs\.?\s+/i,         // "vs." / "vs "
        /\s+with\s+/i           // "with"
    ];

    for (const sep of separators) {
        const match = fullArtist.split(sep);
        if (match.length > 1) {
            return match[0].trim();
        }
    }
    return fullArtist;
}

// Comparación flexible de artistas
function artistMatches(deezerArtist, searchArtist) {
    const a = deezerArtist.toLowerCase().trim();
    const b = searchArtist.toLowerCase().trim();

    // Coincidencia exacta
    if (a === b) return true;

    // Uno contiene al otro
    if (a.includes(b) || b.includes(a)) return true;

    // El artista principal coincide
    const primaryB = extractPrimaryArtist(searchArtist).toLowerCase();
    if (a.includes(primaryB) || primaryB.includes(a)) return true;

    return false;
}

// ==========================================
// CACHÉ + DEDUPLICACIÓN DE PORTADAS
// ==========================================

const coverCache = new Map();
const pendingRequests = new Map();

function coverKey(artist, title) {
    return (artist + "||" + title).toLowerCase();
}

// Limitador de concurrencia (máx. 3 peticiones simultáneas)
const MAX_CONCURRENT = 3;
let activeRequests = 0;
const requestQueue = [];

function processQueue() {
    while (activeRequests < MAX_CONCURRENT && requestQueue.length > 0) {
        const next = requestQueue.shift();
        activeRequests++;
        next().finally(() => { activeRequests--; processQueue(); });
    }
}

function enqueueRequest(fn) {
    return new Promise((resolve, reject) => {
        requestQueue.push(() => fn().then(resolve, reject));
        processQueue();
    });
}

// ==========================================
// 1. MOTOR DE PORTADAS (MULTI-ESTRATEGIA)
// ==========================================

async function fetchDeezerCover(artist, title) {
    const key = coverKey(artist, title);

    // Devolver de caché si ya la tenemos
    if (coverCache.has(key)) return coverCache.get(key);

    // Deduplicación: si ya hay una petición en curso, esperarla
    if (pendingRequests.has(key)) return pendingRequests.get(key);

    const promise = _fetchCoverMultiStrategy(artist, title, key);
    pendingRequests.set(key, promise);

    try {
        return await promise;
    } finally {
        pendingRequests.delete(key);
    }
}

async function _fetchCoverMultiStrategy(artist, title, key) {
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
    const primaryArtist = extractPrimaryArtist(artist);
    const isFullArtistDifferent = primaryArtist !== artist;

    // ESTRATEGIA 1: Artista completo + Título
    let result = await enqueueRequest(() => _fetchFromDeezer(artist, cleanTitle));
    if (result) { coverCache.set(key, result); return result; }

    // ESTRATEGIA 2: Artista principal + Título (para "Edward Maya" en vez de "Edward Maya & Vika Jigulina")
    if (isFullArtistDifferent) {
        result = await enqueueRequest(() => _fetchFromDeezer(primaryArtist, cleanTitle));
        if (result) { coverCache.set(key, result); return result; }
    }

    // ESTRATEGIA 3: Solo título (sin filtro de artista), verificar después
    result = await enqueueRequest(() => _fetchFromDeezerTrackOnly(cleanTitle, artist));
    if (result) { coverCache.set(key, result); return result; }

    // ESTRATEGIA 4: iTunes como último recurso
    const itunesResult = await fetchItunesSafeCover(artist, title);
    coverCache.set(key, itunesResult || null);
    return itunesResult;
}

async function _fetchFromDeezer(artist, title) {
    try {
        const query = `artist:"${artist}" track:"${title}"`;
        const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=10&appid=518642`;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (!response.ok) throw new Error("Error");
        const data = await response.json();

        return _pickBestCover(data, artist, title);
    } catch (error) { }
    return null;
}

// Búsqueda solo por título (sin filtro de artista en la query)
async function _fetchFromDeezerTrackOnly(title, originalArtist) {
    try {
        const query = `track:"${title}"`;
        const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=15&appid=518642`;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (!response.ok) throw new Error("Error");
        const data = await response.json();

        return _pickBestCover(data, originalArtist, title);
    } catch (error) { }
    return null;
}

// Selección inteligente de portada (1 solo bucle en vez de 3)
function _pickBestCover(data, artist, title) {
    if (!data.data || data.data.length === 0) return null;

    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim().toLowerCase();

    let albumFlexMatch = null;
    let singleExactMatch = null;
    let anyMatch = null;

    for (let track of data.data) {
        const trackTitle = track.title.toLowerCase();
        const titleMatch = trackTitle.includes(cleanTitle) || cleanTitle.includes(trackTitle);
        const artistMatch = artistMatches(track.artist.name, artist);

        if (!titleMatch) continue;

        // Mejor resultado: artista coincide + álbum de estudio
        if (artistMatch && track.album.type === 'album') {
            return track.album.cover_xl;
        }

        // Álbum de estudio pero artista no coincide exactamente
        if (track.album.type === 'album' && !albumFlexMatch) {
            albumFlexMatch = track.album.cover_xl;
        }

        // Single con artista coincidente
        if (artistMatch && track.album.type === 'single' && !singleExactMatch) {
            singleExactMatch = track.album.cover_xl;
        }

        // Cualquier resultado con artista coincidente
        if (artistMatch && !anyMatch) {
            anyMatch = track.album.cover_xl;
        }
    }

    // Prioridad: album flexible > single exacto > cualquiera
    return albumFlexMatch || singleExactMatch || anyMatch;
}

async function fetchItunesSafeCover(artist, title) {
    try {
        const query = encodeURIComponent(artist + " " + title);
        const url = `https://itunes.apple.com/search?term=${query}&entity=song&limit=10`;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);

        const data = await response.json();
        if (data.resultCount > 0) {
            const badWords = ['greatest hits', 'best of', 'lo mejor de', 'los exitos', 'grandes exitos', 'recopilatorio', 'coleccion', 'collection', 'essential', 'platinum', 'gold', 'number ones', 'the very best', 'icon', 'legend'];

            for (let track of data.results) {
                const albumLower = (track.collectionName || "").toLowerCase();
                const isBad = badWords.some(word => albumLower.includes(word));
                if (track.collectionName && !isBad) {
                    return track.artworkUrl100.replace('100x100', '600x600');
                }
            }
            return data.results[0].artworkUrl100.replace('100x100', '600x600');
        }
    } catch (error) { }
    return null;
}

function updateCoverImages(img_url, title, artist) {
    const altText = `${title}, ${artist}`;
    $("#cover-background, #cover").attr({ src: img_url, alt: altText, width: 320, height: 320 });
}

// ==========================================
// 2. CORE LAUT.FM
// ==========================================

function getLiveStatus(json_song) {
    if (json_song['live']) {
        if (live != json_song['live'].toString()) {
            if (json_song['live'] == true) { $('#live p i').removeClass('notLive').addClass('blink-2'); $('#live p span').html('On Live'); }
            else { $('#live p i').removeClass('blink-2').addClass('notLive'); $('#live p span').html('Off Live'); }
        }
    }
}

function setDisplayName(apiData) { $("#api_lfm_display_name").html(apiData.display_name); }

function handleApiError(_function) { try { _function; } catch (e) { console.error(e); } }

function setStationInformation(apiData) {
    $("#station_logo").attr('src', apiData.images.station_640x640 || apiData.images.station_120x120);
    $("#station_displayname").html(apiData.display_name);
    handleApiError(apiData.third_parties.facebook ? $("#fb-link").attr('href', apiData.third_parties.facebook.page) : $("#fb-link").hide());
    handleApiError(apiData.third_parties.twitter ? $("#tw-link").attr('href', "https://twitter.com/" + apiData.third_parties.twitter.name) : $("#tw-link").hide());
    handleApiError(apiData.third_parties.instagram ? $("#ig-link").attr('href', "https://instagram.com/" + apiData.third_parties.instagram.name) : $("#ig-link").hide());
}

function changeFavicon(apiData) {
    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link = document.createElement('link'), oldLink = document.getElementById('dynamic-favicon');
    link.id = 'dynamic-favicon'; link.rel = 'shortcut icon'; link.href = apiData.images.station;
    if (oldLink) document.head.removeChild(oldLink);
    document.head.appendChild(link);
}

function createWebApp(apiData) {
    const setMeta = (id, tag, attrs) => {
        let el = document.getElementById(id);
        if (!el) { el = document.createElement(tag); el.id = id; document.head.appendChild(el); }
        Object.keys(attrs).forEach(key => { if(key === 'content' || key === 'href') el[key] = attrs[key]; else el.setAttribute(key, attrs[key]); });
    };
    setMeta('dynamic-webapp-1', 'link', { rel: 'icon', type: 'image/png', sizes: '96x96', href: apiData.images.station_120x120 });
    setMeta('dynamic-webapp-2', 'link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: apiData.images.station_80x80 });
    setMeta('dynamic-webapp-3', 'meta', { name: 'theme-color', content: '#' + color });
    setMeta('dynamic-webapp-4', 'link', { rel: 'apple-touch-icon', sizes: '180x180', href: apiData.images.station });
    setMeta('dynamic-webapp-5', 'meta', { name: 'msapplication-TileColor', content: '#' + color });
    setMeta('dynamic-webapp-6', 'meta', { name: 'msapplication-TileImage', content: apiData.images.station });
    setMeta('dynamic-webapp-7', 'link', { rel: 'shortcut icon', sizes: '1024x1024', href: apiData.images.station_640x640 });
}

function crawleLautApi(station_name) {
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
        setDisplayName(data); changeFavicon(data); createWebApp(data);
        document.title = data.display_name.toUpperCase() + " - PLAYER";
        if (typeof station_info !== 'undefined' && station_info) setStationInformation(data);
    });
}

// ==========================================
// 3. REPRODUCTOR
// ==========================================

function audiobtn(autoplay, station) {
    let aud = $('audio')[0];
    aud.src = 'https://stream.laut.fm/' + station;
    aud.title = sender + ' - LIVE';
    if (autoplay) { aud.play(); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); }
    $('.playbtn').on('click', function () {
        if (aud.paused) { aud.play(); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); }
        else { aud.pause(); $('.play-pause').removeClass('fa-stop').addClass('fa-play'); $('.icon.audio').addClass('hidden'); }
    });
    $('.mutebtn').on('click', function () {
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
// 4. SINCRONIZACIÓN
// ==========================================

let currentTrackStr = "";

async function syncPlayerData() {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station}/current_song`);
        const current = await response.json();
        getLiveStatus(current);

        const newTrackStr = `${current.title} - ${current.artist.name}`;
        if (currentTrackStr === newTrackStr) return;

        const isFirstLoad = (currentTrackStr === "");
        currentTrackStr = newTrackStr;
        song_str = current.title + " " + current.artist.name;
        const station_img = $("#station_logo").attr('src') || "";

        // 1. PINTAR TEXTO INMEDIATAMENTE (0ms)
        $("#api_lfm_current_song1").html("<strong>" + current.artist.name + "</strong>" + "<br>" + current.title);

        // 2. Verificar caché primero
        const key = coverKey(current.artist.name, current.title);
        const cachedCover = coverCache.get(key);

        if (cachedCover) {
            // Portada ya conocida: mostrarla al instante
            updateCoverImages(cachedCover, current.title, current.artist.name);
        } else {
            // Portada desconocida: mostrar logo mientras se busca
            updateCoverImages(station_img, current.title, current.artist.name);
        }

        // Media Session
        const artworkSrc = cachedCover || station_img;
        if ('mediaSession' in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: current.title,
                artist: current.artist.name,
                artwork: [{ src: artworkSrc, sizes: "1000x1000", type: "image/jpeg" }]
            });
        }

        // 3. Buscar portada real en segundo plano (si no está en caché)
        if (!cachedCover) {
            fetchDeezerCover(current.artist.name, current.title).then(realCoverUrl => {
                if (realCoverUrl) {
                    updateCoverImages(realCoverUrl, current.title, current.artist.name);
                    if ('mediaSession' in navigator) {
                        navigator.mediaSession.metadata = new MediaMetadata({
                            title: current.title,
                            artist: current.artist.name,
                            artwork: [{ src: realCoverUrl, sizes: "1000x1000", type: "image/jpeg" }]
                        });
                    }
                }
            });
        }

        if (!isFirstLoad) {
            load_last_song(station);
        }

    } catch (error) { console.error("Error sincronizando:", error); }
}

// ==========================================
// 5. HISTORIAL
// ==========================================

async function load_last_song(station_name) {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`);
        const part_data = await response.json();

        if (JSON.stringify(last_song_data_cache) !== JSON.stringify(part_data)) {
            last_song_data_cache = part_data.slice(0);
            part_data.shift();

            $("#song_row div.col-md-4:last-child").remove();
            !cover && $("#song_row").children().each(function () {
                $(".track_nr", this).text(parseInt($(".track_nr", this).text(), 10) + 1);
            });

            if (cover) {
                const fallback = $("#station_logo").attr('src');
                const key = coverKey(part_data[0].artist.name, part_data[0].title);
                const cached = coverCache.get(key);

                // Si ya en caché, pintar directamente la portada real
                const imgToUse = cached || fallback;
                prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle", imgToUse);

                // Solo buscar si NO está en caché
                if (!cached) {
                    fetchDeezerCover(part_data[0].artist.name, part_data[0].title).then(img_url => {
                        if (img_url) $('#song_row').children().first().find('img').attr('src', img_url);
                    });
                }
            } else {
                prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle");
            }
        }
    } catch (error) { console.error("Error cargando última canción:", error); }
    $('[data-toggle="popover"]').popover({ trigger: 'focus', html: true });
}

async function load_last_songs_fully(station_name) {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`);
        const full_data = await response.json();

        last_song_data_cache = [...full_data];
        full_data.shift();

        const fallback = $("#station_logo").attr("src");

        // Pintar historial usando caché cuando esté disponible
        full_data.forEach((song, index) => {
            const key = coverKey(song.artist.name, song.title);
            const cached = coverCache.get(key);
            const imgToUse = (cover && cached) ? cached : (cover ? fallback : false);
            appendTemplate("#song_row", index + 2, song.artist.name, song.title, song.type === "jingle", imgToUse);
        });

        // Buscar portadas solo para las que NO están en caché
        if (cover) {
            full_data.forEach((song, index) => {
                const key = coverKey(song.artist.name, song.title);
                if (!coverCache.has(key)) {
                    fetchDeezerCover(song.artist.name, song.title).then(img_url => {
                        if (img_url) {
                            $(`#song_row`).children().eq(index).find('img').attr('src', img_url);
                        }
                    });
                }
            });
        }

        $('[data-toggle="popover"]').popover({ trigger: 'focus', html: true });
    } catch (error) {
        console.error(`Error cargando historial completo:`, error);
    }
}

// ==========================================
// 6. TEMPLATES
// ==========================================

function appendTemplate(append_selector, track_nr, artist, title, jingle = false, cover_url = false) {
    let template = !cover_url ? "#song_detailed" : "#song_detailed_cover";
    let appended = $(append_selector).append($(template).html().replace("{{track_nr}}", track_nr).replace("{{artist}}", artist).replace("{{title}}", title));
    if (cover_url) appended.find('[src*="{{cover}}"]').each(function () { $(this).attr("src", cover_url); });
    replaceInPopover(appended, { artist: artist, title: title, jingle: jingle });
}

function prependTemplate(prepend_selector, track_nr, artist, title, jingle = false, cover_url = false) {
    let template = !cover_url ? "#song_detailed" : "#song_detailed_cover";
    let prepended = $(prepend_selector).prepend($(template).html().replace("{{track_nr}}", track_nr).replace("{{artist}}", artist).replace("{{title}}", title));
    if (cover_url) prepended.find('[src*="{{cover}}"]').each(function () { $(this).attr("src", cover_url); });
    replaceInPopover(prepended, { artist: artist, title: title, jingle: jingle });
}

function replaceInPopover(DOMElement, data) {
    DOMElement.find('[title*="{{artist}}"]').each(function () { $(this).attr("title", data.artist); });
    DOMElement.find('[data-content*="{{title}}"]').each(function () {
        if (typeof badges !== 'undefined' && badges) {
            data.jingle ? data.title += '<br /><span class="badge badge-pill badge-info">Jingle</span>' : data.title += '<br /><span class="badge badge-pill badge-danger">Musik</span>';
        }
        $(this).attr("data-content", data.title);
    });
}

// ==========================================
// 7. ARRANQUE
// ==========================================

 $(function () {
    if (typeof station !== 'undefined' && station) {
        crawleLautApi(station);
        syncPlayerData();
    }
});

setInterval(syncPlayerData, 8000);
