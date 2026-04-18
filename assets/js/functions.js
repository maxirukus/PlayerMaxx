// ==========================================
// 1. GESTIÓN DE CACHÉ Y VARIABLES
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

// ==========================================
// 2. MOTOR DE BÚSQUEDA LIGERO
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

function cleanTitleForSearch(title) {
    return title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '')
                .replace(/remastered|remaster|live|en vivo|deluxe|edition/gi, '')
                .trim();
}

async function fetchCoverImage(title, artist, fallbackImg) {
    const cacheKey = btoa(unescape(encodeURIComponent(`${artist}_${title}`.toLowerCase())));
    const cached = CoverCache.get(cacheKey);
    if (cached) return cached;

    let urlFound = null;
    const cleanT = cleanTitleForSearch(title);

    try {
        // Intento 1: Deezer
        const deezerUrl = `https://api.deezer.com/search?q=artist:"${artist}" track:"${cleanT}"&limit=1`;
        const res = await fetchWithTimeout(deezerUrl);
        if (res.ok) {
            const data = await res.json();
            if (data.data && data.data.length > 0) urlFound = data.data[0].album.cover_xl;
        }

        // Intento 2: iTunes (si Deezer falla)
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
// 3. LOGICA DE ACTUALIZACIÓN (UI)
// ==========================================

let currentTrackStr = "";

async function syncPlayerData() {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station}/current_song`);
        const current = await response.json();
        
        const newTrackStr = `${current.title} - ${current.artist.name}`;
        if (currentTrackStr === newTrackStr) return;
        currentTrackStr = newTrackStr;

        // Texto inmediato
        $("#api_lfm_current_song1").html("<strong>" + current.artist.name + "</strong><br>" + current.title);
        
        // Portada en paralelo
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

        load_last_song(station);
    } catch (error) { console.error("Error en sync"); }
}

async function load_last_songs_fully(station_name) {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`);
        const full_data = await response.json();
        full_data.shift(); 

        const fallback = $("#station_logo").attr("src");
        $("#song_row").empty();

        // 1. Pintar nombres (Rápido)
        full_data.forEach((song, index) => {
            appendTemplate("#song_row", index + 2, song.artist.name, song.title, song.type === "jingle", fallback);
        });

        // 2. Cargar portadas una a una (No bloqueante)
        for (let i = 0; i < full_data.length; i++) {
            const song = full_data[i];
            if (song.type !== "jingle") {
                fetchCoverImage(song.artist.name, song.title, fallback).then(url => {
                    $(`#song_row .col-md-4:nth-child(${i+1}) img`).attr("src", url);
                });
            }
        }
    } catch (error) { console.error("Error historial"); }
}

// ==========================================
// 4. FUNCIONES DE APOYO Y AUDIO
// ==========================================

function audiobtn(autoplay, station) {
    let aud = $('audio')[0];
    aud.src = 'https://stream.laut.fm/' + station;
    if (autoplay) {
        aud.play();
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
    });
}

function appendTemplate(append_selector, track_nr, artist, title, jingle, cover_url) {
    let template = `
        <div class="col-md-4 mb-3">
            <div class="card bg-dark text-white">
                <img src="${cover_url}" class="card-img-top track-cover" alt="cover">
                <div class="card-body p-2">
                    <small class="text-muted">#${track_nr}</small>
                    <p class="card-text mb-0 text-truncate"><strong>${artist}</strong></p>
                    <p class="card-text text-truncate">${title}</p>
                </div>
            </div>
        </div>`;
    $(append_selector).append(template);
}

// ==========================================
// 5. INICIO
// ==========================================

if (typeof station !== 'undefined' && station) {
    crawleLautApi(station);
    syncPlayerData();
    setTimeout(() => load_last_songs_fully(station), 600);
}

setInterval(syncPlayerData, 8000);
