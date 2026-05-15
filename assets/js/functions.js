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

// 🔑 CONFIGURACIÓN PRINCIPAL
var COVER_CONFIG = {
    DEBUG: true,              // ← false en producción, true para ver logs en consola
    MAX_CONCURRENT: 2,        // Peticiones simultáneas máximas
    TIMEOUT_MS: 4000,         // Timeout por API (aumentado un poco para Deezer)
    CACHE_TTL_HOURS: 24,      // Duración del caché
    LAST_FM_API_KEY: '',      // ← Recomendado: https://www.last.fm/api/account/create
    USE_DEEZER: true          // ← ACTIVADO: Respaldo fuerte para iTunes
};

// ==========================================
// CACHÉ & COLA DE PETICIONES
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
            var p = new Promise(function(res, rej) {
                var exec = function() { return fn().then(function(r){ delete pending[key]; res(r); }).catch(function(e){ delete pending[key]; rej(e); }); };
                queue.push(exec); pending[key] = exec(); process();
            });
            return p;
        }
    };
})();

// ==========================================
// PARSER UNIVERSAL LAUT.FM
// ==========================================
function parseLautArtist(data) {
    if (!data) return '';
    if (typeof data === 'string') return data.trim();
    if (typeof data === 'object') return (data.name || data.display_name || JSON.stringify(data)).trim();
    return String(data).trim();
}

// 🚀 NUEVO: NORMALIZADOR DE TEXTO INTELIGENTE
// Quita tildes, signos de puntuación y paso a minúsculas para comparar sin errores
function normalizeStr(str) {
    if (!str) return '';
    return str.toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Quita tildes
        .replace(/[^a-z0-9\s]/g, '')                     // Quita puntuación (¡!, ¿?, /, &, etc)
        .replace(/\s+/g, ' ').trim();                     // Espacios extras
}

// ==========================================
// MOTOR DE PORTADAS (MULTI-FUENTE)
// ==========================================
function fetchCoverArt(artist, title, callback) {
    if(!artist || !title) return callback(null);
    var cached = CoverCache.get(artist, title);
    if(cached) return callback(cached);

    var key = (artist + "||" + title).toLowerCase();
    RequestQueue.add(key, function() {
        return new Promise(function(resolve) {
            _trySources(artist, title, resolve);
        });
    }).then(callback);
}

function _trySources(artist, title, finalCallback) {
    var sources = [
        { name: 'iTunes', fn: _fetchItunes },
        { name: 'Deezer', fn: COVER_CONFIG.USE_DEEZER ? _fetchDeezer : null },
        { name: 'Last.fm', fn: COVER_CONFIG.LAST_FM_API_KEY ? _fetchLastfm : null }
    ];

    var idx = 0;
    function tryNext() {
        if(idx >= sources.length) {
            if(COVER_CONFIG.DEBUG) console.warn('📻 Portada no encontrada:', artist, title);
            return finalCallback(null);
        }
        var src = sources[idx++];
        if(!src || !src.fn) return tryNext();
        if(COVER_CONFIG.DEBUG) console.log('🔍 ' + src.name + ' →', artist, '-', title);
        src.fn(artist, title, function(url) {
            if(url) {
                CoverCache.set(artist, title, url);
                if(COVER_CONFIG.DEBUG) console.log('✅ ' + src.name + ':', url);
                return finalCallback(url);
            }
            tryNext();
        });
    }
    tryNext();
}

