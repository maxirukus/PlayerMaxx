
// ==========================================
// VARIABLES GLOBALES (PROTEGIDAS)
// ==========================================
var $_GET = function(param) {
    var vars = {};
    window.location.href.replace(location.hash, '').replace(
        /[?&]+([^=&]+)=?([^&]*)?/gi,
        function (m, key, value) {
            vars[key] = value !== undefined ? value : '';
        }
    );
    if (param) return vars[param] ? vars[param] : null;
    return vars;
};

// Inicialización segura de variables globales
window.station = window.station || $_GET('station') || '';
window.color = window.color || '333';
window.cover = (typeof window.cover !== 'undefined') ? window.cover : true;
window.badges = (typeof window.badges !== 'undefined') ? window.badges : true;
window.sender = window.sender || 'Laut.fm';
window.live = window.live || null;
window.song_str = window.song_str || '';
window.last_song_data_cache = window.last_song_data_cache || [];
window.currentTrackStr = "";
window.syncInProgress = false;
window._lastHistoryHash = "";

// ==========================================
// CACHÉ + COLA DE PETICIONES (SEGURO)
// ==========================================
var CoverCache = (function() {
    var PREFIX = 'lfm_cover_';
    var TTL = 24 * 60 * 60 * 1000; // 24h

    function _getKey(a, t) { return PREFIX + (a + '||' + t).toLowerCase().replace(/[^a-z0-9]/g, '_'); }
    function _isExpired(ts) { return Date.now() - ts > TTL; }

    return {
        get: function(artist, title) {
            if (!window.cover) return null;
            try {
                var key = _getKey(artist, title);
                var raw = localStorage.getItem(key);
                if (!raw) return null;
                var data = JSON.parse(raw);
                if (_isExpired(data.ts)) { localStorage.removeItem(key); return null; }
                return data.url;
            } catch(e) { return null; }
        },
        set: function(artist, title, url) {
            if (!window.cover || !url) return;
            try {
                var key = _getKey(artist, title);
                localStorage.setItem(key, JSON.stringify({ url: url, ts: Date.now() }));
            } catch(e) {
                // Si falla (quota exceeded), limpiar y reintentar
                if (e.name === 'QuotaExceededError') {
                    var keys = Object.keys(localStorage).filter(function(k){ return k.indexOf(PREFIX) === 0; });
                    for (var i = 0; i < Math.min(50, keys.length); i++) localStorage.removeItem(keys[i]);
                }
            }
        }
    };
})();

var RequestQueue = (function() {
    var active = 0;
    var max = 2;
    var queue = [];
    var pending = {};

    function process() {
        while (active < max && queue.length > 0) {
            active++;
            var task = queue.shift();
            task().finally(function() { active--; process(); });
        }
    }

    return {
        add: function(key, fn) {
            if (pending[key]) return pending[key];
            var promise = new Promise(function(resolve, reject) {
                var execute = function() {
                    return fn().then(function(res) { delete pending[key]; resolve(res); })
                               .catch(function(err) { delete pending[key]; reject(err); });
                };
                queue.push(execute);
                pending[key] = execute();
                process();
            });
            return promise;
        }
    };
})();

// ==========================================
// FUNCIONES EXISTENTES (MEJORADAS PERO COMPATIBLES)
// ==========================================
function extractPrimaryArtist(fullArtist) {
    if (!fullArtist) return '';
    var separators = [/\s+[&]\s+/i, /\s+feat\.?\s+/i, /\s+ft\.?\s+/i, /\s+featuring\s+/i, /\s+,\s+/, /\s+x\s+/i, /\s+vs\.?\s+/i, /\s+with\s+/i];
    for (var i = 0; i < separators.length; i++) {
        var match = fullArtist.split(separators[i]);
        if (match.length > 1) return match[0].trim();
    }
    return fullArtist.trim();
}

function artistMatches(deezerArtist, searchArtist) {
    if (!deezerArtist || !searchArtist) return false;
    var a = deezerArtist.toLowerCase().trim();
    var b = searchArtist.toLowerCase().trim();
    if (a === b) return true;
    if (a.indexOf(b) !== -1 || b.indexOf(a) !== -1) return true;
    var primaryB = extractPrimaryArtist(searchArtist).toLowerCase();
    if (a.indexOf(primaryB) !== -1 || primaryB.indexOf(a) !== -1) return true;
    return false;
}

function coverKey(artist, title) { return (artist + "||" + title).toLowerCase(); }

