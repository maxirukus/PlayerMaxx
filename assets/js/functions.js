function $_GET(param) {
    var vars = {};
    window.location.href.replace(location.hash, '').replace(
        /[?&]+([^=&]+)=?([^&]*)?/gi, // regexp
        function (m, key, value) { // callback
            vars[key] = value !== undefined ? value : '';
        }
    );

    if (param) {
        return vars[param] ? vars[param] : null;
    }
    return vars;
}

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

function coverLoop(song_url, station_img,) {
    setTimeout(function () {
        getCover(song_url, station_img);
        coverLoop(song_url, station_img);
    }, 5000)
}
function setDisplayName(apiData) {
    $("#api_lfm_display_name").html(apiData.display_name);
}

function crawleLautApi(station_name) {
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
        setDisplayName(data);
        changeFavicon(data);
        createWebApp(data);
        document.title = data.display_name.toLowerCase() + " - PLAYER";
    });
}
function createWebApp(apiData) {
    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link1 = document.createElement('link'),
        oldLink1 = document.getElementById('dynamic-webapp-1');
    link1.id = 'dynamic-webapp-1';
    link1.rel = 'icon';
    link1.type = 'image/png';
    link1.size = '96x96';
    link1.href = apiData.images.station_120x120;
    if (oldLink1) {
        document.head.removeChild(oldLink1);
    }
    document.head.appendChild(link1);

    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link2 = document.createElement('link'),
        oldLink2 = document.getElementById('dynamic-webapp-2');
    link2.id = 'dynamic-webapp-2';
    link2.rel = 'icon';
    link2.type = 'image/png';
    link2.size = '32x32';
    link2.href = apiData.images.station_80x80;
    if (oldLink2) {
        document.head.removeChild(oldLink2);
    }
    document.head.appendChild(link2);

    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link3 = document.createElement('meta'),
        oldLink3 = document.getElementById('dynamic-webapp-3');
    link3.id = 'dynamic-webapp-3';
    link3.name = 'theme-color';
    link3.content = '#' + color;
    if (oldLink3) {
        document.head.removeChild(oldLink3);
    }
    document.head.appendChild(link3);

    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link4 = document.createElement('link'),
        oldLink4 = document.getElementById('dynamic-webapp-4');
    link4.id = 'dynamic-webapp-4';
    link4.rel = 'apple-touch-icon';
    link4.size = '180x180';
    link4.href = apiData.images.station;
    if (oldLink4) {
        document.head.removeChild(oldLink4);
    }
    document.head.appendChild(link4);

    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link5 = document.createElement('meta'),
        oldLink5 = document.getElementById('dynamic-webapp-5');
    link5.id = 'dynamic-webapp-5';
    link5.name = 'msapplication-TileColor';
    link5.content = '#' + color;
    if (oldLink5) {
        document.head.removeChild(oldLink5);
    }
    document.head.appendChild(link5);

    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link6 = document.createElement('meta'),
        oldLink6 = document.getElementById('dynamic-webapp-6');
    link6.id = 'dynamic-webapp-6';
    link6.name = 'msapplication-TileImage';
    link6.content = apiData.images.station;
    if (oldLink6) {
        document.head.removeChild(oldLink6);
    }
    document.head.appendChild(link6);

    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link7 = document.createElement('link'),
        oldLink7 = document.getElementById('dynamic-webapp-7');
    link7.id = 'dynamic-webapp-7';
    link7.rel = 'shortcut icon';
    link7.sizes = '1024x1024';
    link7.href = apiData.images.station_640x640;
    if (oldLink7) {
        document.head.removeChild(oldLink7);
    }
    document.head.appendChild(link7);
}
function changeFavicon(apiData) {
    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link = document.createElement('link'),
        oldLink = document.getElementById('dynamic-favicon');
    link.id = 'dynamic-favicon';
    link.rel = 'shortcut icon';
    link.href = apiData.images.station;
    if (oldLink) {
        document.head.removeChild(oldLink);
    }
    document.head.appendChild(link);
}
function changeFavicon(apiData) {
    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link = document.createElement('link'),
        oldLink = document.getElementById('dynamic-favicon');
    link.id = 'dynamic-favicon';
    link.rel = 'shortcut icon';
    link.href = apiData.images.station;
    if (oldLink) {
        document.head.removeChild(oldLink);
    }
    document.head.appendChild(link);
}

// Player control