// ✅ VERSIÓN DEFINITIVA: Busca inteligentemente, perdona diferencias y evita recopilatorios
function _fetchItunes(artist, title, callback) {
    var q = encodeURIComponent(artist + ' ' + title);
    var ctrl = new AbortController();
    var timeout = setTimeout(function(){ ctrl.abort(); }, COVER_CONFIG.TIMEOUT_MS);
    
    fetch('https://itunes.apple.com/search?term=' + q + '&entity=song&limit=20&media=music', { signal: ctrl.signal })
        .then(function(r){ return r.json(); })
        .then(function(data) {
            clearTimeout(timeout);
            if(!data.results || !data.results.length) return callback(null);
            
            var nArtist = normalizeStr(artist.replace(/\s*(feat|ft|featuring)\..*/i, ''));
            var nTitle = normalizeStr(title.replace(/\s*[\(\[].*?[\)\]]\s*/g, ''));
            
            var bestMatch = null;
            var compilationMatch = null;
            var artistOnlyMatch = null;
            
            for(var i=0; i<data.results.length; i++) {
                var tr = data.results[i];
                var isCompilation = /greatest hits|best of|lo mejor|éxitos|recopilatorio|collection|essential|platinum|gold|singles|tribute|covers/i.test((tr.collectionName||'').toLowerCase());
                
                var nItunesArtist = normalizeStr(tr.artistName);
                var nItunesTitle = normalizeStr(tr.trackName);
                
                var artistMatch = nItunesArtist.indexOf(nArtist) !== -1 || nArtist.indexOf(nItunesArtist) !== -1;
                var titleMatch = nItunesTitle.indexOf(nTitle) !== -1 || nTitle.indexOf(nItunesTitle) !== -1;
                
                if (artistMatch && titleMatch) {
                    if (!isCompilation) {
                        bestMatch = tr; // Coincidencia perfecta
                        break;
                    } else {
                        if (!compilationMatch) compilationMatch = tr; // Plan B: Coincidencia en recopilatorio
                    }
                } else if (artistMatch && !titleMatch && !isCompilation && !artistOnlyMatch) {
                    artistOnlyMatch = tr; // Plan C: Mismo artista, distinta canción, álbum original
                }
            }
            
            // Prioridad: Perfecta > Mismo Artista > Recopilatorio > Primero que encuentre
            var finalTrack = bestMatch || artistOnlyMatch || compilationMatch || data.results[0];
            
            if(finalTrack && finalTrack.artworkUrl100) {
                return callback(finalTrack.artworkUrl100.replace('100x100', '600x600'));
            }
            return callback(null);
        })
        .catch(function(e) { 
            clearTimeout(timeout); 
            if(COVER_CONFIG.DEBUG) console.warn('⚠️ iTunes:', e.message); 
            callback(null); 
        });
}

function _fetchDeezer(artist, title, callback) {
    var url = 'https://api.deezer.com/search?q=' + encodeURIComponent('artist:"' + artist + '" track:"' + title + '"') + '&limit=5';
    var ctrl = new AbortController(); var timeout = setTimeout(function(){ ctrl.abort(); }, COVER_CONFIG.TIMEOUT_MS);
    fetch(url, { signal: ctrl.signal })
        .then(function(r){ return r.json(); })
        .then(function(data) {
            clearTimeout(timeout);
            if(!data.data || !data.data.length) return callback(null);
            
            var nArtist = normalizeStr(artist);
            var nTitle = normalizeStr(title);

            for(var i=0; i<data.data.length; i++) {
                var tr = data.data[i];
                var nDeezerArtist = normalizeStr(tr.artist ? tr.artist.name : '');
                var nDeezerTitle = normalizeStr(tr.title || '');
                
                var artistMatch = nDeezerArtist.indexOf(nArtist) !== -1 || nArtist.indexOf(nDeezerArtist) !== -1;
                var titleMatch = nDeezerTitle.indexOf(nTitle) !== -1 || nTitle.indexOf(nDeezerTitle) !== -1;

                if (artistMatch && titleMatch && tr.album && tr.album.cover_xl) {
                    return callback(tr.album.cover_xl);
                }
            }
            // Fallback en Deezer si la pista existe pero no coincide estrictamente
            if (data.data[0].album && data.data[0].album.cover_xl) return callback(data.data[0].album.cover_xl);
            callback(null);
        })
        .catch(function(e) { 
            clearTimeout(timeout); 
            if(COVER_CONFIG.DEBUG && e.name !== 'AbortError') console.warn('⚠️ Deezer CORS/Error:', e.message); 
            callback(null); 
        });
}