// ==========================================
// MOTOR DE PORTADAS (OPTIMIZADO Y SEGURO)
// ==========================================
function fetchDeezerCover(artist, title) {
    if (!artist || !title) return Promise.resolve(null);
    var key = coverKey(artist, title);
    var cached = CoverCache.get(artist, title);
    if (cached) return Promise.resolve(cached);

    return RequestQueue.add(key, function() {
        return new Promise(function(resolve) {
            // 1. Intentar iTunes primero (API estable)
            fetchItunesCover(artist, title, function(itunesUrl) {
                if (itunesUrl) { CoverCache.set(artist, title, itunesUrl); resolve(itunesUrl); return; }
                
                // 2. Fallback a Deezer (si se reactiva)
                _fetchDeezerCoverSafe(artist, title, function(deezerUrl) {
                    if (deezerUrl) { CoverCache.set(artist, title, deezerUrl); resolve(deezerUrl); return; }
                    resolve(null);
                });
            });
        });
    });
}

function _fetchDeezerCoverSafe(artist, title, callback) {
    var cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
    var primary = extractPrimaryArtist(artist);
    var urls = [
        'https://api.deezer.com/search?q=' + encodeURIComponent('artist:"' + artist + '" track:"' + cleanTitle + '"') + '&limit=10&appid=518642',
        primary !== artist ? 'https://api.deezer.com/search?q=' + encodeURIComponent('artist:"' + primary + '" track:"' + cleanTitle + '"') + '&limit=10&appid=518642' : null,
        'https://api.deezer.com/search?q=' + encodeURIComponent('track:"' + cleanTitle + '"') + '&limit=15&appid=518642'
    ];
    
    var tried = 0;
    function tryNext() {
        if (tried >= urls.length || !urls[tried]) { callback(null); return; }
        var url = urls[tried];
        tried++;
        var ctrl = new AbortController();
        var timeout = setTimeout(function() { ctrl.abort(); }, 3000);
        
        fetch(url, { signal: ctrl.signal })
            .then(r => r.json())
            .then(data => {
                clearTimeout(timeout);
                var best = _pickBestCover(data, artist, title);
                if (best) { callback(best); } else { tryNext(); }
            })
            .catch(() => { clearTimeout(timeout); tryNext(); });
    }
    tryNext();
}

function _pickBestCover(data, artist, title) {
    if (!data || !data.data || data.data.length === 0) return null;
    var clean = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim().toLowerCase();
    var album = null, single = null, any = null;
    
    for (var i = 0; i < data.data.length; i++) {
        var t = data.data[i];
        if (!t.album || !t.album.cover_xl) continue;
        var tTitle = (t.title || '').toLowerCase();
        if (tTitle.indexOf(clean) === -1 && clean.indexOf(tTitle) === -1) continue;
        
        var aMatch = artistMatches(t.artist && t.artist.name, artist);
        if (aMatch && t.album.type === 'album') return t.album.cover_xl;
        if (t.album.type === 'album' && !album) album = t.album.cover_xl;
        if (aMatch && t.album.type === 'single' && !single) single = t.album.cover_xl;
        if (aMatch && !any) any = t.album.cover_xl;
    }
    return album || single || any;
}

function fetchItunesCover(artist, title, callback) {
    if (!artist || !title) return callback(null);
    var q = encodeURIComponent(artist + ' ' + title);
    var ctrl = new AbortController();
    var timeout = setTimeout(function() { ctrl.abort(); }, 3000);
    
    fetch('https://itunes.apple.com/search?term=' + q + '&entity=song&limit=10&media=music', { signal: ctrl.signal })
        .then(r => r.json())
        .then(data => {
            clearTimeout(timeout);
            if (!data.results || data.results.length === 0) return callback(null);
            
            var bad = ['greatest hits', 'best of', 'lo mejor', 'éxitos', 'recopilatorio', 'collection', 'essential', 'platinum', 'gold'];
            var searchA = artist.toLowerCase();
            var searchT = title.toLowerCase().replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
            
            for (var i = 0; i < data.results.length; i++) {
                var tr = data.results[i];
                var alb = (tr.collectionName || '').toLowerCase();
                if (bad.some(w => alb.indexOf(w) !== -1)) continue;
                var art = (tr.artistName || '').toLowerCase();
                if (art.indexOf(searchA) === -1 && searchA.indexOf(art) === -1) continue;
                var ttl = (tr.trackName || '').toLowerCase().replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
                if (ttl.indexOf(searchT) === -1 && searchT.indexOf(ttl) === -1) continue;
                if (tr.artworkUrl100) return callback(tr.artworkUrl100.replace('100x100', '600x600'));
            }
            // Fallback seguro
            var first = data.results[0];
            callback(first.artworkUrl100 ? first.artworkUrl100.replace('100x100', '600x600') : null);
        })
        .catch(() => { clearTimeout(timeout); callback(null); });
}

