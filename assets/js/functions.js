// ==========================================
// CONFIGURACIÓN ACTUALIZADA (Deezer desactivado)
// ==========================================
const OPTIMIZE = {
    ENABLE_CACHE: true,
    CACHE_TTL_HOURS: 24,
    MAX_CONCURRENT_REQUESTS: 2,
    API_TIMEOUT_MS: 4000,
    MIN_MATCH_CONFIDENCE: 0.7,
    USE_IDLE_CALLBACK: true,
    // ⚠️ Deezer API desactivada temporalmente
    USE_DEEZER: false,  // ← Cambiar a true si se reactiva
    USE_ITUNES: true    // ← Fuente principal actual
};

// ==========================================
// FETCH DE PORTADAS - REESTRUCTURADO
// ==========================================

async function fetchDeezerCover(artist, title) {
    if (!artist || !title) return null;
    
    const key = coverKey(artist, title);
    
    // 1. Verificar caché primero (siempre)
    const cached = CoverCache.get(artist, title);
    if (cached) return cached;
    
    // 2. Cola de peticiones para limitar carga
    return RequestQueue.add(key, async () => {
        try {
            let result = null;
            
            // Intentar iTunes PRIMERO (fuente activa)
            if (OPTIMIZE.USE_ITUNES) {
                result = await fetchItunesSafeCover(artist, title);
                if (result) {
                    CoverCache.set(artist, title, result);
                    return result;
                }
            }
            
            // Fallback a Deezer (si se reactiva)
            if (OPTIMIZE.USE_DEEZER) {
                result = await _fetchCoverMultiStrategy(artist, title);
                if (result) {
                    CoverCache.set(artist, title, result);
                    return result;
                }
            }
            
            return null;
        } catch (e) {
            console.debug('Cover fetch error:', e);
            return null;
        }
    });
}

// ==========================================
// ITUNES - FUENTE PRINCIPAL (MEJORADO)
// ==========================================

async function fetchItunesSafeCover(artist, title) {
    return new Promise((resolve) => {
        // Validar entrada
        if (!artist || !title) {
            resolve(null);
            return;
        }
        
        // Construir query más robusta
        const cleanArtist = artist.replace(/[^\w\s\-]/g, '').trim();
        const cleanTitle = title.replace(/[^\w\s\-]/g, '').trim();
        const query = encodeURIComponent(`${cleanArtist} ${cleanTitle}`);
        
        const url = `https://itunes.apple.com/search?term=${query}&entity=song&limit=20&media=music&country=us`;
        
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), OPTIMIZE.API_TIMEOUT_MS);
        
        fetch(url, { 
            signal: controller.signal,
            headers: { 'Accept': 'application/json' }
        })
        .then(res => {
            clearTimeout(timeout);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        })
        .then(data => {
            if (!data.results || data.results.length === 0) {
                resolve(null);
                return;
            }
            
            // Filtros para evitar compilaciones
            const badTerms = [
                'greatest hits', 'best of', 'lo mejor', 'éxitos', 'recopilatorio',
                'collection', 'essential', 'platinum', 'gold', 'the very best',
                'live album', 'concert', 'remix', 'karaoke', 'instrumental',
                'covers', 'tribute', 'soundtrack', 'original score'
            ];
            
            const searchArtist = artist.toLowerCase();
            const searchTitle = title.toLowerCase().replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
            
            // Buscar coincidencias de alta calidad
            for (const track of data.results) {
                const trackArtist = (track.artistName || '').toLowerCase();
                const trackTitle = (track.trackName || '').toLowerCase();
                const album = (track.collectionName || '').toLowerCase();
                
                // Rechazar compilaciones
                if (badTerms.some(term => album.includes(term))) continue;
                
                // Validar matching de artista (más flexible pero seguro)
                const artistMatch = trackArtist.includes(searchArtist) || 
                                   searchArtist.includes(trackArtist) ||
                                   _simpleArtistMatch(trackArtist, searchArtist);
                
                if (!artistMatch) continue;
                
                // Validar matching de título
                const cleanTrackTitle = trackTitle.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
                const titleMatch = cleanTrackTitle.includes(searchTitle) || 
                                  searchTitle.includes(cleanTrackTitle) ||
                                  _levenshteinDistance(cleanTrackTitle, searchTitle) <= 3;
                
                if (!titleMatch) continue;
                
                // ¡Coincidencia válida! Retornar imagen de alta calidad
                if (track.artworkUrl100) {
                    resolve(track.artworkUrl100.replace('100x100', '600x600'));
                    return;
                }
            }
            
            // Fallback: primer resultado si tiene artwork
            const first = data.results[0];
            if (first.artworkUrl100) {
                resolve(first.artworkUrl100.replace('100x100', '600x600'));
                return;
            }
            
            resolve(null);
        })
        .catch(() => { 
            clearTimeout(timeout); 
            resolve(null); 
        });
    });
}