function _fetchLastfm(artist, title, callback) {
    var url = 'https://ws.audioscrobbler.com/2.0/?method=track.getInfo&api_key=' + COVER_CONFIG.LAST_FM_API_KEY + '&artist=' + encodeURIComponent(artist) + '&track=' + encodeURIComponent(title) + '&format=json';
    var ctrl = new AbortController(); var timeout = setTimeout(function(){ ctrl.abort(); }, COVER_CONFIG.TIMEOUT_MS);
    fetch(url, { signal: ctrl.signal })
        .then(function(r){ return r.json(); })
        .then(function(data) {
            clearTimeout(timeout);
            if(data.error || !data.track || !data.track.album) return callback(null);
            var imgs = data.track.album.image;
            if(imgs && imgs.length) return callback(imgs[imgs.length-1]['#text'] || imgs[0]['#text']);
            callback(null);
        }).catch(function(e) { clearTimeout(timeout); if(COVER_CONFIG.DEBUG) console.warn('⚠️ Last.fm:', e.message); callback(null); });
}

function updateCoverImages(img_url, title, artist) {
    if(!img_url) return;
    $("#cover-background, #cover").attr({ src: img_url, alt: (title||'')+', '+(artist||''), width: 320, height: 320 }).css('opacity', 1);
}

// ==========================================
// FUNCIONES LAUT.FM & PLAYER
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
function handleApiError(fn) { try { if(typeof fn==='function') fn(); } catch(e) {} }
function setStationInformation(d) { 
    if(!d||!d.images) return; 
    $("#station_logo").attr('src', d.images.station_640x640||d.images.station_120x120); 
    $("#station_displayname").html(d.display_name||''); 
    handleApiError(function(){ d.third_parties&&d.third_parties.facebook?$("#fb-link").attr('href',d.third_parties.facebook.page):$("#fb-link").hide(); }); 
    handleApiError(function(){ d.third_parties&&d.third_parties.twitter?$("#tw-link").attr('href',"https://twitter.com/"+d.third_parties.twitter.name):$("#tw-link").hide(); }); 
    handleApiError(function(){ d.third_parties&&d.third_parties.instagram?$("#ig-link").attr('href',"https://instagram.com/"+d.third_parties.instagram.name):$("#ig-link").hide(); }); 
}
function changeFavicon(d) { 
    if(!d||!d.images||!d.images.station) return; 
    var h=document.head||document.getElementsByTagName('head')[0]; var l=document.createElement('link'); var o=document.getElementById('dynamic-favicon'); 
    l.id='dynamic-favicon'; l.rel='shortcut icon'; l.href=d.images.station; if(o) h.removeChild(o); h.appendChild(l); 
}
function createWebApp(d) { 
    if(!d||!d.images) return; 
    var s=function(id,tag,att){ var e=document.getElementById(id); if(!e){e=document.createElement(tag);e.id=id;document.head.appendChild(e);} for(var k in att){if(k==='content'||k==='href')e[k]=att[k];else e.setAttribute(k,att[k]);}}; 
    s('dynamic-webapp-1','link',{rel:'icon',type:'image/png',sizes:'96x96',href:d.images.station_120x120}); s('dynamic-webapp-2','link',{rel:'icon',type:'image/png',sizes:'32x32',href:d.images.station_80x80}); s('dynamic-webapp-3','meta',{name:'theme-color',content:'#'+window.color}); s('dynamic-webapp-4','link',{rel:'apple-touch-icon',sizes:'180x180',href:d.images.station}); s('dynamic-webapp-5','meta',{name:'msapplication-TileColor',content:'#'+window.color}); s('dynamic-webapp-6','meta',{name:'msapplication-TileImage',content:d.images.station}); s('dynamic-webapp-7','link',{rel:'shortcut icon',sizes:'1024x1024',href:d.images.station_640x640}); 
}
function crawleLautApi(sn) { 
    if(!sn) return; 
    $.getJSON("https://api.laut.fm/station/"+sn, function(d){ 
        setDisplayName(d); changeFavicon(d); createWebApp(d); document.title=(d.display_name||'Radio').toUpperCase()+" - PLAYER"; 
        if(typeof window.station_info!=='undefined'&&window.station_info) setStationInformation(d); 
    }).fail(function(){ console.warn('⚠️ Laut.fm API no responde'); }); 
}
function audiobtn(ap, st) { 
    if(!st) return; var a=$('audio')[0]; if(!a) return; 
    a.src='https://stream.laut.fm/'+st; a.title=window.sender+' - LIVE'; 
    if(ap){ a.play().catch(function(){}); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); } 
    $('.playbtn').off('click').on('click',function(){ if(a.paused){ a.play().catch(function(){}); $('.play-pause').removeClass('fa-play').addClass('fa-stop'); $('.icon.audio').removeClass('hidden'); } else { a.pause(); $('.play-pause').removeClass('fa-stop').addClass('fa-play'); $('.icon.audio').addClass('hidden'); } }); 
    $('.mutebtn').off('click').on('click',function(){ if(!a.muted){ a.muted=true; $('.mute-unmute').removeClass('fa-volume-up').addClass('fa-volume-mute').addClass('muted'); } else { a.muted=false; $('.mute-unmute').removeClass('fa-volume-mute').removeClass('muted').addClass('fa-volume-up'); } }); 
}
function getWidth() { var w=$("#nowplaying").width(), p=$("#api_lfm_display_name").width()+$("#nowplaying span").width(); $("#api_lfm_current_song1").width(w-p); }

