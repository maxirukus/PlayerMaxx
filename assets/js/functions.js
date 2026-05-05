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

// 🔑 CONFIGURACIÓN PRINCIPAL
var COVER_CONFIG = {
    DEBUG: false,             // ← true para ver logs en consola, false para producción
    MAX_CONCURRENT: 2,        // Peticiones simultáneas máximas
    TIMEOUT_MS: 3000,         // Timeout por API
    CACHE_TTL_HOURS: 24,      // Duración del caché
    LAST_FM_API_KEY: '3d38e0d02a5a76c1d4465dbc78757ffa',      // ← Opcional pero recomendado: https://www.last.fm/api/account/create
    USE_DEEZER: false         // ← true si Deezer reactiva su API pública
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
        { name: 'Last.fm', fn: COVER_CONFIG.LAST_FM_API_KEY ? _fetchLastfm : null },
        { name: 'Deezer', fn: COVER_CONFIG.USE_DEEZER ? _fetchDeezer : null }
    ];

    var idx = 0;
    function tryNext() {
        if(idx >= sources.length) {
            if(COVER_CONFIG.DEBUG) console.warn('📻 Portada no encontrada en ninguna API:', artist, title);
            return finalCallback(null);
        }
        var src = sources[idx++];
        if(!src || !src.fn) return tryNext();
        
        if(COVER_CONFIG.DEBUG) console.log('🔍 Intentando', src.name, '...', artist, title);
        
        src.fn(artist, title, function(url) {
            if(url) {
                CoverCache.set(artist, title, url);
                if(COVER_CONFIG.DEBUG) console.log('✅ Portada obtenida de', src.name, ':', url);
                return finalCallback(url);
            }
            tryNext();
        });
    }
    tryNext();
}

function _fetchItunes(artist, title, callback) {
    var q = encodeURIComponent(artist + ' ' + title);
    var ctrl = new AbortController();
    var timeout = setTimeout(function(){ ctrl.abort(); }, COVER_CONFIG.TIMEOUT_MS);
    
    fetch('https://itunes.apple.com/search?term=' + q + '&entity=song&limit=10&media=music', { signal: ctrl.signal })
        .then(function(r){ return r.json(); })
        .then(function(data) {
            clearTimeout(timeout);
            if(!data.results || !data.results.length) { if(COVER_CONFIG.DEBUG) console.log('📉 iTunes: 0 resultados'); return callback(null); }
            
            var sA = artist.toLowerCase().trim();
            var sT = title.toLowerCase().replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
            
            for(var i=0; i<data.results.length; i++) {
                var tr = data.results[i];
                var aName = (tr.artistName||'').toLowerCase();
                var tName = (tr.trackName||'').toLowerCase().replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
                var alb = (tr.collectionName||'').toLowerCase();
                
                if(/greatest hits|best of|lo mejor|éxitos|recopilatorio|collection|essential|platinum|gold/i.test(alb)) continue;
                if(aName.indexOf(sA) === -1 && sA.indexOf(aName) === -1) continue;
                if(tName.indexOf(sT) === -1 && sT.indexOf(tName) === -1) continue;
                if(tr.artworkUrl100) return callback(tr.artworkUrl100.replace('100x100', '600x600'));
            }
            var first = data.results[0];
            callback(first.artworkUrl100 ? first.artworkUrl100.replace('100x100', '600x600') : null);
        })
        .catch(function(e) { 
            clearTimeout(timeout); 
            if(COVER_CONFIG.DEBUG) console.warn('⚠️ iTunes error:', e.name === 'AbortError' ? 'Timeout' : 'CORS/Network'); 
            callback(null); 
        });
}

function _fetchLastfm(artist, title, callback) {
    var url = 'https://ws.audioscrobbler.com/2.0/?method=track.getInfo&api_key=' + COVER_CONFIG.LAST_FM_API_KEY + 
              '&artist=' + encodeURIComponent(artist) + '&track=' + encodeURIComponent(title) + '&format=json';
    var ctrl = new AbortController();
    var timeout = setTimeout(function(){ ctrl.abort(); }, COVER_CONFIG.TIMEOUT_MS);
    
    fetch(url, { signal: ctrl.signal })
        .then(function(r){ return r.json(); })
        .then(function(data) {
            clearTimeout(timeout);
            if(data.error || !data.track || !data.track.album) return callback(null);
            var imgs = data.track.album.image;
            if(imgs && imgs.length > 1) return callback(imgs[imgs.length-1]['#text'] || imgs[1]['#text']);
            callback(null);
        })
        .catch(function(e) { 
            clearTimeout(timeout); 
            if(COVER_CONFIG.DEBUG) console.warn('⚠️ Last.fm error:', e.message); 
            callback(null); 
        });
}