function updateCoverImages(img_url, title, artist) {
    if (!img_url) return;
    $("#cover-background, #cover").attr({ src: img_url, alt: (title||'') + ', ' + (artist||''), width: 320, height: 320 }).css('opacity', 1);
}

// ==========================================
// FUNCIONES LAUT.FM (SIN CAMBIOS + PROTECCIÓN)
// ==========================================
function getLiveStatus(json_song) {
    if (json_song && json_song.live !== undefined) {
        var isLive = json_song.live.toString();
        if (window.live !== isLive) {
            if (json_song.live) { $('#live p i').removeClass('notLive').addClass('blink-2'); $('#live p span').html('On Live'); }
            else { $('#live p i').removeClass('blink-2').addClass('notLive'); $('#live p span').html('Off Live'); }
            window.live = isLive;
        }
    }
}

function setDisplayName(apiData) { if (apiData && apiData.display_name) $("#api_lfm_display_name").html(apiData.display_name); }
function handleApiError(fn) { try { if (typeof fn === 'function') fn(); } catch(e) {} }

function setStationInformation(apiData) {
    if (!apiData || !apiData.images) return;
    $("#station_logo").attr('src', apiData.images.station_640x640 || apiData.images.station_120x120);
    $("#station_displayname").html(apiData.display_name || '');
    handleApiError(function() { apiData.third_parties && apiData.third_parties.facebook ? $("#fb-link").attr('href', apiData.third_parties.facebook.page) : $("#fb-link").hide(); });
    handleApiError(function() { apiData.third_parties && apiData.third_parties.twitter ? $("#tw-link").attr('href', "https://twitter.com/" + apiData.third_parties.twitter.name) : $("#tw-link").hide(); });
    handleApiError(function() { apiData.third_parties && apiData.third_parties.instagram ? $("#ig-link").attr('href', "https://instagram.com/" + apiData.third_parties.instagram.name) : $("#ig-link").hide(); });
}

function changeFavicon(apiData) {
    if (!apiData || !apiData.images || !apiData.images.station) return;
    var head = document.head || document.getElementsByTagName('head')[0];
    var link = document.createElement('link');
    var old = document.getElementById('dynamic-favicon');
    link.id = 'dynamic-favicon'; link.rel = 'shortcut icon'; link.href = apiData.images.station;
    if (old) head.removeChild(old);
    head.appendChild(link);
}

function createWebApp(apiData) {
    if (!apiData || !apiData.images) return;
    var setMeta = function(id, tag, attrs) {
        var el = document.getElementById(id);
        if (!el) { el = document.createElement(tag); el.id = id; document.head.appendChild(el); }
        for (var k in attrs) { if (k === 'content' || k === 'href') el[k] = attrs[k]; else el.setAttribute(k, attrs[k]); }
    };
    setMeta('dynamic-webapp-1', 'link', { rel: 'icon', type: 'image/png', sizes: '96x96', href: apiData.images.station_120x120 });
    setMeta('dynamic-webapp-2', 'link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: apiData.images.station_80x80 });
    setMeta('dynamic-webapp-3', 'meta', { name: 'theme-color', content: '#' + window.color });
    setMeta('dynamic-webapp-4', 'link', { rel: 'apple-touch-icon', sizes: '180x180', href: apiData.images.station });
    setMeta('dynamic-webapp-5', 'meta', { name: 'msapplication-TileColor', content: '#' + window.color });
    setMeta('dynamic-webapp-6', 'meta', { name: 'msapplication-TileImage', content: apiData.images.station });
    setMeta('dynamic-webapp-7', 'link', { rel: 'shortcut icon', sizes: '1024x1024', href: apiData.images.station_640x640 });
}

function crawleLautApi(station_name) {
    if (!station_name) return;
    $.getJSON("https://api.laut.fm/station/" + station_name, function (data) {
        setDisplayName(data); changeFavicon(data); createWebApp(data);
        document.title = (data.display_name || 'Radio').toUpperCase() + " - PLAYER";
        if (typeof window.station_info !== 'undefined' && window.station_info) setStationInformation(data);
    }).fail(function() { console.warn('Laut.fm API no responde'); });
}

// ==========================================
// REPRODUCTOR & SINCRONIZACIÓN (SEGUROS)
// ==========================================
function audiobtn(autoplay, station) {
    if (!station) return;
    var aud = $('audio')[0];
    if (!aud) return;
    aud.src = 'https://stream.laut.fm/' + station;
    aud.title = window.sender + ' - LIVE';
    if (autoplay) { aud.play().catch(function(){}); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); }
    $('.playbtn').off('click').on('click', function () {
        if (aud.paused) { aud.play().catch(function(){}); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); }
        else { aud.pause(); $('.play-pause').removeClass('fa-stop').addClass('fa-play'); $('.icon.audio').addClass('hidden'); }
    });
    $('.mutebtn').off('click').on('click', function () {
        if (!aud.muted) { aud.muted = true; $('.mute-unmute').removeClass('fa-volume-up').addClass('fa-volume-mute').addClass('muted'); }
        else { aud.muted = false; $('.mute-unmute').removeClass('fa-volume-mute').removeClass('muted').addClass('fa-volume-up'); }
    });
}

