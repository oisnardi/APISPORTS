// =============================================================
// Fútbol Argentino — frontend (vanilla ES Modules)
// Backend: API-Football v3 (api-sports.io) vía /api/football
//
// Estrategia para no quemar la cuota de 100 req/día:
//   - Caché por liga+season en localStorage (fixtures, teams).
//   - Primera entrada a una liga: 1 req (schedule completo).
//   - Cada visita posterior: refresh solo de los partidos de HOY.
//   - "En vivo": pull a demanda + auto-refresh 60s SOLO cuando hay live.
// =============================================================

const LEAGUES = {
    //1:   { id: 1,   name: 'Mundial 2026',          short: 'Mundial 2026',      logo: 'https://media.api-sports.io/football/leagues/1.png' },
    128: { id: 128, name: 'Liga Profesional',      short: 'Liga Profesional',  logo: 'https://media.api-sports.io/football/leagues/128.png' },
    130: { id: 130, name: 'Copa Argentina',        short: 'Copa Argentina',    logo: 'https://media.api-sports.io/football/leagues/130.png' },
    13:  { id: 13,  name: 'Copa Libertadores',     short: 'Libertadores',      logo: 'https://media.api-sports.io/football/leagues/13.png' },
    11:  { id: 11,  name: 'Copa Sudamericana',     short: 'Sudamericana',      logo: 'https://media.api-sports.io/football/leagues/11.png' },
};

const STORAGE_VERSION = 'v4';
const TODAY_TTL_MS    = 5 * 60 * 1000;       // 5 min para today
const LIVE_POLL_MS    = 60 * 1000;           // poll en vivo cada 60s

const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

// ---------- DOM ----------
const els = {
    viewHome:     $('#view-home'),
    viewLeague:   $('#view-league'),
    quota:        $('#quota'),

    leagueLogo:   $('#league-logo'),
    leagueName:   $('#league-name'),
    leagueSeason: $('#league-season-label'),
    refreshBtn:   $('#refresh-btn'),

    teamSelect:   $('#team-select'),
    dateInput:    $('#date-input'),
    resetBtn:     $('#reset-btn'),
    chips:        $('#active-chips'),
    fixtures:     $('#fixtures'),
    state:        $('#state'),
    stateMsg:     $('#state-msg'),
    resultsTitle: $('#results-title'),
    resultsCount: $('#results-count'),
    liveStrip:    $('#live-strip'),
    liveStripList:$('#live-strip-list'),
    tabs:         $$('.tab'),
    tpl:          $('#fixture-card-tpl'),

    todaySection: $('#today'),
    todayList:    $('#today-list'),
    todayCount:   $('#today-count'),
};

// ---------- State (vista actual) ----------
let livePoll = null;
const sessionMem = new Map();   // cache en memoria (esta sesión)
const filterState = { team: '', date: '', view: 'all' };

// ---------- Storage ----------
function key(...parts) { return ['fa', STORAGE_VERSION, ...parts].join('.'); }
function lsGet(k) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; }
}
function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('lsSet failed', e); }
}

function getCache(leagueId, season) {
    return lsGet(key('league', leagueId, season)) || { fetchedAt: 0, fixtures: [], teams: [] };
}
function setCache(leagueId, season, payload) {
    lsSet(key('league', leagueId, season), { ...payload, fetchedAt: Date.now() });
}

function todayISO() { return new Date().toISOString().slice(0, 10); }

// ---------- API client ----------
async function api(op, params = {}) {
    const usp = new URLSearchParams({ op, ...params }).toString();
    const url = `/api/football?${usp}`;

    if (sessionMem.has(url)) return sessionMem.get(url);

    const r = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!r.ok) {
        let detail = '';
        try { detail = (await r.json()).error || ''; } catch {}
        throw new Error(`HTTP ${r.status}${detail ? ' · ' + detail : ''}`);
    }
    const data = await r.json();
    sessionMem.set(url, data);
    if (data?._meta) updateQuotaUI(data._meta);
    return data;
}

// ---------- Quota UI ----------
function updateQuotaUI(meta) {
    if (!meta || meta.remaining == null) { els.quota.textContent = '—'; return; }
    const remaining = Number(meta.remaining);
    const limit = Number(meta.limit) || 100;
    els.quota.textContent = `${remaining}/${limit} hoy`;
    els.quota.classList.toggle('is-low', remaining <= 20);
    els.quota.classList.toggle('is-critical', remaining <= 5);
}

