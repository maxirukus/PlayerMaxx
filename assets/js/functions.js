// ==========================================
// CONFIGURACIÓN & VARIABLES GLOBALES ORIGINALES
// ==========================================
// Variables de control de la plantilla (obligatorias para que ejecute los bloques)
var station_info = true;
var current_show = true;
var next_show = true;
var color = window.color || '333';
var sender = window.sender || 'Laut.fm';
var song_str = '';

function $_GET(param) {
    let vars = {};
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

// Inicialización segura del nombre de la estación
window.station = window.station || $_GET('station') || '';
// Clonamos a la variable global que usa la plantilla internamente en sus bucles
var station = window.station; 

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

function setCurrentPlaylist(apiData) {
    if(apiData.current_playlist) {
        $("#show_start").html(apiData.current_playlist.hour || '');
        $("#show_name").html(apiData.current_playlist.name || '');
        $("#show_description").html(apiData.current_playlist.description || '');
    }
}

function setNextPlaylist(apiData) {
    if(apiData.next_playlist) {
        $("#next_start").html(apiData.next_playlist.hour || '');
        $("#next_name").html(apiData.next_playlist.name || '');
        $("#next_description").html(apiData.next_playlist.description || '');
    }
}

// 🌐 CONFIGURACIÓN REESCRITA CON SOPORTE DE FACEBOOK EXCLUSIVO
function setStationInformation(apiData) {
    $("#station_logo").attr('src', apiData.images.station_640x640 || apiData.images.station_120x120);
    $("#station_displayname").html(apiData.display_name);
    $("#station_slogan").html(apiData.format);
    $("#station_description").html(apiData.description);
    
    handleApiError(apiData.third_parties.website ? $("#hp-link").attr('href', apiData.third_parties.website.url).show() : $("#hp-link").hide());
    handleApiError(apiData.page_url ? $("#lfm-link").attr('href', apiData.page_url).show() : $("#lfm-link").hide());
    handleApiError(apiData.third_parties.rss ? $("#rss-link").attr('href', apiData.third_parties.rss.url).show() : $("#rss-link").hide());
    
    // 🎯 INTERCEPCIÓN ULTRA-SEGUIDA DE LAS PÁGINAS DE FACEBOOK
    let cleanName = (window.station || '').toLowerCase().replace(/-/g, '').trim();
    let manualFB = "";

    if (cleanName.indexOf('megadisco') !== -1 || cleanName.indexOf('megaradio') !== -1) {
        manualFB = "https://www.facebook.com/megadiscoradio";
    } 
    else if (cleanName.indexOf('onlyhits') !== -1) {
        manualFB = "https://www.facebook.com/onlyhitsradio";
    } 
    else if (cleanName.indexOf('romantic') !== -1) {
        manualFB = "https://www.facebook.com/onlyromanticradio";
    }

    if (manualFB !== "") {
        // Forzamos tus enlaces directos ignorando lo que venga de Alemania
        $("#fb-link").attr('href', manualFB).css('display', 'inline-block').show();
    } else {
        // Comportamiento original por si usas otra emisora de test
        handleApiError(apiData.third_parties.facebook ? $("#fb-link").attr('href', apiData.third_parties.facebook.page).show() : $("#fb-link").hide());
    }

    handleApiError(apiData.third_parties.twitter ? $("#tw-link").attr('href', "https://twitter.com/" + apiData.third_parties.twitter.name).show() : $("#tw-link").hide());
    handleApiError(apiData.third_parties.instagram ? $("#ig-link").attr('href', "https://instagram.com/" + apiData.third_parties.instagram.name).show() : $("#ig-link").hide());
    handleApiError(apiData.third_parties.radiode ? $("#radiode-link").attr('href', apiData.third_parties.radiode.url).show() : $("#radiode-link").hide());
    handleApiError(apiData.third_parties.phonostar ? $("#phonostar-link").attr('href', apiData.third_parties.phonostar.url).show() : $("#phonostar-link").hide());
    handleApiError(apiData.third_parties.tunein ? $("#tunein-link").attr('href', apiData.third_parties.tunein.url).show() : $("#tunein-link").hide());
    handleApiError($("#m3u-link").attr('href', apiData.stream_url + ".m3u"));
    handleApiError($("#pls-link").attr('href', apiData.stream_url + ".pls"));
}

function crawleLautApi(station_name) {
    if(!station_name) return;
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
        setDisplayName(data);
        changeFavicon(data);
        createWebApp(data);
        document.title = data.display_name.toUpperCase() + " - PLAYER";
        station_info && setStationInformation(data);
        current_show && setCurrentPlaylist(data);
        next_show && setNextPlaylist(data);
    });
}

