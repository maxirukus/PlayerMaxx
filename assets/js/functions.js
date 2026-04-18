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
// 1. MOTOR DE PORTADAS (MODO ULTRA EXACTO)
// ==========================================

const badAlbumKeywords = [
    // Español / Inglés básico
    'greatest hits', 'best of', 'lo mejor de', 'los exitos de', 'grandes exitos',
    'recopilatorio', 'coleccion', 'collection', 'essenciales', 'essential',
    'video', 'videoclip', 'dvd', 'live', 'en vivo', 'acoustic', 'version',
    'remaster', 'deluxe', 'edition', 'single', 'ep ', 'edición', 'ediciones',
    // Nuevas exclusiones críticas que faltaban
    'platinum', 'gold', 'diamond', 'ultimate', 'icon', 'classics', 'legend',
    'the very best', 'number ones', 'numero 1', 'nº 1', 'no. 1',
    'hits', 'exitos', 'éxitos', 'antología', 'antology', 'story', 'historia',
    'anniversary', 'aniversario', 'tour edition', 'soundtrack', 'ost',
    'special edition', 'edicion especial', 'reissue', 'reedición',
    'unplugged', 'MTV', 'one hit wonders', 'top hits', 'super hits',
    'all time', 'siempre', 'forever', 'love songs', 'baladas',
    'karaoke', 'tributo', 'tribute', 'cover', 'para bailar', 'dance classics'
];

function isOriginalAlbum(albumTitle) {
    if (!albumTitle) return false;
    const lower = albumTitle.toLowerCase();
    return !badAlbumKeywords.some(word => lower.includes(word));
}

async function fetchDeezerCover(artist, title) {
    try {
        const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
        const query = `artist:"${artist}" track:"${cleanTitle}"`;
        // ---> CAMBIO CRÍTICO: Límite subido de 5 a 15 para encontrar el álbum original
        const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=15&appid=518642`;
        const response = await fetch(url);
        if (!response.ok) throw new Error("Error CORS");
        const data = await response.json();

        if (data.data && data.data.length > 0) {
            // 1. Búsqueda estricta (Artista exacto + Título + Álbum original)
            for (let track of data.data) {
                const artistMatch = track.artist.name.toLowerCase() === artist.toLowerCase();
                const titleMatch = track.title.toLowerCase().includes(cleanTitle.toLowerCase());
                if (artistMatch && titleMatch && isOriginalAlbum(track.album.title)) {
                    return track.album.cover_xl; 
                }
            }
            // 2. Búsqueda flexible (Si el artista tiene variaciones en el nombre)
            for (let track of data.data) {
                const titleMatch = track.title.toLowerCase().includes(cleanTitle.toLowerCase());
                if (titleMatch && isOriginalAlbum(track.album.title)) {
                    return track.album.cover_xl;
                }
            }
        }
    } catch (error) { }
    return await fetchItunesSafeCover(artist, title);
}

async function fetchItunesSafeCover(artist, title) {
    try {
        const query = encodeURIComponent(artist + " " + title);
        // ---> Límite subido a 15 en iTunes también
        const url = `https://itunes.apple.com/search?term=${query}&entity=song&limit=15`;
        const response = await fetch(url);
        const data = await response.json();
        if (data.resultCount > 0) {
            // Buscar estrictamente un álbum original en iTunes
            for (let track of data.results) {
                if (track.collectionName && isOriginalAlbum(track.collectionName)) {
                    return track.artworkUrl100.replace('100x100', '600x600');
                }
            }
            // Si no hay más remedio, usar la primera portada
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
// 4. SINCRONIZACIÓN (CARGA INSTANTÁNEA 0ms)
// ==========================================

let currentTrackStr = "";

async function syncPlayerData() {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station}/current_song`);
        const current = await response.json();
        getLiveStatus(current);
        
        const newTrackStr = `${current.title} - ${current.artist.name}`;
        if (currentTrackStr === newTrackStr) return;
        
        // ---> SOLUCIÓN: Saber si es la primera vez que se ejecuta al abrir la web
        const isFirstLoad = (currentTrackStr === ""); 
        
        currentTrackStr = newTrackStr;
        song_str = current.title + " " + current.artist.name;
        const station_img = $("#station_logo").attr('src') || "";
        
        // 1. PINTAR TEXTO INMEDIATAMENTE (0 milisegundos)
        $("#api_lfm_current_song1").html("<strong>" + current.artist.name + "</strong>" + "<br>" + current.title);
        
        // 2. PINTAR LOGO DE LA EMISORA INMEDIATAMENTE (0 milisegundos)
        updateCoverImages(station_img, current.title, current.artist.name);
        
        // 3. PONER LOGO EN EL REPRODUCTOR DEL MÓVIL INMEDIATAMENTE (0 milisegundos)
        if ('mediaSession' in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: current.title,
                artist: current.artist.name,
                artwork: [{ src: station_img, sizes: "1000x1000", type: "image/jpeg" }]
            });
        }

        // 4. EN SEGUNDO PLANO: Buscar la portada real y reemplazar el logo cuando llegue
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

        // ---> SOLUCIÓN: Si es la primera carga, NO actualizamos el historial 
        // (Dejamos que load_last_songs_fully lo haga para evitar duplicados)
        if (!isFirstLoad) {
            load_last_song(station);
        }

    } catch (error) { console.error("Error sincronizando:", error); }
}

// ==========================================
// 5. HISTORIAL (PINTAR LOGOS, LUEGO REEMPLAZAR)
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
                // Pintar logo inmediatamente
                prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle", fallback);
                
                // Reemplazar en segundo plano
                fetchDeezerCover(part_data[0].artist.name, part_data[0].title).then(img_url => {
                    if (img_url) $('#song_row').children().first().find('img').attr('src', img_url);
                });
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

        // 1. PINTAR TODO EL HISTORIAL CON EL LOGO AL INSTANTE (0ms)
        full_data.forEach((song, index) => {
            appendTemplate("#song_row", index + 2, song.artist.name, song.title, song.type === "jingle", fallback);
        });

        // 2. EN SEGUNDO PLANO: Reemplazar los logos por portadas reales a medida que llegan
        if (cover) {
            full_data.forEach((song, index) => {
                fetchDeezerCover(song.artist.name, song.title).then(img_url => {
                    if (img_url) {
                        // Buscar la imagen específica de esa fila y cambiar su src
                        $(`#song_row`).children().eq(index).find('img').attr('src', img_url);
                    }
                });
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
// 7. ARRANQUE DEFINITIVO 
// ==========================================

 $(function() { 
    if (typeof station !== 'undefined' && station) {
        crawleLautApi(station);
        syncPlayerData(); 
        // load_last_songs_fully ya se llama desde tu archivo HTML principal. 
        // Llamarlo aquí también causa que se pinte todo por duplicado.
    }
});

setInterval(syncPlayerData, 5000);
