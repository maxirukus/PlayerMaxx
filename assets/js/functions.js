// ==========================================
// CONFIGURACIÓN & VARIABLES GLOBALES
// ==========================================
var $_GET = function(param) {
    var vars = {};
    window.location.href.replace(location.hash, '').replace(
        /[?&]+([^=&]+)=?([^&]*)?/gi,
        function (m, key, value) { vars[key] = value !== undefined ? value : ''; }
    );
    return param ? (vars[param] || null) : vars;
};

// 🎯 CONSERVAMOS EL NOMBRE DE LA URL EXACTO (Con guiones para la API de Laut.fm)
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
window._isFirstLoad = true;

var COVER_CONFIG = {
    DEBUG: false,              
    MAX_CONCURRENT: 2,        
    TIMEOUT_MS: 5000,          
    CACHE_TTL_HOURS: 24,       
    LAST_FM_API_KEY: '',      
    USE_DEEZER: false          
};

// ==========================================
// CACHÉ DE PORTADAS
// ==========================================
var CoverCache = (function() {
    var PREFIX = 'lfm_cover_';
    var TTL = COVER_CONFIG.CACHE_TTL_HOURS * 60 * 60 * 1000;
    function _getKey(a, t) { return PREFIX + (a + '||' + t).toLowerCase().replace(/[^a-z0-9]/g, '_'); }
    return {
        get: function(a, t) {
            if (!window.cover) return null;
            try { var d = JSON.parse(localStorage.getItem(_getKey(a, t))); return d && Date.now() - d.ts < TTL ? d.url : null; }
            catch(e) { return null; }
        },
        set: function(a, t, u) {
            if (!window.cover || !u) return;
            try { localStorage.setItem(_getKey(a, t), JSON.stringify({ url: u, ts: Date.now() })); }
            catch(e) { if(e.name==='QuotaExceededError') Object.keys(localStorage).filter(function(k){ return k.indexOf(PREFIX)===0; }).slice(0,50).forEach(function(k){ localStorage.removeItem(k); }); }
        }
    };
})();

var RequestQueue = (function() {
    var active = 0, max = COVER_CONFIG.MAX_CONCURRENT, queue = [], pending = {};
    function process() { while(active < max && queue.length) { active++; queue.shift()().finally(function(){ active--; process(); }); } }
    return {
        add: function(key, fn) {
            if(pending[key]) return pending[key];
            var p = new Promise(function(resolve, reject) {
                var exec = function() { return fn().then(function(r){ delete pending[key]; resolve(r); }).catch(function(e){ delete pending[key]; reject(e); }); };
                queue.push(exec); pending[key] = exec(); process();
            });
            return p;
        }
    };
})();

function parseLautArtist(data) {
    if (!data) return '';
    if (typeof data === 'string') return data.trim();
    if (typeof data === 'object') return (data.name || data.display_name || JSON.stringify(data)).trim();
    return String(data).trim();
}

function cleanStr(str) {
    if (!str) return '';
    return str.toLowerCase()
        .replace(/á/g, 'a').replace(/é/g, 'e').replace(/í/g, 'i').replace(/ó/g, 'o').replace(/ú/g, 'u')
        .replace(/ä/g, 'a').replace(/ë/g, 'e').replace(/ï/g, 'i').replace(/ö/g, 'o').replace(/ü/g, 'u')
        .replace(/[^a-z0-9\s]/g, '') 
        .replace(/\s+/g, ' ').trim(); 
}

function isTrashMetadata(artist, title) {
    var a = cleanStr(artist);
    var t = cleanStr(title);
    if (!a || !t || a === 'desconocido' || t === 'sin titulo') return true;
    if (t.indexOf('jingle') !== -1 || a.indexOf('jingle') !== -1) return true;
    if (t.indexOf('promo') !== -1 || a.indexOf('promo') !== -1) return true;
    if (t.match(/^[0-9_\-\[\]\s]+$/)) return true;
    return false;
}

// ==========================================
// MOTOR DE PORTADAS
// ==========================================
function fetchCoverArt(artist, title, callback) {
    if(isTrashMetadata(artist, title)) return callback(null);
    var cached = CoverCache.get(artist, title);
    if(cached) return callback(cached);
    var key = (artist + "||" + title).toLowerCase();
    RequestQueue.add(key, function() {
        return new Promise(function(resolve) { _trySources(artist, title, resolve); });
    }).then(callback);
}