// Helper: matching simple de artista (para casos con feat, &, etc)
function _simpleArtistMatch(itunesArtist, searchArtist) {
    const patterns = [
        /\s+(?:feat\.?|featuring|ft\.?)\s+.*/i,
        /\s+[&]\s+.*/i,
        /\s+,\s+.*/i,
        /\s+(?:x|vs\.?|with)\s+.*/i
    ];
    
    let cleanItunes = itunesArtist;
    let cleanSearch = searchArtist;
    
    for (const pattern of patterns) {
        cleanItunes = cleanItunes.split(pattern)[0].trim();
        cleanSearch = cleanSearch.split(pattern)[0].trim();
    }
    
    return cleanItunes === cleanSearch || 
           cleanItunes.includes(cleanSearch) || 
           cleanSearch.includes(cleanItunes);
}

// Helper: distancia Levenshtein para matching tolerante de títulos
function _levenshteinDistance(a, b) {
    if (!a || !b) return 100;
    a = a.toLowerCase().replace(/\s+/g, '');
    b = b.toLowerCase().replace(/\s+/g, '');
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    
    const matrix = Array.from({ length: b.length + 1 }, () => Array(a.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) matrix[0][i] = i;
    for (let j = 0; j <= b.length; j++) matrix[j][0] = j;
    
    for (let j = 1; j <= b.length; j++) {
        for (let i = 1; i <= a.length; i++) {
            const cost = a[i-1] === b[j-1] ? 0 : 1;
            matrix[j][i] = Math.min(
                matrix[j][i-1] + 1,
                matrix[j-1][i] + 1,
                matrix[j-1][i-1] + cost
            );
        }
    }
    return matrix[b.length][a.length];
}

// ==========================================
// DEEZER - MANTENIDO COMO FALLBACK (OPCIONAL)
// ==========================================
// Estas funciones se mantienen por si Deezer reactiva su API

async function _fetchCoverMultiStrategy(artist, title) {
    if (!OPTIMIZE.USE_DEEZER) return null;
    
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim();
    const primaryArtist = extractPrimaryArtist(artist);
    
    let result = await _fetchFromDeezer(artist, cleanTitle);
    if (result) return result;
    
    if (primaryArtist && primaryArtist !== artist) {
        result = await _fetchFromDeezer(primaryArtist, cleanTitle);
        if (result) return result;
    }
    
    result = await _fetchFromDeezerTrackOnly(cleanTitle, artist);
    return result;
}

async function _fetchFromDeezer(artist, title) {
    if (!OPTIMIZE.USE_DEEZER) return null;
    
    return new Promise((resolve) => {
        const query = `artist:"${artist}" track:"${title}"`;
        const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=10&appid=518642`;
        
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), OPTIMIZE.API_TIMEOUT_MS);
        
        fetch(url, { signal: controller.signal })
            .then(res => {
                clearTimeout(timeout);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(data => resolve(_pickBestCover(data, artist, title)))
            .catch(() => { clearTimeout(timeout); resolve(null); });
    });
}

async function _fetchFromDeezerTrackOnly(title, originalArtist) {
    if (!OPTIMIZE.USE_DEEZER) return null;
    
    return new Promise((resolve) => {
        const query = `track:"${title}"`;
        const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=20&appid=518642`;
        
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), OPTIMIZE.API_TIMEOUT_MS);
        
        fetch(url, { signal: controller.signal })
            .then(res => {
                clearTimeout(timeout);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(data => {
                const filtered = (data.data || []).filter(track => 
                    artistMatches(track.artist?.name, originalArtist)
                );
                if (filtered.length > 0) data.data = filtered;
                resolve(_pickBestCover(data, originalArtist, title));
            })
            .catch(() => { clearTimeout(timeout); resolve(null); });
    });
}

function _pickBestCover(data, artist, title) {
    if (!OPTIMIZE.USE_DEEZER) return null;
    if (!data || !data.data || data.data.length === 0) return null;
    
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, '').trim().toLowerCase();
    let albumMatch = null, singleMatch = null, anyMatch = null;
    
    for (const track of data.data) {
        if (!track.album?.cover_xl) continue;
        
        const trackTitle = (track.title || '').toLowerCase();
        const titleMatch = trackTitle.includes(cleanTitle) || cleanTitle.includes(trackTitle);
        const artistMatch = artistMatches(track.artist?.name, artist);
        
        if (!titleMatch) continue;
        
        if (artistMatch && track.album.type === 'album') {
            return track.album.cover_xl;
        }
        if (track.album.type === 'album' && !albumMatch) albumMatch = track.album.cover_xl;
        if (artistMatch && track.album.type === 'single' && !singleMatch) singleMatch = track.album.cover_xl;
        if (artistMatch && !anyMatch) anyMatch = track.album.cover_xl;
    }
    
    return albumMatch || singleMatch || anyMatch;
}