function getWidth() {
    var wrapper = $("#nowplaying").width();
    var playing = $("#api_lfm_display_name").width() + $("#nowplaying span").width();
    $("#api_lfm_current_song1").width(wrapper - playing);
}

function syncPlayerData() {
    if (window.syncInProgress || !window.station) return;
    window.syncInProgress = true;
    
    fetch('https://api.laut.fm/station/' + window.station + '/current_song', { cache: 'no-store' })
        .then(r => r.json())
        .then(current => {
            getLiveStatus(current);
            var newStr = (current.title || '') + ' - ' + (current.artist && current.artist.name ? current.artist.name : '');
            if (window.currentTrackStr === newStr) { window.syncInProgress = false; return; }

            var isFirst = (window.currentTrackStr === "");
            window.currentTrackStr = newStr;
            window.song_str = (current.title || '') + ' ' + (current.artist && current.artist.name ? current.artist.name : '');
            var station_img = $("#station_logo").attr('src') || "";

            $("#api_lfm_current_song1").html("<strong>" + (current.artist && current.artist.name ? current.artist.name : 'Desconocido') + "</strong><br>" + (current.title || 'Sin título'));

            var cached = CoverCache.get(current.artist && current.artist.name, current.title);
            if (cached) {
                updateCoverImages(cached, current.title, current.artist && current.artist.name);
                _updateMediaSession(current.title, current.artist && current.artist.name, cached);
            } else if (isFirst) {
                updateCoverImages(station_img, current.title, current.artist && current.artist.name);
                _updateMediaSession(current.title, current.artist && current.artist.name, station_img);
            }

            if (!cached) {
                setTimeout(function() {
                    fetchDeezerCover(current.artist && current.artist.name, current.title).then(function(url) {
                        if (url && url !== station_img) {
                            updateCoverImages(url, current.title, current.artist && current.artist.name);
                            _updateMediaSession(current.title, current.artist && current.artist.name, url);
                        }
                    });
                }, 100);
            }

            if (!isFirst && typeof load_last_song === 'function') load_last_song(window.station);
        })
        .catch(function(e) { console.debug("Sync error:", e); })
        .finally(function() { window.syncInProgress = false; });
}

function _updateMediaSession(title, artist, artwork) {
    if ('mediaSession' in navigator && title && artist) {
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: title, artist: artist,
                artwork: [{ src: artwork, sizes: "600x600", type: "image/jpeg" }]
            });
        } catch(e) {}
    }
}

// ==========================================
// HISTORIAL (SEGURO)
// ==========================================
function load_last_song(station_name) {
    if (!station_name) return;
    fetch('https://api.laut.fm/station/' + station_name + '/last_songs')
        .then(r => r.json())
        .then(data => {
            var hash = JSON.stringify(data.slice(0, 2));
            if (hash === window._lastHistoryHash) return;
            window._lastHistoryHash = hash;
            
            data.shift();
            if (!data[0]) return;
            
            $("#song_row div.col-md-4:last-child").remove();
            if (!window.cover) {
                $("#song_row").children().each(function () {
                    $(".track_nr", this).text(parseInt($(".track_nr", this).text(), 10) + 1);
                });
            }
            
            var song = data[0];
            var fallback = $("#station_logo").attr('src');
            var cached = window.cover ? CoverCache.get(song.artist && song.artist.name, song.title) : null;
            var img = (window.cover && cached) ? cached : (window.cover ? fallback : false);
            
            prependTemplate("#song_row", 1, song.artist && song.artist.name ? song.artist.name : '', song.title || '', song.type === "jingle", img);
            
            if (window.cover && !cached) {
                setTimeout(function() {
                    fetchDeezerCover(song.artist && song.artist.name, song.title).then(function(url) {
                        if (url) $('#song_row').children().first().find('img').attr('src', url);
                    });
                }, 150);
            }
        })
        .catch(function(e) { console.debug("History error:", e); });
}