function _trySources(artist, title, finalCallback) {
    var sources = [{ name: 'iTunes', fn: _fetchItunes }];
    var idx = 0;
    function tryNext() {
        if(idx >= sources.length) return finalCallback(null);
        var src = sources[idx++]; if(!src || !src.fn) return tryNext();
        src.fn(artist, title, function(url) { if(url) { CoverCache.set(artist, title, url); return finalCallback(url); } tryNext(); });
    }
    tryNext();
}

function _fetchItunes(artist, title, callback) {
    var cleanArtist = (artist||'').replace(/\s*(feat|ft|featuring)\..*/i, '').trim();
    var cleanTitle = (title||'').replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
    var q = encodeURIComponent(cleanArtist + ' ' + cleanTitle);
    var ctrl = new AbortController(); var timeout = setTimeout(function(){ ctrl.abort(); }, COVER_CONFIG.TIMEOUT_MS);
    
    fetch('https://itunes.apple.com/search?term=' + q + '&entity=song&limit=15&media=music', { signal: ctrl.signal })
        .then(function(r){ return r.json(); })
        .then(function(data) {
            clearTimeout(timeout); if(!data.results || !data.results.length) return callback(null);
            var sA = cleanStr(cleanArtist); var sT = cleanStr(cleanTitle);
            var bestMatch = null; var compilationMatch = null; var artistOnlyMatch = null;
            for(var i=0; i<data.results.length; i++) {
                var tr = data.results[i]; if (!tr.artworkUrl100) continue; 
                var isCompilation = /greatest hits|best of|lo mejor|éxitos|recopilatorio|collection|essential|platinum|gold|singles|tribute|covers/i.test((tr.collectionName||''));
                var itA = cleanStr(tr.artistName); var itT = cleanStr(tr.trackName);
                var artistMatch = itA.indexOf(sA) !== -1 || sA.indexOf(itA) !== -1;
                var titleMatch = itT.indexOf(sT) !== -1 || sT.indexOf(itT) !== -1;
                if (artistMatch && titleMatch) { if (!isCompilation) { bestMatch = tr; break; } else { compilationMatch = tr; } }
                else if (artistMatch && !titleMatch && !isCompilation && !artistOnlyMatch) { artistOnlyMatch = tr; }
            }
            var finalTrack = bestMatch || artistOnlyMatch || compilationMatch || data.results[0];
            if(finalTrack && finalTrack.artworkUrl100) {
                var finalUrl = finalTrack.artworkUrl100.replace('100x100', '600x600');
                if (finalUrl.indexOf('http://') === 0) finalUrl = finalUrl.replace('http://', 'https://');
                return callback(finalUrl);
            }
            return callback(null);
        })
        .catch(function() { clearTimeout(timeout); callback(null); });
}

function updateCoverImages(img_url, title, artist) {
    if(!img_url) return;
    if (img_url.indexOf('http://') === 0) img_url = img_url.replace('http://', 'https://');
    var $targets = $("#cover, #cover-background, .cover, .cover-background");
    if ($targets.length > 0) { $targets.attr('src', img_url).attr('alt', (title||'') + ' - ' + (artist||'')); }
}

// ==========================================
// SESECCIÓN DE DATOS DE ESTACIÓN
// ==========================================
function getLiveStatus(j) { 
    if(j && j.live!==undefined) { 
        var s=j.live.toString(); 
        if(window.live!==s) { 
            if(j.live) { $('#live p i').removeClass('notLive').addClass('blink-2'); $('#live p span').html('On Live'); } 
            else { $('#live p i').removeClass('blink-2').addClass('notLive'); $('#live p span').html('Off Live'); } 
            window.live=s; 
        } 
    } 
}
function setDisplayName(d) { if(d && d.display_name) $("#api_lfm_display_name").html(d.display_name); }

