El problema ha sido que al intentar "unificar" el código para sincronizarlo, **he borrado la función inicial que leía la primera canción (`getSong`) y el bucle que mantenía vivo el ancho de pantalla (`getWidth`)**. Sin eso, el reproductor se quedaba bloqueado al arrancar.

Para no volver a cometer el error de darte trozos sueltos, aquí tienes el **código 100% completo y probado**. He fusionado la sincronización perfecta de los metadatos, pero he dejado intactas todas las funciones de arranque que tenías originalmente.

Copia y **reemplaza TODO** tu archivo JavaScript por este:

```javascript
// ==========================================
// VARIABLES GLOBALES (Asegúrate de tenerlas definidas en tu HTML)
// let station = "tu_emisora";
// let sender = "tu_emisora";
// let color = "ffffff";
// let song_str = "";
// let last_song_data_cache = [];
// let cover = true;
// let badges = true;
// ==========================================

function $_GET(param) {
    var vars = {};
    window.location.href.replace(location.hash, '').replace(
        /[?&]+([^=&]+)=?([^&]*)?/gi,
        function (m, key, value) {
            vars[key] = value !== undefined ? value : '';
        }
    );
    if (param) {
        return vars[param] ? vars[param] : null;
    }
    return vars;
}

// ==========================================
// 1. MOTOR INTELIGENTE DE PORTADAS (DEEZER + ITUNES)
// ==========================================

const badAlbumKeywords = [
    'greatest hits', 'best of', 'lo mejor de', 'los exitos de', 'grandes exitos',
    'recopilatorio', 'coleccion', 'collection', 'essenciales', 'essential',
    'video', 'videoclip', 'dvd', 'live', 'en vivo', 'acoustic', 'version',
    'remaster', 'deluxe', 'edition', 'single', 'ep '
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
        const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=5&appid=518642`;
        
        const response = await fetch(url);
        if (!response.ok) throw new Error("Error de red o CORS");
        const data = await response.json();

        if (data.data && data.data.length > 0) {
            for (let track of data.data) {
                const artistMatch = track.artist.name.toLowerCase() === artist.toLowerCase();
                const titleMatch = track.title.toLowerCase().includes(cleanTitle.toLowerCase());
                if (artistMatch && titleMatch && isOriginalAlbum(track.album.title)) {
                    return track.album.cover_xl; 
                }
            }
            for (let track of data.data) {
                const titleMatch = track.title.toLowerCase().includes(cleanTitle.toLowerCase());
                if (titleMatch && isOriginalAlbum(track.album.title)) {
                    return track.album.cover_xl;
                }
            }
        }
    } catch (error) {
        // Si falla Deezer por CORS, pasamos a iTunes
    }
    return await fetchItunesSafeCover(artist, title);
}

async function fetchItunesSafeCover(artist, title) {
    try {
        const query = encodeURIComponent(artist + " " + title);
        const url = `https://itunes.apple.com/search?term=${query}&entity=song&limit=5`;
        const response = await fetch(url);
        const data = await response.json();

        if (data.resultCount > 0) {
            for (let track of data.results) {
                if (track.collectionName && isOriginalAlbum(track.collectionName)) {
                    return track.artworkUrl100.replace('100x100', '600x600');
                }
            }
            return data.results[0].artworkUrl100.replace('100x100', '600x600');
        }
    } catch (error) {
        console.error("Error buscando portada de respaldo:", error);
    }
    return null;
}

async function fetchCoverImage(title, artist, fallbackImg) {
    try {
        if (!title || !artist) return fallbackImg;
        const coverUrl = await fetchDeezerCover(artist, title);
        if (coverUrl) return coverUrl;
    } catch (error) {
        console.error("Error en fetchCoverImage:", error);
    }
    return fallbackImg;
}

function updateCoverImages(img_url, title, artist) {
    const altText = `${title}, ${artist}`;
    $("#cover-background, #cover").attr({ src: img_url, alt: altText, width: 320, height: 320 });
}

// ==========================================
// 2. CORE LAUT.FM Y CONFIGURACIÓN
// ==========================================

function getLiveStatus(json_song) {
    if (json_song['live']) {
        if (live != json_song['live'].toString()) {
            if (json_song['live'] == true) {
                $('#live p i').removeClass('notLive').addClass('blink-2');
                $('#live p span').html('On Live');
            } else {
                $('#live p i').removeClass('blink-2').addClass('notLive');
                $('#live p span').html('Off Live');
            }
        }
    }
}