// ==========================================
// SINCRONIZACIÓN & HISTORIAL
// ==========================================
function syncPlayerData() {
    if (window.syncInProgress) return;
    if (!window.station) { console.warn("⚠️ window.station no definida"); return; }
    
    window.syncInProgress = true;
    if(COVER_CONFIG.DEBUG) console.log("🔄 Sincronizando...");

    fetch('https://api.laut.fm/station/' + window.station + '/current_song', { cache: 'no-store' })
        .then(function(r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function(cur) {
            var artistName = parseLautArtist(cur.artist);
            var titleName = cur.title || '';
            var newStr = titleName + ' - ' + artistName;

            getLiveStatus(cur);

            if (window.currentTrackStr === newStr) {
                if(COVER_CONFIG.DEBUG) console.log("📡 Sin cambios");
                window.syncInProgress = false; return;
            }

            if(COVER_CONFIG.DEBUG) console.log("🎵 Nuevo track:", newStr);
            window.currentTrackStr = newStr;
            window.song_str = newStr;

            var safeArtist = artistName || 'Desconocido';
            var safeTitle = titleName || 'Sin título';
            $("#api_lfm_current_song1").html("<strong>" + safeArtist + "</strong><br>" + safeTitle);

            var logo = $("#station_logo").attr('src') || "";
            var cached = CoverCache.get(safeArtist, safeTitle);

            if (cached) {
                updateCoverImages(cached, safeTitle, safeArtist);
                _updateMediaSession(safeTitle, safeArtist, cached);
            } else {
                updateCoverImages(logo, safeTitle, safeArtist);
                _updateMediaSession(safeTitle, safeArtist, logo);
            }

            var isUnknown = (safeArtist === 'Desconocido' || safeTitle === 'Sin título' || safeArtist === '' || safeTitle === '');
            
            if (!cached && !isUnknown) {
                setTimeout(function() {
                    fetchCoverArt(safeArtist, safeTitle, function(url) {
                        if (url && url !== logo) {
                            updateCoverImages(url, safeTitle, safeArtist);
                            _updateMediaSession(safeTitle, safeArtist, url);
                        }
                    });
                }, 150);
            }
            if (typeof load_last_song === 'function') load_last_song(window.station);
        })
        .catch(function(e) { console.error("❌ Error sync:", e.message || e); })
        .finally(function() { window.syncInProgress = false; });
}

function _updateMediaSession(t, a, u) { if('mediaSession' in navigator && t && a) { try { navigator.mediaSession.metadata=new MediaMetadata({title:t, artist:a, artwork:[{src:u, sizes:"600x600", type:"image/jpeg"}]}); } catch(e){} } }

function load_last_song(sn) {
    if(!sn) return;
    fetch('https://api.laut.fm/station/'+sn+'/last_songs')
        .then(function(r){ return r.json(); })
        .then(function(d){
            var h=JSON.stringify(d.slice(0,2));
            if(h===window._lastHistoryHash) return;
            window._lastHistoryHash=h;
            d.shift(); if(!d[0]) return;

            $("#song_row div.col-md-4:last-child").remove();
            if(!window.cover) $("#song_row").children().each(function(){ $(".track_nr",this).text(parseInt($(".track_nr",this).text(),10)+1); });

            var s=d[0], logo=$("#station_logo").attr('src');
            var art = parseLautArtist(s.artist), tit = s.title || '';
            var c = window.cover ? CoverCache.get(art, tit) : null;
            var img = (window.cover && c) ? c : (window.cover ? logo : false);

            prependTemplate("#song_row", 1, art, tit, s.type==="jingle", img);
            var $new = $("#song_row > div:first-child");

            var isUnknown = (!art || !tit || art === 'Desconocido' || tit === 'Sin título');

            if(window.cover && !c && !isUnknown && art && tit) {
                setTimeout(function(){
                    fetchCoverArt(art, tit, function(url){ if(url && $new.length) $new.find('img').attr('src', url); });
                }, 150);
            }
        })
        .catch(function(e){ console.debug("History error:", e); });
}

function load_last_songs_fully(sn) {
    if(!sn) return;
    fetch('https://api.laut.fm/station/'+sn+'/last_songs')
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

                var isUnknown = (!art || !tit || art === 'Desconocido' || tit === 'Sin título');

                if(window.cover && !c && !isUnknown && art && tit) {
                    (function(idx, a, t, $elem) {
                        setTimeout(function() {
                            fetchCoverArt(a, t, function(url) {
                                if(url && $elem && $elem.length) $elem.find('img').css('opacity',0).attr('src',url).animate({opacity:1},400);
                            });
                        }, 300 * idx); 
                    })(i, art, tit, $new);
                }
            });
        })
        .catch(function(e){ console.debug("Full history error:", e); });
}