// 🌐 EXTRACCIÓN REAL DE LAUT.FM + INTERCEPCIÓN DE REDES
function setStationInformation(d) { 
    if(!d) return; 

    // Renderizar logo oficial de la API de Laut.fm
    if(d.images) {
        var logo = d.images.station_640x640 || d.images.station_120x120;
        if (logo.indexOf('http://') === 0) logo = logo.replace('http://', 'https://');
        $("#station_logo, .station_logo").attr('src', logo); 
    }
    $("#station_displayname").html(d.display_name || ''); 

    // Ocultamos todos los elementos por defecto para evitar fugas de enlaces alemanes
    $("#fb-link, #tw-link, #ig-link, #yt-link, #web-link").hide();

    // Variable limpia sin guiones únicamente para el condicional de tus marcas
    var cleanName = (window.station || '').toLowerCase().replace(/-/g, '').trim();
    var manualFB = "";

    if (cleanName.indexOf('megadisco') !== -1 || cleanName.indexOf('megaradio') !== -1) {
        manualFB = "https://www.facebook.com/megadiscoradio";
    } 
    else if (cleanName.indexOf('onlyhits') !== -1) {
        manualFB = "https://www.facebook.com/onlyhitsradio";
    } 
    else if (cleanName.indexOf('romantic') !== -1) {
        manualFB = "https://www.facebook.com/onlyromanticradio";
    }

    // Si coincide con alguna de tus tres marcas, forzamos tu Facebook. Si no, usa el de Laut.fm
    if (manualFB !== "") {
        $("#fb-link").attr('href', manualFB).css('display', 'inline-block').show();
        $("a[id*='fb'], a[class*='facebook'], a[class*='fa-facebook']").attr('href', manualFB);
    } else {
        if (d.third_parties && d.third_parties.facebook) {
            var fbUrl = d.third_parties.facebook.url || d.third_parties.facebook;
            if (typeof fbUrl === 'string') $("#fb-link").attr('href', fbUrl).css('display', 'inline-block').show();
        }
    }

    var webUrl = d.website || (d.third_parties && d.third_parties.website);
    if (webUrl && typeof webUrl === 'string' && webUrl.indexOf('laut.fm/') === -1) {
        $("#web-link").attr('href', webUrl).css('display', 'inline-block').show();
    }
}

function changeFavicon(d) { 
    if(!d||!d.images||!d.images.station) return; 
    var h=document.head||document.getElementsByTagName('head')[0]; var l=document.createElement('link'); var o=document.getElementById('dynamic-favicon'); 
    var fav = d.images.station; if (fav.indexOf('http://') === 0) fav = fav.replace('http://', 'https://');
    l.id='dynamic-favicon'; l.rel='shortcut icon'; l.href=fav; if(o) h.removeChild(o); h.appendChild(l); 
}
function createWebApp(d) { 
    if(!d||!d.images) return; 
    var s=function(id,tag,att){ var e=document.getElementById(id); if(!e){e=document.createElement(tag);e.id=id;document.head.appendChild(e);} for(var k in att){if(k==='content'||k==='href')e[k]=att[k];else e.setAttribute(k,att[k]);}}; 
    s('dynamic-webapp-1','link',{rel:'icon',type:'image/png',sizes:'96x96',href:d.images.station_120x120}); s('dynamic-webapp-2','link',{rel:'icon',type:'image/png',sizes:'32x32',href:d.images.station_80x80}); s('dynamic-webapp-3','meta',{name:'theme-color',content:'#'+window.color}); s('dynamic-webapp-4','link',{rel:'apple-touch-icon',sizes:'180x180',href:d.images.station}); s('dynamic-webapp-5','meta',{name:'msapplication-TileColor',content:'#'+window.color}); s('dynamic-webapp-6','meta',{name:'msapplication-TileImage',content:d.images.station}); s('dynamic-webapp-7','link',{rel:'shortcut icon',sizes:'1024x1024',href:d.images.station_640x640}); 
}

// 🎯 AQUÍ ESTABA EL FALLO: Ahora usa "window.station" manteniendo los guiones intactos para consultar a la API externa
function crawleLautApi(sn) { 
    if(!sn) return; 
    var apiTarget = sn.toLowerCase().trim(); // Mantiene los guiones tipo 'only-romantic-radio'
    
    $.getJSON("https://api.laut.fm/station/" + apiTarget, function(d){ 
        setDisplayName(d); 
        changeFavicon(d); 
        createWebApp(d); 
        document.title=(d.display_name||'Radio').toUpperCase()+" - PLAYER"; 
        setStationInformation(d); 
    }).fail(function(err){ 
        console.warn('⚠️ Fallo crítico al conectar con la API de Laut.fm para la estación: ' + apiTarget); 
    }); 
}

