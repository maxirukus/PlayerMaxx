// ==========================================
// 1. CONFIGURACIÓN Y GESTIÓN DE CACHÉ
// ==========================================

const CoverCache = {
    get: (key) => {
        const item = localStorage.getItem('cover_' + key);
        if (!item) return null;
        const decoded = JSON.parse(item);
        if (Date.now() > decoded.expiry) {
            localStorage.removeItem('cover_' + key);
            return null;
        }
        return decoded.url;
    },
    set: (key, url) => {
        const data = { url, expiry: Date.now() + (24 * 60 * 60 * 1000) }; // 24h
        localStorage.setItem('cover_' + key, JSON.stringify(data));
    }
};

function $_GET(param) {
    var vars = {};
    window.location.href.replace(location.hash, '').replace(
        /[?&]+([^=&]+)=?([^&]*)?/gi,
        function (m, key, value) { vars[key] = value !== undefined ? value : ''; }
    );
    return param ? (vars[param] || null) : vars;
}

const badAlbumKeywords = ['greatest hits', 'best of', 'lo mejor de', 'grandes exitos', 'remastered', 'live', 'en vivo', 'deluxe', 'edition'];

// ==========================================
// 2. MOTOR DE PORTADAS (ASÍNCRONO + CACHÉ)
// ==========================================

async function fetchWithTimeout(url, timeout = 2500) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(id);
        return response;
    } catch (e) { return { ok: false }; }
}

function cleanTitle(title) {
    return title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
}

async function fetchCoverImage(title, artist, fallbackImg) {
    const cacheKey = btoa(unescape(encodeURIComponent(`${artist}_${title}`.toLowerCase())));
    const cached = CoverCache.get(cacheKey);
    if (cached) return cached;

    let urlFound = null;
    const cleanT = cleanTitle(title);

    try {
        // Deezer
        const deezerUrl = `https://api.deezer.com/search?q=artist:"${artist}" track:"${cleanT}"&limit=1`;
        const res = await fetchWithTimeout(deezerUrl);
        if (res.ok) {
            const data = await res.json();
            if (data.data && data.data.length > 0) urlFound = data.data[0].album.cover_xl;
        }

        // iTunes fallback
        if (!urlFound) {
            const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(artist + " " + cleanT)}&entity=song&limit=1`;
            const resIt = await fetchWithTimeout(itunesUrl);
            if (resIt.ok) {
                const dataIt = await resIt.json();
                if (dataIt.resultCount > 0) urlFound = dataIt.results[0].artworkUrl100.replace('100x100', '600x600');
            }
        }
    } catch (e) { console.error("Error buscando portada"); }

    const finalUrl = urlFound || fallbackImg;
    if (urlFound) CoverCache.set(cacheKey, finalUrl);
    return finalUrl;
}

// ==========================================
// 3. CORE: SINCRONIZACIÓN DE CANCIÓN ACTUAL
// ==========================================

let currentTrackStr = "";

async function syncPlayerData() {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station}/current_song`);
        const current = await response.json();
        
        const newTrackStr = `${current.title} - ${current.artist.name}`;
        if (currentTrackStr === newTrackStr) return;
        currentTrackStr = newTrackStr;

        // 1. Texto al instante
        $("#api_lfm_current_song1").html("<strong>" + current.artist.name + "</strong><br>" + current.title);
        
        // 2. Portada en segundo plano
        const station_img = $("#station_logo").attr('src');
        fetchCoverImage(current.title, current.artist.name, station_img).then(img_url => {
            $("#cover-background, #cover").attr('src', img_url);
            
            if ('mediaSession' in navigator) {
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: current.title,
                    artist: current.artist.name,
                    artwork: [{ src: img_url, sizes: "600x600", type: "image/jpeg" }]
                });
            }
        });

        // 3. Actualizar historial
        load_last_song_incremental(station);
    } catch (error) { console.error("Error en syncPlayerData"); }
}

// ==========================================
// 4. HISTORIAL: CARGA PROGRESIVA (SIN BLOQUEO)
// ==========================================

async function load_last_songs_fully(station_name) {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`);
        const full_data = await response.json();
        full_data.shift(); // Quitar la actual

        const fallback = $("#station_logo").attr("src");
        $("#song_row").empty();

        // PASO 1: Pintar todos los textos con la imagen de la radio (instantáneo)
        full_data.forEach((song, index) => {
            appendTemplate("#song_row", index + 2, song.artist.name, song.title, song.type === "jingle", fallback);
        });

        $('[data-toggle="popover"]').popover({ trigger: 'focus', html: true });

        // PASO 2: Buscar portadas reales una a una
        full_data.forEach((song, index) => {
            if (song.type !== "jingle" && cover) {
                fetchCoverImage(song.artist.name, song.title, fallback).then(url => {
                    // Actualizamos solo la imagen correspondiente cuando esté lista
                    $(`#song_row .col-md-4:nth-child(${index + 1}) img`).attr("src", url);
                });
            }
        });
    } catch (error) { console.error("Error cargando historial completo"); }
}

async function load_last_song_incremental(station_name) {
    // Esta función se encarga de mover el historial cuando cambia la canción
    load_last_songs_fully(station_name);
}

// ==========================================
// 5. UTILIDADES DE UI Y AUDIO
// ==========================================

function audiobtn(autoplay, station_name) {
    let aud = $('audio')[0];
    aud.src = 'https://stream.laut.fm/' + station_name;
    if (autoplay) {
        aud.play().catch(() => console.log("Autoplay bloqueado por el navegador"));
        $('.play-pause').removeClass('fa-play').addClass('fa-stop');
    }
    $('.playbtn').on('click', function () {
        if (aud.paused) { aud.play(); $('.play-pause').attr('class', 'play-pause fas fa-stop'); }
        else { aud.pause(); $('.play-pause').attr('class', 'play-pause fas fa-play'); }
    });
}

function crawleLautApi(station_name) {
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
        $("#station_displayname, #api_lfm_display_name").html(data.display_name);
        $("#station_logo").attr('src', data.images.station_640x640);
        document.title = data.display_name.toUpperCase() + " - PLAYER";
        // Favicon dinámico
        let link = document.querySelector("link[rel*='icon']") || document.createElement('link');
        link.type = 'image/x-icon'; link.rel = 'shortcut icon'; link.href = data.images.station;
        document.getElementsByTagName('head')[0].appendChild(link);
    });
}

function appendTemplate(append_selector, track_nr, artist, title, jingle, cover_url) {
    const template = `
        <div class="col-md-4 mb-3">
            <div class="card bg-dark text-white h-100">
                <img src="${cover_url}" class="card-img-top track-cover" style="aspect-ratio: 1/1; object-fit: cover;">
                <div class="card-body p-2">
                    <small class="text-secondary">#${track_nr}</small>
                    <p class="card-text mb-0 text-truncate"><strong>${artist}</strong></p>
                    <p class="card-text text-truncate small">${title}</p>
                    ${jingle ? '<span class="badge badge-info">Jingle</span>' : ''}
                </div>
            </div>
        </div>`;
    $(append_selector).append(template);
}

// ==========================================
// 6. INICIO (MOMENTO 0)
// ==========================================

$(document).ready(function() {
    if (typeof station !== 'undefined' && station) {
        // Ejecución inmediata
        crawleLautApi(station);
        syncPlayerData();
        
        // El historial lo cargamos ligeramente después para no saturar la conexión inicial
        setTimeout(() => {
            load_last_songs_fully(station);
        }, 300);

        // Intervalo de revisión cada 7 segundos (más eficiente)
        setInterval(syncPlayerData, 7000);
    }
});