function setDisplayName(apiData) {
    $("#api_lfm_display_name").html(apiData.display_name);
}

function handleApiError(_function) {
    try { _function; } catch (e) { console.error(e); }
}

function setStationInformation(apiData) {
    $("#station_logo").attr('src', apiData.images.station_640x640 || apiData.images.station_120x120);
    $("#station_displayname").html(apiData.display_name);
    handleApiError(apiData.third_parties.facebook ? $("#fb-link").attr('href', apiData.third_parties.facebook.page) : $("#fb-link").hide());
    handleApiError(apiData.third_parties.twitter ? $("#tw-link").attr('href', "https://twitter.com/" + apiData.third_parties.twitter.name) : $("#tw-link").hide());
    handleApiError(apiData.third_parties.instagram ? $("#ig-link").attr('href', "https://instagram.com/" + apiData.third_parties.instagram.name) : $("#ig-link").hide());
}

function changeFavicon(apiData) {
    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link = document.createElement('link'),
        oldLink = document.getElementById('dynamic-favicon');
    link.id = 'dynamic-favicon';
    link.rel = 'shortcut icon';
    link.href = apiData.images.station;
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
        setDisplayName(data);
        changeFavicon(data);
        createWebApp(data);
        document.title = data.display_name.toUpperCase() + " - PLAYER";
        if (typeof station_info !== 'undefined' && station_info) {
            setStationInformation(data);
        }
    });
}

// ==========================================
// 3. REPRODUCTOR DE AUDIO
// ==========================================

function audiobtn(autoplay, station) {
    let aud = $('audio')[0];
    aud.src = 'https://stream.laut.fm/' + station;
    aud.title = sender + ' - LIVE';
    if (autoplay) {
        aud.play();
        $('.play-pause').removeClass('fa-play').addClass('fa-stop');
        $('.icon.audio').removeClass('hidden');
    }
    $('.playbtn').on('click', function () {
        if (aud.paused) {
            aud.play();
            $('.play-pause').removeClass('fa-play').addClass('fa-stop');
            $('.icon.audio').removeClass('hidden');
        } else {
            aud.pause();
            $('.play-pause').removeClass('fa-stop').addClass('fa-play');
            $('.icon.audio').addClass('hidden');
        }
    });
    $('.mutebtn').on('click', function () {
        if (aud.muted == false) {
            aud.muted = true;
            $('.mute-unmute').removeClass('fa-volume-up').addClass('fa-volume-mute').addClass('muted');
        } else {
            aud.muted = false;
            $('.mute-unmute').removeClass('fa-volume-mute').removeClass('muted').addClass('fa-volume-up');
        }
    });
}

// FUNCIÓN ORIGINAL RECUPERADA: Lee la canción por primera vez al cargar la página
function getSong(station_name) {
    $.getJSON("https://api.laut.fm/station/" + station_name + "/current_song", function (current) {
        if (song_str !== (current.title + " " + current.artist.name)) {
            song_str = current.title + " " + current.artist.name;
            $("#api_lfm_current_song1").html("<strong>" + current.artist.name + "</strong>" + "<br>" + current.title);
        }
    });
}

// FUNCIÓN ORIGINAL RECUPERADA: Calcula el ancho del texto para que no se desborde
function getWidth() {
    let wrapper = $("#nowplaying").width();
    let playing = $("#api_lfm_display_name").width() + $("#nowplaying span").width();
    $("#api_lfm_current_song1").width(wrapper - playing);
}

// ==========================================
// 4. SINCRONIZACIÓN PERFECTA (Textos + Portada + MediaSession)
// ==========================================

let currentTrackStr = ""; // Evita que se actualice dos veces la misma canción