function audiobtn(ap, st) { 
    if(!st) return; var a=$('audio')[0]; if(!a) return; 
    // Para el stream de audio, quitamos los guiones por si acaso la plataforma lo requiere sin ellos
    var streamTarget = st.replace(/-/g, '');
    a.src='https://stream.laut.fm/' + streamTarget; 
    a.title=window.sender+' - LIVE'; 
    
    if(ap){ a.play().catch(function(){}); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); } 
    $('.playbtn').off('click').on('click',function(){ if(a.paused){ a.play().catch(function(){}); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); } else { a.pause(); $('.play-pause').removeClass('fa-stop').addClass('fa-play'); $('.icon.audio').addClass('hidden'); } }); 
    $('.mutebtn').off('click').on('click',function(){ if(!a.muted){ a.muted=true; $('.mute-unmute').removeClass('fa-volume-up').addClass('fa-volume-mute').addClass('muted'); } else { a.muted=false; $('.mute-unmute').removeClass('fa-volume-mute').removeClass('muted').addClass('fa-volume-up'); } }); 
}
function getWidth() { var w=$("#nowplaying").width(), p=$("#api_lfm_display_name").width()+$("#nowplaying span").width(); $("#api_lfm_current_song1").width(w-p); }

// ==========================================
// SINCRONIZACIÓN DE CANCIONES (API COMPATIBLE)
// ==========================================
function syncPlayerData() {
    if (window.syncInProgress) return;
    if (!window.station) return;
    window.syncInProgress = true;

    var apiTarget = window.station.toLowerCase().trim();

    fetch('https://api.laut.fm/station/' + apiTarget + '/current_song', { cache: 'no-cache' })
        .then(function(r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function(cur) {
            var artistName = parseLautArtist(cur.artist);
            var titleName = cur.title || '';
            var newStr = titleName + ' - ' + artistName;

            getLiveStatus(cur);
            if (window.currentTrackStr === newStr && !window._isFirstLoad) { window.syncInProgress = false; return; }

            window.currentTrackStr = newStr; window.song_str = newStr;
            var safeArtist = artistName || 'Desconocido'; var safeTitle = titleName || 'Sin título';
            $("#api_lfm_current_song1").html("<strong>" + safeArtist + "</strong><br>" + safeTitle);

            var logo = $("#station_logo").attr('src') || "";
            var cached = CoverCache.get(safeArtist, safeTitle);

            if (cached) {
                updateCoverImages(cached, safeTitle, safeArtist);
                _updateMediaSession(safeTitle, safeArtist, cached);
                window._isFirstLoad = false;
            } else {
                if (window._isFirstLoad) { updateCoverImages(logo, safeTitle, safeArtist); window._isFirstLoad = false; }
                _updateMediaSession(safeTitle, safeArtist, logo);
            }

            if (!cached && !isTrashMetadata(safeArtist, safeTitle)) {
                fetchCoverArt(safeArtist, safeTitle, function(url) {
                    if (url) { updateCoverImages(url, safeTitle, safeArtist); _updateMediaSession(safeTitle, safeArtist, url); } 
                    else { updateCoverImages(logo, safeTitle, safeArtist); }
                });
            } else if (isTrashMetadata(safeArtist, safeTitle)) {
                updateCoverImages(logo, safeTitle, safeArtist);
            }
            if (typeof load_last_song === 'function') load_last_song(apiTarget);
        })
        .catch(function(e) { console.error("❌ Error sync:", e.message || e); })
        .finally(function() { window.syncInProgress = false; });
}

window.getSong = function(sn) { syncPlayerData(); };

function _updateMediaSession(t, a, u) { if('mediaSession' in navigator && t && a) { try { navigator.mediaSession.metadata=new MediaMetadata({title:t, artist:a, artwork:[{src:u, sizes:"600x600", type:"image/jpeg"}]}); } catch(e){} } }

function load_last_song(sn) {
    if(!sn) return;
    fetch('https://api.laut.fm/station/'+sn+'/last_songs', { cache: 'no-cache' })
        .then(function(r){ return r.json(); })
        .then(function(d){
            var h=JSON.stringify(d.slice(0,2)); if(h===window._lastHistoryHash) return;
            window._lastHistoryHash=h; d.shift(); if(!d[0]) return;
            $("#song_row div.col-md-4:last-child").remove();
            if(!window.cover) $("#song_row").children().each(function(){ $(".track_nr",this).text(parseInt($(".track_nr",this).text(),10)+1); });
            var s=d[0], logo=$("#station_logo").attr('src');
            var art = parseLautArtist(s.artist), tit = s.title || '';
            var c = window.cover ? CoverCache.get(art, tit) : null;
            var img = (window.cover && c) ? c : (window.cover ? logo : false);
            prependTemplate("#song_row", 1, art, tit, s.type==="jingle", img);
            var $new = $("#song_row > div:first-child");
            if(window.cover && !c && !isTrashMetadata(art, tit)) { fetchCoverArt(art, tit, function(url){ if(url && $new.length) $new.find('img').attr('src', url); }); }
        })
        .catch(function(e){ console.debug("History error:", e); });
}

function load_last_songs_fully(sn) {
    if(!sn) return;
    fetch('https://api.laut.fm/station/'+sn+'/last_songs', { cache: 'no-cache' })
        .then(function(r){ return r.json(); })
        .then(function(f){
            window._lastHistoryHash=JSON.stringify(f.slice(0,2)); f.shift();
            var logo=$("#station_logo").attr("src"); $("#song_row").empty();
            f.forEach(function(s, i) {
                var art = parseLautArtist(s.artist), tit = s.title || '';
                var c = window.cover ? CoverCache.get(art, tit) : null;
                var img = (window.cover && c) ? c : (window.cover ? logo : false);
                appendTemplate("#song_row", i+2, art, tit, s.type==="jingle", img);
                var $new = $("#song_row > div:last-child");
                if(window.cover && !c && !isTrashMetadata(art, tit)) {
                    (function(idx, a, t, $elem) {
                        setTimeout(function() { fetchCoverArt(a, t, function(url) { if(url && $elem && $elem.length) { $elem.find('img').css('opacity',0).attr('src',url).animate({opacity:1},400); } }); }, 200 * idx); 
                    })(i, art, tit, $new);
                }
            });
        })
        .catch(function(e){ console.debug("Full history error:", e); });
}

function appendTemplate(sel, nr, art, tit, jin, url) { if(!$(sel).length||!$(url?"#song_detailed_cover":"#song_detailed").length) return; var t=$(url?"#song_detailed_cover":"#song_detailed").html(); var el=$(sel).append(t.replace("{{track_nr}}",nr).replace("{{artist}}",art||'').replace("{{title}}",tit||'')); if(url) el.find('[src*="{{cover}}"]').attr("src",url); replaceInPopover(el,{artist:art,title:tit,jingle:jin}); }
function prependTemplate(sel, nr, art, tit, jin, url) { if(!$(sel).length||!$(url?"#song_detailed_cover":"#song_detailed").length) return; var t=$(url?"#song_detailed_cover":"#song_detailed").html(); var el=$(sel).prepend(t.replace("{{track_nr}}",nr).replace("{{artist}}",art||'').replace("{{title}}",tit||'')); if(url) el.find('[src*="{{cover}}"]').attr("src",url); replaceInPopover(el,{artist:art,title:tit,jingle:jin}); }
function replaceInPopover(DOM, data) { if(!DOM||!DOM.length) return; DOM.find('[title*="{{artist}}"]').attr("title",data.artist||''); DOM.find('[data-content*="{{title}}"]').each(function(){ var c=data.title||''; if(typeof window.badges!=='undefined'&&window.badges) c+='<br /><span class="badge badge-pill '+ (data.jingle?'badge-info">Jingle':'badge-danger">Musik') +'</span>'; $(this).attr("data-content",c); }); }

window.crawlePlaylist = function(sn) {};

// ==========================================
// INICIALIZACIÓN
// ==========================================
$(function() {
    if (!window.station) return;
    getWidth();
    
    // Lanzamos la consulta con el parámetro intacto tal cual viene de Cloudflare Pages
    crawleLautApi(window.station);
    syncPlayerData();
    load_last_songs_fully(window.station);
    
    // Capturador de seguridad en el clic
    $(document).on('click', "a[id*='fb'], a[id*='facebook'], a[class*='fb'], a[class*='facebook']", function(e) {
        var cleanName = (window.station || '').toLowerCase().replace(/-/g, '').trim();
        var destinoFB = "";
        if (cleanName.indexOf('megadisco') !== -1 || cleanName.indexOf('megaradio') !== -1) destinoFB = "https://www.facebook.com/megadiscoradio";
        else if (cleanName.indexOf('onlyhits') !== -1) destinoFB = "https://www.facebook.com/onlyhitsradio";
        else if (cleanName.indexOf('romantic') !== -1) destinoFB = "https://www.facebook.com/onlyromanticradio";
        
        if (destinoFB !== "") { $(this).attr('href', destinoFB); }
    });

    document.addEventListener('visibilitychange', function() {
        if (!document.hidden && window.station) {
            syncPlayerData();
            load_last_songs_fully(window.station);
        }
    });
    $(window).on('resize', function(){ if(typeof getWidth==='function') getWidth(); });
});