function _fetchDeezer(artist, title, callback) {
    var q = encodeURIComponent('artist:"' + artist + '" track:"' + title + '"');
    var url = 'https://api.deezer.com/search?q=' + q + '&limit=5&appid=518642';
    var ctrl = new AbortController();
    var timeout = setTimeout(function(){ ctrl.abort(); }, COVER_CONFIG.TIMEOUT_MS);
    
    fetch(url, { signal: ctrl.signal })
        .then(function(r){ return r.json(); })
        .then(function(data) {
            clearTimeout(timeout);
            if(!data.data || !data.data.length) return callback(null);
            for(var i=0; i<data.data.length; i++) {
                var t = data.data[i];
                if(t.album && t.album.cover_xl) return callback(t.album.cover_xl);
            }
            callback(null);
        })
        .catch(function() { clearTimeout(timeout); callback(null); });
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
    var h=document.head||document.getElementsByTagName('head')[0]; 
    var l=document.createElement('link'); 
    var o=document.getElementById('dynamic-favicon'); 
    l.id='dynamic-favicon'; l.rel='shortcut icon'; l.href=d.images.station; 
    if(o) h.removeChild(o); h.appendChild(l); 
}

function createWebApp(d) { 
    if(!d||!d.images) return; 
    var s=function(id,tag,att){ var e=document.getElementById(id); if(!e){e=document.createElement(tag);e.id=id;document.head.appendChild(e);} for(var k in att){if(k==='content'||k==='href')e[k]=att[k];else e.setAttribute(k,att[k]);}}; 
    s('dynamic-webapp-1','link',{rel:'icon',type:'image/png',sizes:'96x96',href:d.images.station_120x120}); 
    s('dynamic-webapp-2','link',{rel:'icon',type:'image/png',sizes:'32x32',href:d.images.station_80x80}); 
    s('dynamic-webapp-3','meta',{name:'theme-color',content:'#'+window.color}); 
    s('dynamic-webapp-4','link',{rel:'apple-touch-icon',sizes:'180x180',href:d.images.station}); 
    s('dynamic-webapp-5','meta',{name:'msapplication-TileColor',content:'#'+window.color}); 
    s('dynamic-webapp-6','meta',{name:'msapplication-TileImage',content:d.images.station}); 
    s('dynamic-webapp-7','link',{rel:'shortcut icon',sizes:'1024x1024',href:d.images.station_640x640}); 
}

function crawleLautApi(sn) { 
    if(!sn) return; 
    $.getJSON("https://api.laut.fm/station/"+sn, function(d){ 
        setDisplayName(d); changeFavicon(d); createWebApp(d); 
        document.title=(d.display_name||'Radio').toUpperCase()+" - PLAYER"; 
        if(typeof window.station_info!=='undefined'&&window.station_info) setStationInformation(d); 
    }).fail(function(){ console.warn('⚠️ Laut.fm API no responde'); }); 
}

function audiobtn(ap, st) { 
    if(!st) return; 
    var a=$('audio')[0]; if(!a) return; 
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
    if(window.syncInProgress || !window.station) return;
    window.syncInProgress = true;
    
    fetch('https://api.laut.fm/station/'+window.station+'/current_song', {cache:'no-store'})
        .then(function(r){ return r.json(); })
        .then(function(cur){
            getLiveStatus(cur);
            var ns=(cur.title||'')+' - '+(cur.artist&&cur.artist.name?cur.artist.name:'');
            if(window.currentTrackStr===ns) { window.syncInProgress=false; return; }
            var first=(window.currentTrackStr==="");
            window.currentTrackStr=ns;
            window.song_str=(cur.title||'')+' '+(cur.artist&&cur.artist.name?cur.artist.name:'');
            var logo=$("#station_logo").attr('src')||"";
            
            $("#api_lfm_current_song1").html("<strong>"+(cur.artist&&cur.artist.name?cur.artist.name:'Desconocido')+"</strong><br>"+(cur.title||'Sin título'));
            
            var art=cur.artist&&cur.artist.name, tit=cur.title;
            var cached=CoverCache.get(art, tit);
            if(cached) { updateCoverImages(cached, tit, art); _updateMediaSession(tit, art, cached); }
            else if(first) { updateCoverImages(logo, tit, art); _updateMediaSession(tit, art, logo); }
            
            if(!cached) {
                setTimeout(function(){
                    fetchCoverArt(art, tit, function(url){
                        if(url && url!==logo) { updateCoverImages(url, tit, art); _updateMediaSession(tit, art, url); }
                    });
                }, 100);
            }
            if(!first && typeof load_last_song==='function') load_last_song(window.station);
        })
        .catch(function(e){ console.debug("Sync error:", e); })
        .finally(function(){ window.syncInProgress=false; });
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
            d.shift();
            if(!d[0]) return;

            $("#song_row div.col-md-4:last-child").remove();
            if(!window.cover) {
                $("#song_row").children().each(function(){ $(".track_nr",this).text(parseInt($(".track_nr",this).text(),10)+1); });
            }

            var s=d[0], logo=$("#station_logo").attr('src');
            var art = s.artist && s.artist.name ? s.artist.name : '';
            var tit = s.title || '';
            var c = window.cover ? CoverCache.get(art, tit) : null;
            var img = (window.cover && c) ? c : (window.cover ? logo : false);

            prependTemplate("#song_row", 1, art, tit, s.type==="jingle", img);
            var $new = $("#song_row > div:first-child");

            if(window.cover && !c && art && tit) {
                setTimeout(function(){
                    fetchCoverArt(art, tit, function(url){
                        if(url && $new.length) $new.find('img').attr('src', url);
                    });
                }, 100);
            }
        }).catch(function(e){ console.debug("History error:", e); });
}