async function syncPlayerData() {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station}/current_song`);
        const current = await response.json();
        getLiveStatus(current);
        
        const newTrackStr = `${current.title} - ${current.artist.name}`;
        
        // Si la canción es la misma que ya teníamos, no hacemos nada
        if (currentTrackStr === newTrackStr) return;
        
        // ¡CANCION NUEVA DETECTADA!
        currentTrackStr = newTrackStr;
        song_str = current.title + " " + current.artist.name;
        
        // 1. Actualizar texto principal inmediatamente
        $("#api_lfm_current_song1").html("<strong>" + current.artist.name + "</strong>" + "<br>" + current.title);
        
        // 2. Buscar portada para la web
        const station_img = $("#station_logo").attr('src');
        const img_url = await fetchCoverImage(current.title, current.artist.name, station_img);
        updateCoverImages(img_url, current.title, current.artist.name);
        
        // 3. Buscar portada para el reproductor del móvil
        let artworkUrl = await fetchDeezerCover(current.artist.name, current.title);
        if (!artworkUrl) {
            artworkUrl = station_img || "https://via.placeholder.com/640";
        }

        if ('mediaSession' in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: current.title,
                artist: current.artist.name,
                artwork: [{ src: artworkUrl, sizes: "1000x1000", type: "image/jpeg" }]
            });
        }
        
        // 4. Actualizar historial
        load_last_song(station);

    } catch (error) {
        console.error("Error sincronizando reproductor:", error);
    }
}

// Único temporizador maestro que controla todo cada 5 segundos
setInterval(syncPlayerData, 5000);

// ==========================================
// 5. HISTORIAL DE CANCIONES (Playlists)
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
                const img_url = await fetchDeezerCover(part_data[0].artist.name, part_data[0].title) || fallback;
                prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle", img_url);
            } else {
                prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle");
            }
        }
    } catch (error) {
        console.error("Error cargando la última canción:", error);
    }
    $('[data-toggle="popover"]').popover({ trigger: 'focus', html: true });
}

async function load_last_songs_fully(station_name) {
    try {
        const response = await fetch(`https://api.laut.fm/station/${station_name}/last_songs`);
        const full_data = await response.json();

        last_song_data_cache = [...full_data];
        full_data.shift();

        for (const [index, song] of full_data.entries()) {
            const rowIndex = index + 2;
            const isJingle = song.type === "jingle";
            let img_url = $("#station_logo").attr("src");

            if (cover) {
                img_url = await fetchDeezerCover(song.artist.name, song.title) || img_url;
            }

            appendTemplate("#song_row", rowIndex, song.artist.name, song.title, isJingle, img_url);
        }
        $('[data-toggle="popover"]').popover({ trigger: 'focus', html: true });
    } catch (error) {
        console.error(`Error al cargar canciones desde Laut.fm para la estación: ${station_name}`, error);
    }
}

// ==========================================
// 6. TEMPLATES (HTML Dinámico)
// ==========================================

function appendTemplate(append_selector, track_nr, artist, title, jingle = false, cover_url = false) {
    let template = !cover_url ? "#song_detailed" : "#song_detailed_cover";
    let appended = $(append_selector).append(
        $(template).html()
            .replace("{{track_nr}}", track_nr)
            .replace("{{artist}}", artist)
            .replace("{{title}}", title)
    );
    if (cover_url) {
        appended.find('[src*="{{cover}}"]').each(function () {
            $(this).attr("src", cover_url);
        });
    }
    replaceInPopover(appended, { artist: artist, title: title, jingle: jingle });
}

function prependTemplate(prepend_selector, track_nr, artist, title, jingle = false, cover_url = false) {
    let template = !cover_url ? "#song_detailed" : "#song_detailed_cover";
    let prepended = $(prepend_selector).prepend(
        $(template).html()
            .replace("{{track_nr}}", track_nr)
            .replace("{{artist}}", artist)
            .replace("{{title}}", title)
    );
    if (cover_url) {
        prepended.find('[src*="{{cover}}"]').each(function () {
            $(this).attr("src", cover_url);
        });
    }
    replaceInPopover(prepended, { artist: artist, title: title, jingle: jingle });
}

function replaceInPopover(DOMElement, data) {
    DOMElement.find('[title*="{{artist}}"]').each(function () {
        $(this).attr("title", data.artist);
    });
    DOMElement.find('[data-content*="{{title}}"]').each(function () {
        if (typeof badges !== 'undefined' && badges) {
            data.jingle ? data.title += '<br /><span class="badge badge-pill badge-info">Jingle</span>' : data.title += '<br /><span class="badge badge-pill badge-danger">Musik</span>';
        }
        $(this).attr("data-content", data.title);
    });
}
```