function audiobtn(autoplay, station) {
    let aud = $('audio')[0];
    aud.src = 'https://stream.laut.fm/' + station;
    aud.title = sender + ' - LIVE';
    if (autoplay) {
        aud.play();
        $('.').removeClass('fa-play').addClass('fa-stop');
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

    })
    $('.mutebtn').on('click', function () {
        if (aud.muted == false) {
            aud.muted = true;
            $('.mute-unmute').removeClass('fa-volume-up');
            $('.mute-unmute').addClass('fa-volume-mute');
            $('.mute-unmute').addClass('muted');
        }
        else {
            aud.muted = false;
            $('.mute-unmute').removeClass('fa-volume-mute');
            $('.mute-unmute').removeClass('muted');
            $('.mute-unmute').addClass('fa-volume-up');
        }
    })
}


// Itunes


async function getCover(song_url, station_img) {
    try {
        const response = await fetch(song_url);
        const current = await response.json();
        getLiveStatus(current);

        const currentSongStr = `${current.title}${current.artist.name}`;
        if (song_str === currentSongStr) return;

        const img_url = await fetchCoverImage(current.title, current.artist.name, station_img);
        updateCoverImages(img_url, current.title, current.artist.name);
    } catch (error) {
        console.error("Error obteniendo información de la canción:", error);
    }
}

// Tu función (la mantengo igual o con las mejoras sugeridas antes)
function getItunesUrl(artist, song, countryCode = "US", limit = 10) {
    const baseUrl = "https://itunes.apple.com/search";
    const query = `term=${encodeURIComponent(artist)}+${encodeURIComponent(song)}`;
    const params = `entity=musicTrack&limit=${limit}&country=${countryCode}`;
    return `${baseUrl}?${query}&${params}`;
}

// Función para obtener y mostrar portadas (o mensajes si no se encuentran)
async function fetchAndDisplayCovers(artist, song, displayContainerId) {
    const url = getItunesUrl(artist, song);
    const container = document.getElementById(displayContainerId);

    if (!container) {
        console.error(`El contenedor con ID "${displayContainerId}" no fue encontrado.`);
        return;
    }
    container.innerHTML = '<p>Buscando...</p>'; // Mensaje mientras carga

    try {
        const response = await fetch(url);
        if (!response.ok) {
            console.error("Error en la petición a iTunes:", response.status);
            container.innerHTML = `<p>Error al conectar con iTunes (${response.status}). Intenta de nuevo.</p>`;
            return;
        }
        const data = await response.json();

        if (data.resultCount > 0) {
            container.innerHTML = ''; // Limpiar el mensaje de "Buscando..."
            console.log(`Encontrados ${data.resultCount} resultados:`);

            let portadasMostradas = 0;
            data.results.forEach(track => {
                console.log(`Canción: ${track.trackName}, Artista: ${track.artistName}`);
                if (track.artworkUrl100) {
                    console.log(`  Portada: ${track.artworkUrl100}`);
                    const img = document.createElement('img');
                    img.src = track.artworkUrl100;
                    img.alt = `Portada de ${track.trackName}`;
                    img.style.width = "100px"; // Estilo básico
                    img.style.margin = "5px";
                    container.appendChild(img);
                    portadasMostradas++;
                } else {
                    console.log("  (Sin portada disponible para esta pista en los datos de iTunes)");
                    // Opcionalmente, podrías mostrar un placeholder para esta pista específica
                    // const placeholder = document.createElement('div');
                    // placeholder.textContent = `${track.trackName} (sin portada)`;
                    // placeholder.style.border = "1px solid #ccc";
                    // placeholder.style.width = "100px";
                    // placeholder.style.height = "100px";
                    // placeholder.style.margin = "5px";
                    // placeholder.style.textAlign = "center";
                    // container.appendChild(placeholder);
                }
            });

            if (portadasMostradas === 0) {
                // Esto significa que se encontraron resultados, pero ninguno tenía portada.
                container.innerHTML = `<p>Se encontraron ${data.resultCount} pistas, pero ninguna tiene una portada disponible en iTunes.</p>`;
            }

        } else {
            console.log("No se encontraron resultados para la búsqueda.");
            // Mostrar un mensaje o una imagen por defecto en la interfaz
            container.innerHTML = `<p>No se encontraron resultados para "${artist} - ${song}". Intenta con otros términos.</p>`;
            // Opcional: mostrar una imagen placeholder general
            // const imgPlaceholder = document.createElement('img');
            // imgPlaceholder.src = 'ruta/a/tu/imagen/placeholder_general.png';
            // imgPlaceholder.alt = 'No encontrado';
            // container.appendChild(imgPlaceholder);
        }
    } catch (error) {
        console.error("Error al obtener o procesar datos de iTunes:", error);
        container.innerHTML = `<p>Ocurrió un error al procesar la búsqueda. Detalles: ${error.message}</p>`;
    }
}