// ---------- Helpers ----------
function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}
function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fmtTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
}
function fmtDayLabel(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    const t = new Date(); t.setHours(0,0,0,0);
    const dd = new Date(d); dd.setHours(0,0,0,0);
    const diff = Math.round((dd - t) / 86400000);
    if (diff === 0)  return 'Hoy';
    if (diff === 1)  return 'Mañana';
    if (diff === -1) return 'Ayer';
    return d.toLocaleDateString('es-AR', { weekday: 'short', day: '2-digit', month: 'short' });
}

const STATUS_LIVE = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'];
const STATUS_FT   = ['FT', 'AET', 'PEN'];
function statusKind(f) {
    const s = f?.fixture?.status?.short || '';
    if (STATUS_LIVE.includes(s)) return 'live';
    if (STATUS_FT.includes(s))   return 'finished';
    return 'scheduled';
}
function statusLabel(f) {
    const s = f?.fixture?.status?.short || '';
    const elapsed = f?.fixture?.status?.elapsed;
    const kind = statusKind(f);
    if (kind === 'live') {
        if (s === 'HT') return 'Entretiempo';
        if (s === 'P')  return 'Penales';
        return elapsed != null ? `${elapsed}'` : 'En vivo';
    }
    if (kind === 'finished') {
        if (s === 'AET') return 'Final (T. Extra)';
        if (s === 'PEN') return 'Final (Penales)';
        return 'Final';
    }
    if (s === 'PST')  return 'Postergado';
    if (s === 'CANC') return 'Cancelado';
    if (s === 'SUSP') return 'Suspendido';
    return 'Programado';
}

// ---------- Carga de la liga (con caché agresivo) ----------
async function loadLeague(leagueId, season, { force = false } = {}) {
    const cache = getCache(leagueId, season);

    // 1) Fixture completo: si ya lo tenemos, usamos caché. Solo se baja si force o vacío.
    if (!cache.fixtures.length || force) {
        try {
            const data = await api('schedule-league', { league: leagueId, season });
            const fixtures = data.response || [];
            cache.fixtures = fixtures;
            setCache(leagueId, season, cache);
        } catch (e) {
            // Si falla pero hay cache previo, seguimos con eso
            console.warn('schedule-league failed:', e.message);
            if (!cache.fixtures.length) throw e;
        }
    }

    // 2) Equipos: extraídos del propio fixture (no gastamos un request extra)
    if (!cache.teams.length) {
        const seen = new Map();
        for (const f of cache.fixtures) {
            const h = f?.teams?.home, a = f?.teams?.away;
            if (h?.id) seen.set(h.id, { id: h.id, name: h.name, logo: h.logo });
            if (a?.id) seen.set(a.id, { id: a.id, name: a.name, logo: a.logo });
        }
        cache.teams = Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
        setCache(leagueId, season, cache);
    }

    // 3) Refresh selectivo de los partidos de HOY: 1 sola request si tocó hace > 5min
    await refreshTodayIfStale(leagueId, season);

    return getCache(leagueId, season);
}

async function refreshTodayIfStale(leagueId, season) {
    const today = todayISO();
    const todayKey = key('today', leagueId, season, today);
    const last = lsGet(todayKey);
    const fresh = last && (Date.now() - last.fetchedAt < TODAY_TTL_MS);
    if (fresh) return;

    try {
        const data = await api('fixtures-by-date', { league: leagueId, season, date: today });
        const todays = data.response || [];
        // Mergear en el cache global (sobreescribir por id)
        const cache = getCache(leagueId, season);
        const map = new Map(cache.fixtures.map(f => [f.fixture.id, f]));
        todays.forEach(f => map.set(f.fixture.id, f));
        cache.fixtures = Array.from(map.values());
        setCache(leagueId, season, cache);
        lsSet(todayKey, { fetchedAt: Date.now() });
    } catch (e) {
        console.warn('refreshTodayIfStale:', e.message);
    }
}

async function refreshLive(leagueId) {
    try {
        const data = await api('live', { league: leagueId });
        return data.response || [];
    } catch { return []; }
}