function load_last_songs_fully(sn) {
    if(!sn) return;
    fetch('https://api.laut.fm/station/'+sn+'/last_songs')
        .then(function(r){ return r.json(); })
        .then(function(f){
            window._lastHistoryHash=JSON.stringify(f.slice(0,2));
            f.shift();
            var logo=$("#station_logo").attr("src");
            $("#song_row").empty();

            f.forEach(function(s, i) {
                var art = s.artist && s.artist.name ? s.artist.name : '';
                var tit = s.title || '';
                var c = window.cover ? CoverCache.get(art, tit) : null;
                var img = (window.cover && c) ? c : (window.cover ? logo : false);

                appendTemplate("#song_row", i+2, art, tit, s.type==="jingle", img);
                var $new = $("#song_row > div:last-child");

                if(window.cover && !c && art && tit) {
                    (function(idx, a, t, $elem) {
                        setTimeout(function() {
                            fetchCoverArt(a, t, function(url) {
                                if(url && $elem && $elem.length) {
                                    $elem.find('img').css('opacity', 0).attr('src', url).animate({opacity: 1}, 400);
                                }
                            });
                        }, 250 * idx); 
                    })(i, art, tit, $new);
                }
            });
        }).catch(function(e){ console.debug("Full history error:", e); });
}

// ==========================================
// TEMPLATES
// ==========================================
function appendTemplate(sel, nr, art, tit, jin, url) { 
    if(!$(sel).length||!$(url?"#song_detailed_cover":"#song_detailed").length) return; 
    var t=$(url?"#song_detailed_cover":"#song_detailed").html(); 
    var el=$(sel).append(t.replace("{{track_nr}}",nr).replace("{{artist}}",art||'').replace("{{title}}",tit||'')); 
    if(url) el.find('[src*="{{cover}}"]').attr("src",url); 
    replaceInPopover(el,{artist:art,title:tit,jingle:jin}); 
}

function prependTemplate(sel, nr, art, tit, jin, url) { 
    if(!$(sel).length||!$(url?"#song_detailed_cover":"#song_detailed").length) return; 
    var t=$(url?"#song_detailed_cover":"#song_detailed").html(); 
    var el=$(sel).prepend(t.replace("{{track_nr}}",nr).replace("{{artist}}",art||'').replace("{{title}}",tit||'')); 
    if(url) el.find('[src*="{{cover}}"]').attr("src",url); 
    replaceInPopover(el,{artist:art,title:tit,jingle:jin}); 
}

function replaceInPopover(DOM, data) { 
    if(!DOM||!DOM.length) return; 
    DOM.find('[title*="{{artist}}"]').attr("title",data.artist||''); 
    DOM.find('[data-content*="{{title}}"]').each(function(){ 
        var c=data.title||''; 
        if(typeof window.badges!=='undefined'&&window.badges) c+='<br /><span class="badge badge-pill '+ (data.jingle?'badge-info">Jingle':'badge-danger">Musik') +'</span>'; 
        $(this).attr("data-content",c); 
    }); 
}

// ==========================================
// INICIALIZACIÓN
// ==========================================
$(function() {
    window.onerror = function(m,u,l,c,e){ console.warn('[Player]', m, 'Línea:', l); return true; };
    try {
        if(window.station) {
            if(typeof audiobtn==='function') audiobtn(false, window.station);
            crawleLautApi(window.station);
            syncPlayerData();
            setInterval(function(){ if(!document.hidden) syncPlayerData(); }, 8000);
        }
        $(window).on('resize', function(){ if(typeof getWidth==='function') getWidth(); });
    } catch(e) { console.warn('Init error:', e); }
});