// Ejemplo de cómo la llamarías en tu HTML (asegúrate de tener un div con id="coversResultContainer"):
// <div id="coversResultContainer"></div>
//
// Y en tu script:
// document.getElementById('botonBuscar').addEventListener('click', () => {
//     const artist = document.getElementById('inputArtista').value;
//     const song = document.getElementById('inputCancion').value;
//     if (artist && song) {
//         fetchAndDisplayCovers(artist, song, 'coversResultContainer');
//     } else {
//         alert('Por favor, ingresa artista y canción.');
//     }
// });

async function fetchCoverImage(title, artist, fallbackImg) {
    try {
        if (!title || !artist) return fallbackImg;

        const response = await fetch(getItunesUrl(artist, title));
        const data = await response.json();

        if (data.resultCount > 0) {
            
            const closestMatch = data.results.find(item => {
                const trackMatch = item.trackName?.toLowerCase() === title.toLowerCase();
                const artistMatch = item.artistName?.toLowerCase() === artist.toLowerCase();
                return trackMatch && artistMatch;
            });

            if (closestMatch) {
                return getImageUrl(closestMatch.artworkUrl100, 320, 320);
            }

           
            return getImageUrl(data.results[0].artworkUrl100, 320, 320);
        }
    } catch (error) {
        console.error("Error buscando imagen en iTunes:", error);
    }

    return fallbackImg;
}

function updateCoverImages(img_url, title, artist) {
    const altText = `${title}, ${artist}`;

    $("#cover-background, #cover")
        .attr("src", img_url)
        .attr("alt", altText)
        .attr("width", 320)
        .attr("height", 320);
}

function getImageUrl(artworkUrl, width, height) {
    return artworkUrl.replace(/100x100/, `${width}x${height}`);
}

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
                const iTunesResponse = await fetch(getItunesUrl(part_data[0].artist.name, part_data[0].title));
                const iTunesData = await iTunesResponse.json();

                let img_url;
                if (iTunesData.resultCount === 0) {
                    img_url = $("#station_logo").attr('src');
                } else {
                    img_url = getImageUrl(iTunesData.results[0].artworkUrl100, 80, 80);
                }

                prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle", img_url);
            } else {
                prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle");
            }
        }
    } catch (error) {
        console.error("Error cargando la última canción:", error);
    }

    $('[data-toggle="popover"]').popover({
        trigger: 'focus',
        html: true
    });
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
                try {
                    const iTunesResponse = await fetch(getItunesUrl(song.artist.name, song.title));
                    const iTunesData = await iTunesResponse.json();

                    if (iTunesData.resultCount > 0) {
                        const exactMatch = iTunesData.results.find(
                            item =>
                                item.trackName?.toLowerCase() === song.title.toLowerCase() &&
                                item.artistName?.toLowerCase() === song.artist.name.toLowerCase()
                        );

                        img_url = exactMatch
                            ? getImageUrl(exactMatch.artworkUrl100, 100, 100)
                            : getImageUrl(iTunesData.results[0].artworkUrl100, 100, 100);
                    }
                } catch (error) {
                    console.warn(`Error obteniendo portada de iTunes para: ${song.artist.name} - ${song.title}`, error);
                }
            }

            appendTemplate("#song_row", rowIndex, song.artist.name, song.title, isJingle, img_url);
        }

        $('[data-toggle="popover"]').popover({
            trigger: 'focus',
            html: true
        });
    } catch (error) {
        console.error(`Error al cargar canciones desde Laut.fm para la estación: ${station_name}`, error);
    }
}

// End Itunes


function setDisplayName(apiData) {
    $("#api_lfm_display_name").html(apiData.display_name);
}

function handleApiError(_function) {
    try {
        _function;
    } catch (e) {
        console.error(e);
    }
}

function setDisplayName(apiData) {
    $("#api_lfm_display_name").html(apiData.display_name);
}

function setStationInformation(apiData) {
    $("#station_logo").attr('src', apiData.images.station_640x640 || apiData.images.station_120x120);
    $("#station_displayname").html(apiData.display_name);
    handleApiError(apiData.third_parties.facebook ? $("#fb-link").attr('href', apiData.third_parties.facebook.page) : $("#fb-link").hide());
    handleApiError(apiData.third_parties.twitter ? $("#tw-link").attr('href', "https://twitter.com/" + apiData.third_parties.twitter.name) : $("#tw-link").hide());
    handleApiError(apiData.third_parties.instagram ? $("#ig-link").attr('href', "https://instagram.com/" + apiData.third_parties.instagram.name) : $("#ig-link").hide());
}

function crawleLautApi(station_name) {
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
        setDisplayName(data);
        changeFavicon(data);
        createWebApp(data);
        document.title = data.display_name.toUpperCase() + " - PLAYER";
        station_info && setStationInformation(data);
    });
}

