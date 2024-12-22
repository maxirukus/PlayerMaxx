

function $_GET(param) {
    var vars = {};
    window.location.href.replace( location.hash, '' ).replace(
        /[?&]+([^=&]+)=?([^&]*)?/gi, // regexp
        function( m, key, value ) { // callback
            vars[key] = value !== undefined ? value : '';
        }
    );

    if ( param ) {
        return vars[param] ? vars[param] : null;
    }
    return vars;
}




function getImageUrl(url, width, height) {
    let imageUrl = url.substring(0, url.lastIndexOf('/')) + '/' + width + "x" + height + ".jpg";
    return imageUrl.replace(/^(http):\/\//gi, "https://")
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
        }}}
    

    
function coverLoop(song_url, station_img,) {
    setTimeout(function () {
        getCover(song_url, station_img);
        coverLoop(song_url, station_img);
    }, 5000)
}
function setDisplayName(apiData) {
    $("#api_lfm_display_name").html(apiData.display_name);}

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
    $('.mutebtn').on('click', function(){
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


/**
 * Obtiene la portada de la canción actual o usa una imagen por defecto.
 * @param {string} song_url - URL para obtener información de la canción.
 * @param {string} station_img - Imagen por defecto de la estación si no hay coincidencias.
 */
async function getCover(song_url, station_img) {
    try {
        const current = await $.getJSON(song_url);
        getLiveStatus(current);

        const currentSongStr = `${current.title}${current.artist.name}`;
        if (song_str === currentSongStr) return; // Evitar búsquedas repetidas

        const img_url = await fetchCoverImage(current.title, current.artist.name, station_img);
        updateCoverImages(img_url, current.title, current.artist.name);
    } catch (error) {
        console.error("Error obteniendo información de la canción:", error);
    }
}

/**
 * Genera una URL para buscar en iTunes una canción, álbum o artista.
 * @param {string} artist - Nombre del artista.
 * @param {string} song - Nombre de la canción.
 * @returns {string} URL de búsqueda en iTunes.
 */
function getItunesUrl(artist, song) {
    const baseUrl = "https://itunes.apple.com/search";
    const query = `term=${encodeURIComponent(artist)}+${encodeURIComponent(song)}`;
    const params = "entity=musicTrack,album&limit=5"; // Reducir a 5 resultados para optimizar
    return `${baseUrl}?${query}&${params}`;
}

/**
 * Busca la imagen de portada en iTunes o devuelve una imagen por defecto.
 * @param {string} title - Título de la canción.
 * @param {string} artist - Nombre del artista.
 * @param {string} fallbackImg - Imagen por defecto.
 * @returns {Promise<string>} URL de la imagen de portada.
 */
async function fetchCoverImage(title, artist, fallbackImg) {
    try {
        if (!title || !artist) return fallbackImg;

        const response = await $.getJSON(getItunesUrl(artist, title));
        if (response.resultCount > 0) {
            // Buscar coincidencia más cercana por título y artista
            const closestMatch = response.results.find(item => {
                const trackMatch = item.trackName?.toLowerCase() === title.toLowerCase();
                const artistMatch = item.artistName?.toLowerCase() === artist.toLowerCase();
                return trackMatch && artistMatch;
            });

            if (closestMatch) {
                return getImageUrl(closestMatch.artworkUrl100, 320, 320);
            }

            // Si no hay coincidencia exacta, devolver el primer resultado como fallback
            return getImageUrl(response.results[0].artworkUrl100, 320, 320);
        }
    } catch (error) {
        console.error("Error buscando imagen en iTunes:", error);
    }

    return fallbackImg; // Usar imagen por defecto si no hay resultados
}

/**
 * Actualiza las imágenes de portada en los elementos especificados.
 * @param {string} img_url - URL de la imagen.
 * @param {string} title - Título de la canción.
 * @param {string} artist - Nombre del artista.
 */
function updateCoverImages(img_url, title, artist) {
    const altText = `${title}, ${artist}`;

    $("#cover-background, #cover")
        .attr("src", img_url)
        .attr("alt", altText)
        .attr("width", 320)
        .attr("height", 320);
}

/**
 * Ajusta la URL de la imagen a las dimensiones deseadas.
 * @param {string} artworkUrl - URL de la imagen original.
 * @param {number} width - Ancho deseado.
 * @param {number} height - Altura deseada.
 * @returns {string} URL ajustada.
 */
function getImageUrl(artworkUrl, width, height) {
    return artworkUrl.replace(/100x100/, `${width}x${height}`);
}




function load_last_song(station_name) {
    $.getJSON("https://api.laut.fm/station/" + station_name + "/last_songs", function (part_data) {
        if (JSON.stringify(last_song_data_cache) !== JSON.stringify(part_data)) {
            last_song_data_cache = part_data.slice(0);
            part_data.shift();
            $("#song_row div.col-md-4:last-child").remove();
            !cover && $("#song_row").children().each(function () {
                $(".track_nr", this).text(parseInt($(".track_nr", this).text(), 10) + 1);
            });
            if (cover) {
                $.getJSON(getItunesUrl(part_data[0].artist.name, part_data[0].title), function (iTunesData) {
                    let img_url;
                    iTunesData.resultCount === 0 ? img_url = $("#station_logo").attr('src') : img_url = getImageUrl(iTunesData.results[0].artworkUrl100, 200, 200);
                    prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle", img_url);
                }).fail(function () {
                    prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle", $("#station_logo").attr('src'));
                });
            } else {
                prependTemplate("#song_row", 1, part_data[0].artist.name, part_data[0].title, part_data[0].type === "jingle");
            }

        }
    });

    $('[data-toggle="popover"]').popover({
        trigger: 'focus',
        html: true
    })
}

/**
 * Carga las últimas canciones de una estación y actualiza el DOM.
 * @param {string} station_name - Nombre de la estación.
 */
async function load_last_songs_fully(station_name) {
    try {
        // Obtener datos de las últimas canciones
        const full_data = await $.getJSON(`https://api.laut.fm/station/${station_name}/last_songs`);

        // Almacenar una copia completa de los datos
        last_song_data_cache = [...full_data];
        full_data.shift(); // Excluir la canción más reciente

        // Procesar cada canción restante
        for (const [index, song] of full_data.entries()) {
            const rowIndex = index + 2; // La fila en el DOM
            const isJingle = song.type === "jingle";
            let img_url = $("#station_logo").attr("src"); // Imagen predeterminada

            if (cover) {
                try {
                    // Buscar imagen en iTunes
                    const iTunesData = await $.getJSON(getItunesUrl(song.artist.name, song.title));
                    if (iTunesData.resultCount > 0) {
                        // Buscar coincidencia más cercana (exacta o parcial)
                        const exactMatch = iTunesData.results.find(
                            item =>
                                item.trackName?.toLowerCase() === song.title.toLowerCase() &&
                                item.artistName?.toLowerCase() === song.artist.name.toLowerCase()
                        );

                        img_url = exactMatch
                            ? getImageUrl(exactMatch.artworkUrl100, 200, 200)
                            : getImageUrl(iTunesData.results[0].artworkUrl100, 200, 200); // Fallback al primer resultado
                    }
                } catch (error) {
                    console.warn(`Error obteniendo portada de iTunes para: ${song.artist.name} - ${song.title}`, error);
                }
            }

            // Agregar al DOM con imagen obtenida o predeterminada
            appendTemplate("#song_row", rowIndex, song.artist.name, song.title, isJingle, img_url);
        }

        // Inicializar popovers después de cargar canciones
        $('[data-toggle="popover"]').popover({
            trigger: 'focus',
            html: true
        });
    } catch (error) {
        console.error(`Error al cargar canciones desde Laut.fm para la estación: ${station_name}`, error);
    }
}

/**
 * Genera una URL para buscar en iTunes una canción, álbum o artista.
 * @param {string} artist - Nombre del artista.
 * @param {string} song - Nombre de la canción.
 * @returns {string} URL de búsqueda en iTunes.
 */
function getItunesUrl(artist, song) {
    const baseUrl = "https://itunes.apple.com/search";
    const query = `term=${encodeURIComponent(artist)}+${encodeURIComponent(song)}`;
    const params = "entity=musicTrack,album&limit=5"; // Reducido a 5 resultados
    return `${baseUrl}?${query}&${params}`;
}

/**
 * Ajusta la URL de la imagen a las dimensiones deseadas.
 * @param {string} artworkUrl - URL original de la imagen.
 * @param {number} width - Ancho deseado.
 * @param {number} height - Altura deseada.
 * @returns {string} URL ajustada.
 */
function getImageUrl(artworkUrl, width, height) {
    return artworkUrl.replace(/100x100/, `${width}x${height}`);
}





function setDisplayName(apiData) {
    $("#api_lfm_display_name").html(apiData.display_name);
}

function handleApiError(_function) {
    try{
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
            $("#api_lfm_current_song1").html("<strong>"+ current.artist.name + "</strong>"+ "<br>" +  current.title);
            
            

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
    $('.mutebtn').on('click', function(){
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

async function updateMetadata() {
    try {
        // Obtener información de la canción actual
        const current = await $.getJSON(`https://api.laut.fm/station/${station}/current_song`);
        const npartist = current.artist.name;
        const nptitle = current.title;

        // Buscar carátula en la API de iTunes
        const coverArtUrl = await searchiTunesCover(npartist, nptitle);

        // Configurar metadatos de MediaSession
        navigator.mediaSession.metadata = new MediaMetadata({
            artist: npartist,
            title: nptitle,
            album: `${npartist} - ${nptitle}`,
            artwork: coverArtUrl
                ? [
                    { src: coverArtUrl, sizes: "500x500" } // Carátula obtenida
                ]
                : [
                    { src: "default-cover.jpg", sizes: "500x500" } // Imagen predeterminada
                ]
        });
    } catch (error) {
        console.error("Error al actualizar los metadatos:", error);
    }
}

/**
 * Busca una canción en la API de iTunes para obtener la carátula.
 * @param {string} artist - Nombre del artista.
 * @param {string} title - Título de la canción.
 * @returns {Promise<string|null>} URL de la carátula.
 */
async function searchiTunesCover(artist, title) {
    try {
        const query = `${encodeURIComponent(artist)} ${encodeURIComponent(title)}`;
        const url = `https://itunes.apple.com/search?term=${query}&limit=1&media=music`;

        const response = await $.getJSON(url);
        if (response.results && response.results.length > 0) {
            const result = response.results[0];
            // La API de iTunes devuelve una URL de carátula de 100x100 por defecto.
            // Modificamos la URL para obtener una versión más grande.
            return result.artworkUrl100.replace("100x100", "500x500");
        }
    } catch (error) {
        console.error("Error buscando en la API de iTunes:", error);
    }
    return null; // Sin carátula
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
    replaceInPopover(appended, {artist: artist, title: title, jingle: jingle});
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
    replaceInPopover(prepended, {artist: artist, title: title, jingle: jingle});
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