function crawlePlaylist(station_name) {
    if(!station_name) return;
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
        current_show && setCurrentPlaylist(data);
        next_show && setNextPlaylist(data);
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

function createWebApp(apiData) {
    document.head || (document.head = document.getElementsByTagName('head')[0]);
    let segments = [
        { id: 'dynamic-webapp-1', tag: 'link', rel: 'icon', type: 'image/png', size: '96x96', href: apiData.images.station_120x120 },
        { id: 'dynamic-webapp-2', tag: 'link', rel: 'icon', type: 'image/png', size: '32x32', href: apiData.images.station_80x80 },
        { id: 'dynamic-webapp-3', tag: 'meta', name: 'theme-color', content: '#' + color },
        { id: 'dynamic-webapp-4', tag: 'link', rel: 'apple-touch-icon', size: '180x180', href: apiData.images.station },
        { id: 'dynamic-webapp-5', tag: 'meta', name: 'msapplication-TileColor', content: '#' + color },
        { id: 'dynamic-webapp-6', tag: 'meta', name: 'msapplication-TileImage', content: apiData.images.station },
        { id: 'dynamic-webapp-7', tag: 'link', rel: 'shortcut icon', sizes: '1024x1024', href: apiData.images.station_640x640 }
    ];

    segments.forEach(function(seg) {
        let el = document.getElementById(seg.id);
        if (el) document.head.removeChild(el);
        let newEl = document.createElement(seg.tag);
        newEl.id = seg.id;
        if(seg.rel) newEl.rel = seg.rel;
        if(seg.type) newEl.type = seg.type;
        if(seg.size) newEl.setAttribute('sizes', seg.size);
        if(seg.href) newEl.href = seg.href;
        if(seg.name) newEl.name = seg.name;
        if(seg.content) newEl.content = seg.content;
        document.head.appendChild(newEl);
    });
}

function getSong(station_name) {
    if(!station_name) return;
    $.getJSON("https://api.laut.fm/station/" + station_name + "/current_song", function (current) {
        let artistName = (typeof current.artist === 'object') ? current.artist.name : current.artist;
        let currentString = current.title + " " + artistName;
        if (song_str !== currentString) {
            song_str = currentString;
            $("#api_lfm_current_song1").html("<b>" + artistName + "</b> mit: " + current.title);
        }
    });
}

function getWidth() {
    let wrapper = $("#nowplaying").width();
    let playing = $("#api_lfm_display_name").width() + $("#nowplaying span").width();
    $("#api_lfm_current_song1").width(wrapper - playing);
}

function audiobtn(autoplay, station_name) {
    if(!station_name) return;
    let aud = $('audio')[0];
    if(!aud) return;

    // Quitar guiones solo para el streaming de audio si es necesario
    let streamStation = station_name.replace(/-/g, '');
    aud.src = 'https://stream.laut.fm/' + streamStation;
    aud.title = sender + ' - LIVE';
    
    if (autoplay) {
        aud.play().catch(function(){});
        $('.play-pause').removeClass('fa-play').addClass('fa-stop');
        $('.icon.audio').removeClass('hidden');
    }
    
    $('.playbtn').off('click').on('click', function () {
        if (aud.paused) {
            aud.play().catch(function(){});
            $('.play-pause').removeClass('fa-play').addClass('fa-stop');
            $('.icon.audio').removeClass('hidden');
        } else {
            aud.pause();
            $('.play-pause').removeClass('fa-stop').addClass('fa-play');
            $('.icon.audio').addClass('hidden');
        }
    });

    $('.mutebtn').off('click').on('click', function(){
        if (aud.muted == false) {
            aud.muted = true;
            $('.mute-unmute').removeClass('fa-volume-up').addClass('fa-volume-mute').addClass('muted');
        }
        else {
            aud.muted = false;
            $('.mute-unmute').removeClass('fa-volume-mute').removeClass('muted').addClass('fa-volume-up');
        }
    });
}

function CheckPlayerState() {
    let aud = $('audio')[0];
    if (aud && !aud.paused) {
        updateMetadata();
    }
}

function updateMetadata() {
    if(!window.station) return;
    $.getJSON("https://api.laut.fm/station/" + window.station + "/current_song", function (current) {
        let artistName = (typeof current.artist === 'object') ? current.artist.name : current.artist;
        let npartist = artistName;
        let nptitle = current.title;
        
        if('mediaSession' in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: nptitle,
                artist: npartist,
            });
            
            $.getJSON("https://api.laut.fm/station/" + window.station, function (apiData) {
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: nptitle,
                    artist: npartist,
                    album: apiData.display_name.toUpperCase(),
                    artwork: [
                        {src: apiData.images.station_80x80, sizes: "80x80"},
                        {src: apiData.images.station_120x120, sizes: "120x120"},
                        {src: apiData.images.station_640x640, sizes: "640x640"}
                    ]
                });
            });
        }
    });
}

// ==========================================
// EJECUCIÓN AUTOMÁTICA DE ENTRADA
// ==========================================
$(function() {
    if (window.station) {
        // Lanzamos las consultas originales pasando el nombre con guiones
        crawleLautApi(window.station);
        getSong(window.station);
        audiobtn(true, window.station);
        
        // Intervalo original para refrescar canción cada 5 segundos
        window.setInterval(function() {
            getSong(window.station);
        }, 5000);
        
        // Intervalo de estado original de la plantilla
        window.setInterval(CheckPlayerState, 5000);
    }
});