function crawlePlaylist(station_name) {
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
    });
}

function changeFavicon(apiData) {
    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let link = document.createElement('link'),
        oldLink = document.getElementById('dynamic-favicon');
    link.id = 'dynamic-favicon';
    link.rel = 'shortcut icon';
    link.href = apiData.images.station;
    if (oldLink) {
        document.head.removeChild(oldLink);
    }
    document.head.appendChild(link);
}


function getSong(station_name) {
    $.getJSON("https://api.laut.fm/station/" + station_name + "/current_song", function (current) {
        if (song_str !== (current.title + " " + current.artist.name)) {
            song_str = current.title + " " + current.artist.name;
            $("#api_lfm_current_song1").html("<strong>" + current.artist.name + "</strong>" + "<br>" + current.title);



        }
    })
}

function getWidth() {
    let wrapper = $("#nowplaying").width();
    let playing = $("#api_lfm_display_name").width() + $("#nowplaying span").width();
    $("#api_lfm_current_song1").width(wrapper - playing);
}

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

    })
    $('.mutebtn').on('click', function () {
        if (aud.muted == false) {
            aud.muted = true;
            $('.mute-unmute').removeClass('fa-volume-up');
            $('.mute-unmute').addClass('fa-volume-mute');
            $('.mute-unmute').addClass('muted');
        }
        else {
            aud.muted = false;
            $('.mute-unmute').removeClass('fa-volume-mute');
            $('.mute-unmute').removeClass('muted');
            $('.mute-unmute').addClass('fa-volume-up');
        }
    })
}

window.setInterval(CheckPlayerState, 5000);

function CheckPlayerState() {
    let aud = $('audio')[0];
    if (aud.paused) {
    } else {
        updateMetadata();
    }
}
function updateMetadata() {
    $.getJSON("https://api.laut.fm/station/" + station + "/current_song", function (current) {
        let npartist = current.artist.name;
        let nptitle = current.title;

        let itunesApiUrl = "https://itunes.apple.com/search?term=" + encodeURIComponent(npartist + " " + nptitle) + "&entity=song&limit=1";

        $.getJSON(itunesApiUrl, function (itunesData) {
            let artworkUrl = null;

            if (itunesData.results && itunesData.results.length > 0) {
                artworkUrl = itunesData.results[0].artworkUrl100.replace("100x100", "640x640"); 
            }
            if (!artworkUrl) {
                $.getJSON("https://api.laut.fm/station/" + station, function (apiData) {
                    artworkUrl = apiData.images.station_640x640;

                    navigator.mediaSession.metadata = new MediaMetadata({
                        title: nptitle,
                        artist: npartist,
                        album: apiData.display_name.toUpperCase(),
                        artwork: [
                            { src: artworkUrl, sizes: "640x640" }
                        ]
                    });
                });
            } else {
                
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: nptitle,
                    artist: npartist,
                    artwork: [
                        { src: artworkUrl, sizes: "640x640" }
                    ]
                });
            }
        });
    });
}


function appendTemplate(append_selector, track_nr, artist, title, jingle = false, cover = false) {
    let template;
    !cover ? template = "#song_detailed" : template = "#song_detailed_cover";
    let appended = $(append_selector).append(
        $(template).html()
            .replace("{{track_nr}}", track_nr)
            .replace("{{artist}}", artist)
            .replace("{{title}}", title)
    );
    !cover ? void .0 : appended.find('[src*="{{cover}}"]').each(function () {
        $(this).attr("src", cover);
    });
    replaceInPopover(appended, { artist: artist, title: title, jingle: jingle });
}

function prependTemplate(prepend_selector, track_nr, artist, title, jingle = false, cover = false) {
    let template;
    !cover ? template = "#song_detailed" : template = "#song_detailed_cover";
    let prepended = $(prepend_selector).prepend(
        $(template).html()
            .replace("{{track_nr}}", track_nr)
            .replace("{{artist}}", artist)
            .replace("{{title}}", title)
    );
    !cover ? void .0 : prepended.find('[src*="{{cover}}"]').each(function () {
        $(this).attr("src", cover)
    });
    replaceInPopover(prepended, { artist: artist, title: title, jingle: jingle });
}

function replaceInPopover(DOMElement, data) {
    DOMElement.find('[title*="{{artist}}"]').each(function () {
        $(this).attr("title", data.artist)
    });
    DOMElement.find('[data-content*="{{title}}"]').each(function () {
        badges && (data.jingle ? data.title += '<br /><span class="badge badge-pill badge-info">Jingle</span>' : data.title += '<br /><span class="badge badge-pill badge-danger">Musik</span>');
        $(this).attr("data-content", data.title)
    });
}
        
           