// ---------- Routing ----------
function parseHash() {
    const h = (location.hash || '').replace(/^#\/?/, '');
    if (!h) return { name: 'home' };
    const m = h.match(/^league\/(\d+)\/([\w-]+)$/);
    if (m) return { name: 'league', leagueId: Number(m[1]), season: m[2] };
    return { name: 'home' };
}
function go(route) { location.hash = route; }

window.addEventListener('hashchange', render);
document.addEventListener('DOMContentLoaded', render);

async function render() {
    const r = parseHash();
    if (r.name === 'home') return renderHome();
    if (r.name === 'league') return renderLeague(r.leagueId, r.season);
    return renderHome();
}

// ---------- HOME ----------
async function renderHome() {
    stopLivePoll();
    els.viewHome.hidden = false;
    els.viewLeague.hidden = true;
    els.todaySection.hidden = true;
    window.scrollTo({ top: 0 });

    // Si tenemos al menos una liga cacheada, sacamos los partidos de hoy de TODAS sin gastar requests
    showTodayFromCache();
}

function showTodayFromCache() {
    const today = todayISO();
    const items = [];
    Object.values(LEAGUES).forEach(lg => {
        // miramos las temporadas con cache disponibles para esta liga
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.startsWith(key('league', lg.id, ''))) continue;
            const cache = lsGet(k);
            if (!cache?.fixtures) continue;
            cache.fixtures.forEach(f => {
                if ((f.fixture?.date || '').slice(0, 10) === today) items.push(f);
            });
        }
    });
    if (!items.length) {
        els.todaySection.hidden = true;
        return;
    }
    sortFixtures(items);
    els.todayList.innerHTML = '';
    items.forEach(f => els.todayList.appendChild(buildCard(f)));
    els.todayCount.textContent = `${items.length} partido${items.length === 1 ? '' : 's'}`;
    els.todaySection.hidden = false;
}

// ---------- LEAGUE VIEW ----------
async function renderLeague(leagueId, season) {
    const lg = LEAGUES[leagueId];
    if (!lg) { go('/'); return; }

    els.viewHome.hidden = true;
    els.viewLeague.hidden = false;
    window.scrollTo({ top: 0 });

    els.leagueLogo.src = lg.logo;
    els.leagueLogo.alt = lg.name;
    els.leagueName.textContent = lg.name;
    els.leagueSeason.textContent = `Temporada ${season}`;

    // reset filtros al entrar a otra liga
    filterState.team = '';
    filterState.date = '';
    filterState.view = 'all';
    setActiveTab('all');
    els.dateInput.value = '';
    els.teamSelect.innerHTML = '<option value="">Cargando equipos…</option>';

    setLoading(true);
    hideState();

    let cache;
    try {
        cache = await loadLeague(leagueId, season);
    } catch (e) {
        showState(`No pudimos cargar los partidos. ${e.message}`, true);
        setLoading(false);
        return;
    }
    setLoading(false);

    fillTeamSelect(cache.teams);
    renderChips(lg, season);
    renderFixtures(cache, lg);
    refreshLiveStrip(leagueId);

    // Inicia poll en vivo solo si ya hay algo en vivo
    maybeStartLivePoll(leagueId, season);
}