// ==========================================
// TEMPLATES
// ==========================================
function appendTemplate(sel, nr, art, tit, jin, url) { if(!$(sel).length||!$(url?"#song_detailed_cover":"#song_detailed").length) return; var t=$(url?"#song_detailed_cover":"#song_detailed").html(); var el=$(sel).append(t.replace("{{track_nr}}",nr).replace("{{artist}}",art||'').replace("{{title}}",tit||'')); if(url) el.find('[src*="{{cover}}"]').attr("src",url); replaceInPopover(el,{artist:art,title:tit,jingle:jin}); }
function prependTemplate(sel, nr, art, tit, jin, url) { if(!$(sel).length||!$(url?"#song_detailed_cover":"#song_detailed").length) return; var t=$(url?"#song_detailed_cover":"#song_detailed").html(); var el=$(sel).prepend(t.replace("{{track_nr}}",nr).replace("{{artist}}",art||'').replace("{{title}}",tit||'')); if(url) el.find('[src*="{{cover}}"]').attr("src",url); replaceInPopover(el,{artist:art,title:tit,jingle:jin}); }
function replaceInPopover(DOM, data) { if(!DOM||!DOM.length) return; DOM.find('[title*="{{artist}}"]').attr("title",data.artist||''); DOM.find('[data-content*="{{title}}"]').each(function(){ var c=data.title||''; if(typeof window.badges!=='undefined'&&window.badges) c+='<br /><span class="badge badge-pill '+ (data.jingle?'badge-info">Jingle':'badge-danger">Musik') +'</span>'; $(this).attr("data-content",c); }); }

// ==========================================
// INICIALIZACIÓN & POLLING INTELIGENTE
// ==========================================
 $(function() {
    console.log("🚀 Player inicializado. Station:", window.station);
    if (!window.station) { console.warn("⚠️ Define window.station o usa ?station=tu_radio"); return; }
    
    if (typeof audiobtn === 'function') audiobtn(false, window.station);
    crawleLautApi(window.station);
    syncPlayerData(); // Carga inicial

    window._pollId = setInterval(syncPlayerData, 8000);

    document.addEventListener('visibilitychange', function() {
        if (!document.hidden && window.station) {
            console.log("👁️ Pestaña activa → sincronización inmediata");
            syncPlayerData();
            load_last_songs_fully(window.station);
        }
    });

    $(window).on('resize', function(){ if(typeof getWidth==='function') getWidth(); });
});

 $(window).on('beforeunload', function() {
    if (window._pollId) clearInterval(window._pollId);
});