function load_last_songs_fully(station_name) {
    if (!station_name) return;
    fetch('https://api.laut.fm/station/' + station_name + '/last_songs')
        .then(r => r.json())
        .then(full => {
            window._lastHistoryHash = JSON.stringify(full.slice(0, 2));
            full.shift();
            var fallback = $("#station_logo").attr("src");
            
            for (var i = 0; i < full.length; i++) {
                var s = full[i];
                var cached = window.cover ? CoverCache.get(s.artist && s.artist.name, s.title) : null;
                var img = (window.cover && cached) ? cached : (window.cover ? fallback : false);
                appendTemplate("#song_row", i + 2, s.artist && s.artist.name ? s.artist.name : '', s.title || '', s.type === "jingle", img);
                
                if (window.cover && !cached && i < 3) {
                    (function(idx, art, tit) {
                        setTimeout(function() {
                            fetchDeezerCover(art, tit).then(function(url) {
                                if (url) $('#song_row').children().eq(idx).find('img').attr('src', url);
                            });
                        }, 200 * idx);
                    })(i, s.artist && s.artist.name ? s.artist.name : '', s.title);
                }
            }
        })
        .catch(function(e) { console.debug("Full history error:", e); });
}

// ==========================================
// TEMPLATES & INIT (SIN CAMBIOS + SEGURIDAD)
// ==========================================
function appendTemplate(sel, nr, art, tit, jingle, url) {
    if (!$(sel).length || !$(url ? "#song_detailed_cover" : "#song_detailed").length) return;
    var t = $(url ? "#song_detailed_cover" : "#song_detailed").html();
    var el = $(sel).append(t.replace("{{track_nr}}", nr).replace("{{artist}}", art||'').replace("{{title}}", tit||''));
    if (url) el.find('[src*="{{cover}}"]').attr("src", url);
    replaceInPopover(el, { artist: art, title: tit, jingle: jingle });
}

function prependTemplate(sel, nr, art, tit, jingle, url) {
    if (!$(sel).length || !$(url ? "#song_detailed_cover" : "#song_detailed").length) return;
    var t = $(url ? "#song_detailed_cover" : "#song_detailed").html();
    var el = $(sel).prepend(t.replace("{{track_nr}}", nr).replace("{{artist}}", art||'').replace("{{title}}", tit||''));
    if (url) el.find('[src*="{{cover}}"]').attr("src", url);
    replaceInPopover(el, { artist: art, title: tit, jingle: jingle });
}

function replaceInPopover(DOM, data) {
    if (!DOM || !DOM.length) return;
    DOM.find('[title*="{{artist}}"]').attr("title", data.artist || '');
    DOM.find('[data-content*="{{title}}"]').each(function() {
        var c = data.title || '';
        if (typeof window.badges !== 'undefined' && window.badges) {
            c += '<br /><span class="badge badge-pill ' + (data.jingle ? 'badge-info">Jingle' : 'badge-danger">Musik') + '</span>';
        }
        $(this).attr("data-content", c);
    });
}

// ==========================================
// ARRANQUE SEGURO
// ==========================================
$(function () {
    // Captura errores globales para que no rompan la página
    window.onerror = function(msg, url, line, col, err) {
        console.warn('[Player Error]', msg, 'Line:', line);
        return true; // Evita que el navegador muestre error y detenga ejecución
    };

    try {
        if (typeof window.station !== 'undefined' && window.station) {
            if (typeof audiobtn === 'function') audiobtn(false, window.station);
            crawleLautApi(window.station);
            syncPlayerData();
            
            // Polling inteligente
            setInterval(function() {
                if (!document.hidden) syncPlayerData();
            }, 8000);
        }
        $(window).on('resize', function() { if (typeof getWidth === 'function') getWidth(); });
    } catch(e) { console.warn('Init error:', e); }
});