function fillTeamSelect(teams) {
    const opts = ['<option value="">Todos los equipos</option>']
        .concat(teams.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`));
    els.teamSelect.innerHTML = opts.join('');
    if (filterState.team && teams.some(t => String(t.id) === String(filterState.team))) {
        els.teamSelect.value = String(filterState.team);
    }
}

function renderFixtures(cache, lg) {
    let list = cache.fixtures.slice();

    // Filtro por equipo
    if (filterState.team) {
        list = list.filter(f =>
            String(f.teams.home.id) === String(filterState.team) ||
            String(f.teams.away.id) === String(filterState.team));
    }

    // Filtro por fecha
    if (filterState.date) {
        list = list.filter(f => (f.fixture?.date || '').slice(0, 10) === filterState.date);
    } else if (filterState.view === 'all') {
        // Por defecto mostramos ±21 días alrededor de hoy
        const t = new Date(); t.setHours(0,0,0,0);
        const min = new Date(t); min.setDate(t.getDate() - 21);
        const max = new Date(t); max.setDate(t.getDate() + 21);
        const filtered = list.filter(f => {
            const d = new Date(f.fixture.date);
            return !isNaN(d) && d >= min && d <= max;
        });
        if (filtered.length) list = filtered;
    }

    // Filtro por tab
    if (filterState.view === 'live') {
        list = list.filter(f => statusKind(f) === 'live');
    } else if (filterState.view === 'results' && !filterState.date) {
        list = list.filter(f => statusKind(f) === 'finished');
    } else if (filterState.view === 'upcoming' && !filterState.date) {
        list = list.filter(f => statusKind(f) === 'scheduled');
    }

    sortFixtures(list);

    const labels = { all: 'Partidos', live: 'En vivo', results: 'Resultados', upcoming: 'Próximos partidos' };
    els.resultsTitle.textContent = labels[filterState.view] || 'Partidos';
    els.resultsCount.textContent = list.length ? `${list.length} partido${list.length === 1 ? '' : 's'}` : '';

    els.fixtures.innerHTML = '';
    if (!list.length) {
        showState('Sin partidos para los filtros seleccionados.');
        return;
    }
    hideState();
    const frag = document.createDocumentFragment();
    list.forEach(f => frag.appendChild(buildCard(f)));
    els.fixtures.appendChild(frag);
}

function sortFixtures(list) {
    const order = { live: 0, scheduled: 1, finished: 2 };
    list.sort((a, b) => {
        const ka = order[statusKind(a)];
        const kb = order[statusKind(b)];
        if (ka !== kb) return ka - kb;
        return new Date(a.fixture.date) - new Date(b.fixture.date);
    });
}

const transparentPx = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>';

function buildCard(f) {
    const node = els.tpl.content.firstElementChild.cloneNode(true);
    const home = f.teams.home, away = f.teams.away;
    const goals = f.goals || {};
    const kind = statusKind(f);

    if (kind === 'live')      node.classList.add('is-live');
    if (kind === 'finished')  node.classList.add('is-finished');
    if (kind === 'scheduled') node.classList.add('is-scheduled');

    const lg = LEAGUES[f.league?.id];
    $('.card__league', node).textContent = lg?.short || f.league?.name || '—';

    const stEl = $('.card__status', node);
    stEl.textContent = statusLabel(f);
    stEl.classList.add(`is-${kind}`);

    const homeEl = $('.team--home', node);
    const awayEl = $('.team--away', node);
    $('.team__logo', homeEl).src = home.logo || transparentPx;
    $('.team__logo', homeEl).alt = home.name;
    $('.team__name', homeEl).textContent = home.name;
    $('.team__logo', awayEl).src = away.logo || transparentPx;
    $('.team__logo', awayEl).alt = away.name;
    $('.team__name', awayEl).textContent = away.name;

    if (kind === 'scheduled') {
        $('.score__home', node).textContent = '–';
        $('.score__away', node).textContent = '–';
    } else {
        $('.score__home', node).textContent = goals.home ?? '0';
        $('.score__away', node).textContent = goals.away ?? '0';
    }

    const iso = f.fixture.date;
    const when = $('.card__when', node);
    if (kind === 'scheduled')      when.textContent = iso ? `${fmtDayLabel(iso)} · ${fmtTime(iso)}` : '—';
    else if (kind === 'live')      when.textContent = iso ? fmtTime(iso) : '';
    else                           when.textContent = iso ? fmtDate(iso) : '';

    const venue = f.fixture?.venue?.name
        ? `${f.fixture.venue.name}${f.fixture.venue.city ? ' · ' + f.fixture.venue.city : ''}` : '';
    $('.card__venue', node).textContent = venue;
    $('.card__round', node).textContent = f.league?.round || '';

    return node;
}

// ---------- Live strip ----------
async function refreshLiveStrip(leagueId) {
    const live = await refreshLive(leagueId);
    if (!live.length) { els.liveStrip.hidden = true; return; }
    els.liveStrip.hidden = false;
    const html = live.map(f => {
        const home = escapeHtml(shortName(f.teams.home.name));
        const away = escapeHtml(shortName(f.teams.away.name));
        const homeLogo = escapeHtml(f.teams.home.logo || transparentPx);
        const awayLogo = escapeHtml(f.teams.away.logo || transparentPx);
        const score = `${f.goals.home ?? 0}–${f.goals.away ?? 0}`;
        const min = f.fixture.status.elapsed != null ? `${f.fixture.status.elapsed}'` : (f.fixture.status.short || 'LIVE');
        return `<span class="live-pill">
            <img src="${homeLogo}" alt="">
            <span>${home}</span>
            <span class="live-pill__score">${score}</span>
            <span>${away}</span>
            <img src="${awayLogo}" alt="">
            <span class="live-pill__min">${escapeHtml(min)}</span>
        </span>`;
    }).join('');
    els.liveStripList.innerHTML = html;
}
function shortName(s) { s = s || ''; return s.length > 14 ? s.slice(0, 13) + '…' : s; }

// ---------- Live polling ----------
function maybeStartLivePoll(leagueId, season) {
    stopLivePoll();
    livePoll = setInterval(async () => {
        // Solo gastamos requests si hay algo en vivo en pantalla o el usuario está en tab "live"
        const onLive = filterState.view === 'live';
        const hasLive = !!els.fixtures.querySelector('.card.is-live');
        if (!onLive && !hasLive) return;
        try {
            const live = await refreshLive(leagueId);
            if (!live.length) return;
            // Mergeamos en cache
            const cache = getCache(leagueId, season);
            const map = new Map(cache.fixtures.map(f => [f.fixture.id, f]));
            live.forEach(f => map.set(f.fixture.id, f));
            cache.fixtures = Array.from(map.values());
            setCache(leagueId, season, cache);
            renderFixtures(cache, LEAGUES[leagueId]);
            refreshLiveStrip(leagueId);
        } catch (e) { console.warn('livePoll:', e.message); }
    }, LIVE_POLL_MS);
}
function stopLivePoll() { if (livePoll) { clearInterval(livePoll); livePoll = null; } }

