// ==========================================
// 1. VARIABLES GLOBALES (Compatibilidad hacia atrás)
// ==========================================
var $_GET = function(param) {
    var vars = {};
    window.location.href.replace(location.hash, '').replace(
        /[?&]+([^=&]+)=?([^&]*)?/gi,
        function (m, key, value) { vars[key] = value !== undefined ? value : ''; }
    );
    return param ? (vars[param] || null) : vars;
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
window._isFirstLoad = true;

// ==========================================
// 2. MOTOR PRINCIPAL (Encapsulado y Modernizado)
// ==========================================
const RadioPlayer = {
    config: {
        DEBUG: true,
        MAX_CONCURRENT: 2,
        TIMEOUT_MS: 5000,
        CACHE_TTL_HOURS: 24,
        LAST_FM_API_KEY: '3d38e0d02a5a76c1d4465dbc78757ffa', // ⚠️ Recuerda añadir tu clave aquí
        USE_DEEZER: false
    },
    cachePrefix: 'lfm_cover_',
    
    // --- UTILIDADES ---
    cleanStr(str) {
        if (!str) return '';
        // Normalización moderna nativa para eliminar acentos y diéresis
        return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, '')
            .replace(/\s+/g, ' ').trim();
    },

    parseLautArtist(data) {
        if (!data) return '';
        if (typeof data === 'string') return data.trim();
        if (typeof data === 'object') return (data.name || data.display_name || JSON.stringify(data)).trim();
        return String(data).trim();
    },

    // --- CACHÉ & COLA ---
    CoverCache: {
        get(a, t) {
            if (!window.cover) return null;
            const key = `${RadioPlayer.cachePrefix}${(a + '||' + t).toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
            try {
                const d = JSON.parse(localStorage.getItem(key));
                const ttl = RadioPlayer.config.CACHE_TTL_HOURS * 60 * 60 * 1000;
                return (d && (Date.now() - d.ts < ttl)) ? d.url : null;
            } catch (e) { return null; }
        },
        set(a, t, u) {
            if (!window.cover || !u) return;
            const key = `${RadioPlayer.cachePrefix}${(a + '||' + t).toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
            try {
                localStorage.setItem(key, JSON.stringify({ url: u, ts: Date.now() }));
            } catch (e) {
                if (e.name === 'QuotaExceededError') {
                    Object.keys(localStorage).forEach(k => {
                        if (k.startsWith(RadioPlayer.cachePrefix)) localStorage.removeItem(k);
                    });
                    try { localStorage.setItem(key, JSON.stringify({ url: u, ts: Date.now() })); } catch (e2) { /* Ignorar */ }
                }
            }
        }
    },

    RequestQueue: (function() {
        let active = 0;
        const queue = [];
        const pending = {};
        const max = RadioPlayer.config.MAX_CONCURRENT;

        function process() {
            while (active < max && queue.length) {
                active++;
                const exec = queue.shift();
                exec().finally(() => { active--; process(); });
            }
        }

        return {
            add: function(key, fn) {
                if (pending[key]) return pending[key];
                const p = new Promise((res, rej) => {
                    const exec = async () => {
                        try {
                            const r = await fn();
                            delete pending[key];
                            res(r);
                        } catch (e) {
                            delete pending[key];
                            rej(e);
                        }
                    };
                    queue.push(exec);
                    pending[key] = exec();
                    process();
                });
                return p;
            }
        };
    })(),

    // --- MOTOR DE PORTADAS ---
    async fetchCoverArt(artist, title, callback) {
        if (!artist || !title) return callback(null);
        const cached = this.CoverCache.get(artist, title);
        if (cached) return callback(cached);

        const key = (artist + "||" + title).toLowerCase();
        this.RequestQueue.add(key, async () => {
            return await this._trySources(artist, title);
        }).then(callback).catch(() => callback(null));
    },

    async _trySources(artist, title) {
        const sources = [
            { name: 'iTunes', fn: this._fetchItunes.bind(this) },
            { name: 'Last.fm', fn: this.config.LAST_FM_API_KEY ? this._fetchLastfm.bind(this) : null }
        ];

        for (const src of sources) {
            if (!src || !src.fn) continue;
            if (this.config.DEBUG) console.log(`🔍 ${src.name} →`, artist, '-', title);
            
            try {
                const url = await src.fn(artist, title);
                if (url) {
                    this.CoverCache.set(artist, title, url);
                    if (this.config.DEBUG) console.log(`✅ ${src.name}:`, url);
                    return url;
                }
            } catch (e) {
                if (this.config.DEBUG) console.warn(`⚠️ ${src.name} error:`, e.message);
            }
        }
        
        if (this.config.DEBUG) console.warn('📻 Portada no encontrada:', artist, title);
        return null;
    },

    async _fetchItunes(artist, title) {
        const cleanArtist = (artist || '').replace(/\s*(feat|ft|featuring)\..*/i, '').trim();
        const cleanTitle = (title || '').replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
        const q = encodeURIComponent(cleanArtist + ' ' + cleanTitle);
        
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.config.TIMEOUT_MS);

        try {
            const response = await fetch(`https://itunes.apple.com/search?term=${q}&entity=song&limit=15&media=music`, { 
                signal: controller.signal 
            });
            clearTimeout(timeoutId);
            const data = await response.json();
            
            if (!data.results || !data.results.length) return null;

            const sA = this.cleanStr(cleanArtist);
            const sT = this.cleanStr(cleanTitle);
            let bestMatch = null, compilationMatch = null, artistOnlyMatch = null;

            for (const tr of data.results) {
                if (!tr.artworkUrl100) continue;
                
                const isCompilation = /greatest hits|best of|lo mejor|éxitos|recopilatorio|collection|essential|platinum|gold|singles|tribute|covers/i.test(tr.collectionName || '');
                const itA = this.cleanStr(tr.artistName);
                const itT = this.cleanStr(tr.trackName);
                
                const artistMatch = itA.includes(sA) || sA.includes(itA);
                const titleMatch = itT.includes(sT) || sT.includes(itT);
                
                if (artistMatch && titleMatch) {
                    if (!isCompilation) { bestMatch = tr; break; } 
                    else { compilationMatch = tr; }
                } else if (artistMatch && !titleMatch && !isCompilation && !artistOnlyMatch) {
                    artistOnlyMatch = tr;
                }
            }

            const finalTrack = bestMatch || artistOnlyMatch || compilationMatch || data.results[0];
            return finalTrack?.artworkUrl100 ? finalTrack.artworkUrl100.replace('100x100', '600x600') : null;
        } catch (e) {
            clearTimeout(timeoutId);
            throw e;
        }
    },

    async _fetchLastfm(artist, title) {
        const url = `https://ws.audioscrobbler.com/2.0/?method=track.getInfo&api_key=${this.config.LAST_FM_API_KEY}&artist=${encodeURIComponent(artist)}&track=${encodeURIComponent(title)}&format=json`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.config.TIMEOUT_MS);

        try {
            const response = await fetch(url, { signal: controller.signal });
            clearTimeout(timeoutId);
            const data = await response.json();
            
            if (data.error || !data.track?.album?.image) return null;
            const imgs = data.track.album.image;
            return imgs[imgs.length - 1]['#text'] || imgs[0]['#text'] || null;
        } catch (e) {
            clearTimeout(timeoutId);
            throw e;
        }
    },

    // --- ACTUALIZACIÓN DEL DOM ---
    updateCoverImages(img_url, title, artist) {
        if (!img_url) return;
        const $covers = $("#cover-background, #cover");
        const img = new Image();
        
        img.onload = () => {
            $covers.attr({ 
                src: img_url, 
                alt: `${title || ''}, ${artist || ''}`, 
                width: 320, 
                height: 320 
            });
        };
        img.src = img_url;
    },

    updateMediaSession(t, a, u) {
        if ('mediaSession' in navigator && t && a) {
            try {
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: t,
                    artist: a,
                    artwork: [{ src: u || '', sizes: "600x600", type: "image/jpeg" }]
                });
            } catch (e) { /* Ignorar */ }
        }
    },

    // --- LÓGICA LAUT.FM ---
    syncPlayerData() {
        if (window.syncInProgress || !window.station) return;
        
        window.syncInProgress = true;
        if (this.config.DEBUG) console.log("🔄 Sincronizando...");

        fetch(`https://api.laut.fm/station/${window.station}/current_song`, { cache: 'no-store' })
            .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(cur => {
                const artistName = this.parseLautArtist(cur.artist);
                const titleName = cur.title || '';
                const newStr = `${titleName} - ${artistName}`;

                this.getLiveStatus(cur);

                if (window.currentTrackStr === newStr) {
                    if (this.config.DEBUG) console.log("📡 Sin cambios");
                    return;
                }

                if (this.config.DEBUG) console.log("🎵 Nuevo track:", newStr);
                window.currentTrackStr = newStr;
                window.song_str = newStr;

                const safeArtist = artistName || 'Desconocido';
                const safeTitle = titleName || 'Sin título';
                $("#api_lfm_current_song1").html(`<strong>${safeArtist}</strong><br>${safeTitle}`);

                const logo = $("#station_logo").attr('src') || "";
                const cached = this.CoverCache.get(safeArtist, safeTitle);

                if (cached) {
                    this.updateCoverImages(cached, safeTitle, safeArtist);
                    this.updateMediaSession(safeTitle, safeArtist, cached);
                } else {
                    if (window._isFirstLoad) {
                        this.updateCoverImages(logo, safeTitle, safeArtist);
                        window._isFirstLoad = false;
                    }
                    this.updateMediaSession(safeTitle, safeArtist, logo);
                }

                const isUnknown = (safeArtist === 'Desconocido' || safeTitle === 'Sin título' || !safeArtist || !safeTitle);
                
                if (!cached && !isUnknown) {
                    this.fetchCoverArt(safeArtist, safeTitle, (url) => {
                        if (url) {
                            this.updateCoverImages(url, safeTitle, safeArtist);
                            this.updateMediaSession(safeTitle, safeArtist, url);
                        }
                    });
                }
                
                if (typeof window.load_last_song === 'function') window.load_last_song(window.station);
            })
            .catch(e => console.error("❌ Error sync:", e.message))
            .finally(() => { window.syncInProgress = false; });
    },

    getLiveStatus(j) {
        if (j && j.live !== undefined) {
            const s = j.live.toString();
            if (window.live !== s) {
                const $icon = $('#live p i');
                const $text = $('#live p span');
                if (j.live) {
                    $icon.removeClass('notLive').addClass('blink-2');
                    $text.html('On Live');
                } else {
                    $icon.removeClass('blink-2').addClass('notLive');
                    $text.html('Off Live');
                }
                window.live = s;
            }
        }
    },

    fetchLautApi(sn) {
        if (!sn) return;
        $.getJSON(`https://api.laut.fm/station/${sn}`, (d) => {
            if (d?.display_name) $("#api_lfm_display_name").html(d.display_name);
            if (d?.images) {
                $("#station_logo").attr('src', d.images.station_640x640 || d.images.station_120x120);
                $("#station_displayname").html(d.display_name || '');
                
                const tp = d.third_parties || {};
                $("#fb-link").attr('href', tp.facebook?.page || '#').toggle(!!tp.facebook?.page);
                $("#tw-link").attr('href', tp.twitter?.name ? `https://twitter.com/${tp.twitter.name}` : '#').toggle(!!tp.twitter?.name);
                $("#ig-link").attr('href', tp.instagram?.name ? `https://instagram.com/${tp.instagram.name}` : '#').toggle(!!tp.instagram?.name);

                this.changeFavicon(d);
                this.createWebApp(d);
                document.title = (d.display_name || 'Radio').toUpperCase() + " - PLAYER";
                
                if (window.station_info) this.setStationInformation(d);
            }
        }).fail(() => console.warn('⚠️ Laut.fm API no responde'));
    },

    setStationInformation(d) {
        if (!d?.images) return;
        $("#station_logo").attr('src', d.images.station_640x640 || d.images.station_120x120);
    },

    changeFavicon(d) {
        if (!d || !d.images || !d.images.station) return;
        const head = document.head || document.getElementsByTagName('head')[0];
        let link = document.getElementById('dynamic-favicon');
        if (!link) {
            link = document.createElement('link');
            link.id = 'dynamic-favicon';
            link.rel = 'shortcut icon';
            head.appendChild(link);
        }
        link.href = d.images.station;
    },

    createWebApp(d) {
        if (!d || !d.images) return;
        const setMeta = (id, tag, att) => {
            let e = document.getElementById(id);
            if (!e) { e = document.createElement(tag); e.id = id; document.head.appendChild(e); }
            Object.keys(att).forEach(k => {
                if (k === 'content' || k === 'href') e[k] = att[k];
                else e.setAttribute(k, att[k]);
            });
        };

        setMeta('dynamic-webapp-1', 'link', { rel: 'icon', type: 'image/png', sizes: '96x96', href: d.images.station_120x120 });
        setMeta('dynamic-webapp-2', 'link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: d.images.station_80x80 });
        setMeta('dynamic-webapp-3', 'meta', { name: 'theme-color', content: '#' + (window.color || '333') });
        setMeta('dynamic-webapp-4', 'link', { rel: 'apple-touch-icon', sizes: '180x180', href: d.images.station });
        setMeta('dynamic-webapp-5', 'meta', { name: 'msapplication-TileColor', content: '#' + (window.color || '333') });
        setMeta('dynamic-webapp-6', 'meta', { name: 'msapplication-TileImage', content: d.images.station });
        setMeta('dynamic-webapp-7', 'link', { rel: 'shortcut icon', sizes: '1024x1024', href: d.images.station_640x640 });
    },

    setupAudioControls(ap, st) {
        // Compatibilidad: si se pasa 1 argumento, asumir que es 'st'
        if (arguments.length === 1) { st = ap; ap = false; }
        if (!st) return;
        const audio = $('audio')[0];
        if (!audio) return;
        
        audio.src = `https://stream.laut.fm/${st}`;
        audio.title = `${window.sender || 'Laut.fm'} - LIVE`;

        const togglePlay = () => {
            if (audio.paused) {
                audio.play().catch(() => {});
                $('.play-pause').removeClass('fa-play').addClass('fa-stop');
                $('.icon.audio').removeClass('hidden');
            } else {
                audio.pause();
                $('.play-pause').removeClass('fa-stop').addClass('fa-play');
                $('.icon.audio').addClass('hidden');
            }
        };

        const toggleMute = () => {
            audio.muted = !audio.muted;
            const $icon = $('.mute-unmute');
            if (audio.muted) {
                $icon.removeClass('fa-volume-up').addClass('fa-volume-mute').addClass('muted');
            } else {
                $icon.removeClass('fa-volume-mute').removeClass('muted').addClass('fa-volume-up');
            }
        };

        $('.playbtn').off('click').on('click', togglePlay);
        $('.mutebtn').off('click').on('click', toggleMute);

        if (ap) {
            audio.play().catch(() => {});
            $('.play-pause').removeClass('fa-play').addClass('fa-stop');
            $('.icon.audio').removeClass('hidden');
        }
    },

    // --- HISTORIAL ---
    loadLastSong(sn) {
        if (!sn) return;
        fetch(`https://api.laut.fm/station/${sn}/last_songs`)
            .then(r => r.json())
            .then(d => {
                const h = JSON.stringify(d.slice(0, 2));
                if (h === window._lastHistoryHash) return;
                window._lastHistoryHash = h;
                
                d.shift();
                if (!d[0]) return;

                $("#song_row div.col-md-4:last-child").remove();
                if (!window.cover) {
                    $("#song_row").children().each(function() {
                        const $nr = $(".track_nr", this);
                        $nr.text(parseInt($nr.text(), 10) + 1);
                    });
                }

                const s = d[0];
                const logo = $("#station_logo").attr('src');
                const art = this.parseLautArtist(s.artist);
                const tit = s.title || '';
                const c = window.cover ? this.CoverCache.get(art, tit) : null;
                const img = (window.cover && c) ? c : (window.cover ? logo : false);

                this.prependTemplate("#song_row", 1, art, tit, s.type === "jingle", img);
                const $new = $("#song_row > div:first-child");
                const isUnknown = (!art || !tit || art === 'Desconocido' || tit === 'Sin título');

                if (window.cover && !c && !isUnknown && art && tit) {
                    this.fetchCoverArt(art, tit, (url) => {
                        if (url && $new.length) $new.find('img').attr('src', url);
                    });
                }
            })
            .catch(e => console.debug("History error:", e));
    },

    loadLastSongsFully(sn) {
        if (!sn) return;
        fetch(`https://api.laut.fm/station/${sn}/last_songs`)
            .then(r => r.json())
            .then(f => {
                window._lastHistoryHash = JSON.stringify(f.slice(0, 2));
                f.shift();
                const logo = $("#station_logo").attr("src");
                $("#song_row").empty();

                f.forEach((s, i) => {
                    const art = this.parseLautArtist(s.artist);
                    const tit = s.title || '';
                    const c = window.cover ? this.CoverCache.get(art, tit) : null;
                    const img = (window.cover && c) ? c : (window.cover ? logo : false);

                    this.appendTemplate("#song_row", i + 2, art, tit, s.type === "jingle", img);
                    const $new = $("#song_row > div:last-child");
                    const isUnknown = (!art || !tit || art === 'Desconocido' || tit === 'Sin título');

                    if (window.cover && !c && !isUnknown && art && tit) {
                        setTimeout(() => {
                            this.fetchCoverArt(art, tit, (url) => {
                                if (url && $new?.length) {
                                    $new.find('img').css('opacity', 0).attr('src', url).animate({ opacity: 1 }, 400);
                                }
                            });
                        }, 250 * i);
                    }
                });
            })
            .catch(e => console.debug("Full history error:", e));
    },

    // --- TEMPLATES ---
    appendTemplate(sel, nr, art, tit, jin, url) {
        this._renderTemplate(sel, 'append', nr, art, tit, jin, url);
    },

    prependTemplate(sel, nr, art, tit, jin, url) {
        this._renderTemplate(sel, 'prepend', nr, art, tit, jin, url);
    },

    _renderTemplate(sel, action, nr, art, tit, jin, url) {
        const $sel = $(sel);
        const templateId = url ? "#song_detailed_cover" : "#song_detailed";
        const $template = $(templateId);
        
        if (!$sel.length || !$template.length) return;
        
        let html = $template.html();
        // Reemplazo seguro con Regex global (reemplaza TODAS las ocurrencias)
        html = html.replace(/\{\{track_nr\}\}/g, nr)
                   .replace(/\{\{artist\}\}/g, art || '')
                   .replace(/\{\{title\}\}/g, tit || '');
                   
        const $el = $sel[action](html);
        if (url) $el.find('[src*="{{cover}}"]').attr("src", url);
        this.replaceInPopover($el, { artist: art, title: tit, jingle: jin });
    },

    replaceInPopover(DOM, data) {
        if (!DOM?.length) return;
        DOM.find('[title*="{{artist}}"]').attr("title", data.artist || '');
        DOM.find('[data-content*="{{title}}"]').each(function() {
            let c = data.title || '';
            if (window.badges) {
                c += `<br /><span class="badge badge-pill ${data.jingle ? 'badge-info">Jingle' : 'badge-danger">Musik'}</span>`;
            }
            $(this).attr("data-content", c);
        });
    },

    // --- INICIALIZACIÓN ---
    init() {
        console.log("🚀 Player inicializado. Station:", window.station);
        if (!window.station) {
            console.warn("⚠️ Define window.station o usa ?station=tu_radio");
            return;
        }

        // ⚠️ CRÍTICO: Exponer funciones globales para compatibilidad 100% con tu HTML/otros scripts
        window.load_last_song = this.loadLastSong.bind(this);
        window.load_last_songs_fully = this.loadLastSongsFully.bind(this);
        window.audiobtn = this.setupAudioControls.bind(this);
        window.crawleLautApi = this.fetchLautApi.bind(this); // Alias por si se usa el nombre antiguo
        window.appendTemplate = this.appendTemplate.bind(this);
        window.prependTemplate = this.prependTemplate.bind(this);
        window.replaceInPopover = this.replaceInPopover.bind(this);
        window.getWidth = () => {
            const w = $("#nowplaying").width();
            const p = $("#api_lfm_display_name").width() + $("#nowplaying span").width();
            $("#api_lfm_current_song1").width(w - p);
        };

        // Inicialización
        this.setupAudioControls(false, window.station);
        this.fetchLautApi(window.station);
        this.syncPlayerData();

        // Polling y Eventos
        this._pollId = setInterval(() => this.syncPlayerData(), 8000);
        window._pollId = this._pollId; // Compatibilidad

        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && window.station) {
                console.log("👁️ Pestaña activa → sincronización inmediata");
                this.syncPlayerData();
                this.loadLastSongsFully(window.station);
            }
        });

        $(window).on('resize', window.getWidth)
                 .on('beforeunload', () => {
                     if (window._pollId) clearInterval(window._pollId);
                 });
    }
};

// Arrancar cuando el DOM esté listo
$(document).ready(() => {
    RadioPlayer.init();
});