// ---------- UI helpers ----------
function setLoading(b) {
    if (b) {
        els.fixtures.innerHTML = Array.from({ length: 6 })
            .map(() => '<article class="card skel" style="height: 160px;"></article>').join('');
    }
}
function hideState() { els.state.hidden = true; els.state.classList.remove('is-error'); }
function showState(msg, isError = false) {
    els.state.hidden = false;
    els.state.classList.toggle('is-error', isError);
    els.stateMsg.textContent = msg;
}

function renderChips(lg, season) {
    const chips = [];
    if (lg) chips.push({ key: 'league', label: lg.short });
    if (season) chips.push({ key: 'season', label: `Temporada ${season}` });
    if (filterState.team) {
        const opt = els.teamSelect.querySelector(`option[value="${filterState.team}"]`);
        chips.push({ key: 'team', label: opt ? opt.textContent : 'Equipo' });
    }
    if (filterState.date) chips.push({ key: 'date', label: fmtDate(filterState.date) });

    els.chips.innerHTML = chips.map(c => {
        const closeBtn = (c.key === 'team' || c.key === 'date')
            ? `<button type="button" data-clear="${c.key}" aria-label="Quitar filtro">×</button>` : '';
        return `<span class="chip">${escapeHtml(c.label)}${closeBtn}</span>`;
    }).join('');
}

function setActiveTab(view) {
    els.tabs.forEach(t => t.classList.toggle('is-active', t.dataset.view === view));
}

// ---------- Wiring ----------
function bind() {
    // Filtros
    els.teamSelect.addEventListener('change', e => {
        filterState.team = e.target.value;
        const r = parseHash();
        if (r.name === 'league') {
            const cache = getCache(r.leagueId, r.season);
            renderChips(LEAGUES[r.leagueId], r.season);
            renderFixtures(cache, LEAGUES[r.leagueId]);
        }
    });
    els.dateInput.addEventListener('change', e => {
        filterState.date = e.target.value;
        const r = parseHash();
        if (r.name === 'league') {
            const cache = getCache(r.leagueId, r.season);
            renderChips(LEAGUES[r.leagueId], r.season);
            renderFixtures(cache, LEAGUES[r.leagueId]);
        }
    });
    els.resetBtn.addEventListener('click', () => {
        filterState.team = ''; filterState.date = ''; filterState.view = 'all';
        els.teamSelect.value = ''; els.dateInput.value = '';
        setActiveTab('all');
        const r = parseHash();
        if (r.name === 'league') {
            const cache = getCache(r.leagueId, r.season);
            renderChips(LEAGUES[r.leagueId], r.season);
            renderFixtures(cache, LEAGUES[r.leagueId]);
        }
    });
    els.chips.addEventListener('click', e => {
        const btn = e.target.closest('button[data-clear]');
        if (!btn) return;
        const k = btn.dataset.clear;
        if (k === 'team') { filterState.team = ''; els.teamSelect.value = ''; }
        if (k === 'date') { filterState.date = ''; els.dateInput.value = ''; }
        const r = parseHash();
        if (r.name === 'league') {
            const cache = getCache(r.leagueId, r.season);
            renderChips(LEAGUES[r.leagueId], r.season);
            renderFixtures(cache, LEAGUES[r.leagueId]);
        }
    });
    // Tabs
    els.tabs.forEach(t => t.addEventListener('click', () => {
        filterState.view = t.dataset.view;
        setActiveTab(filterState.view);
        const r = parseHash();
        if (r.name === 'league') {
            const cache = getCache(r.leagueId, r.season);
            renderFixtures(cache, LEAGUES[r.leagueId]);
        }
    }));
    // Refresh manual (forzar bajada del schedule completo)
    els.refreshBtn.addEventListener('click', async () => {
        const r = parseHash();
        if (r.name !== 'league') return;
        if (!confirm('¿Forzar refresco del fixture completo? Esto consume 1 request de tu cuota.')) return;
        setLoading(true);
        try {
            await loadLeague(r.leagueId, r.season, { force: true });
            const cache = getCache(r.leagueId, r.season);
            renderFixtures(cache, LEAGUES[r.leagueId]);
        } catch (e) { showState('Error al refrescar: ' + e.message, true); }
        finally { setLoading(false); }
    });
}

bind();
