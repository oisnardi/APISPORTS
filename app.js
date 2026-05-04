// =============================================================
// Fútbol Argentino — frontend (vanilla ES Modules)
// Backend: TheSportsDB v2 (con fallback a v1) vía /api/football
// =============================================================

const LEAGUES = [
    { id: 4406, name: 'Liga Profesional Argentina', short: 'Liga Profesional' },
    { id: 4684, name: 'Copa Argentina',             short: 'Copa Argentina' },
    { id: 4480, name: 'Copa Libertadores',          short: 'Libertadores' },
    { id: 4481, name: 'Copa Sudamericana',          short: 'Sudamericana' },
];

const STORAGE_KEY = 'fa.filters.v2';
const CACHE_TTL_MS = 60 * 1000;

const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const els = {
    leagueSelect: $('#league-select'),
    seasonSelect: $('#season-select'),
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
};

const state = restoreState() || {
    league: 4406,
    season: '',
    team:   '',
    date:   '',
    view:   'all',
};

// ---------- API client ----------
const memCache = new Map();
function cacheGet(k) {
    const h = memCache.get(k);
    if (!h) return null;
    if (Date.now() - h.t > CACHE_TTL_MS) { memCache.delete(k); return null; }
    return h.v;
}
function cacheSet(k, v) { memCache.set(k, { t: Date.now(), v }); }

async function api(op, params = {}) {
    const usp = new URLSearchParams({ op, ...params }).toString();
    const url = `/api/football?${usp}`;
    const hit = cacheGet(url);
    if (hit) return hit;
    const r = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!r.ok) {
        let detail = '';
        try { detail = (await r.json()).error || ''; } catch {}
        throw new Error(`HTTP ${r.status}${detail ? ' · ' + detail : ''}`);
    }
    const data = await r.json();
    cacheSet(url, data);
    return data;
}

function persistState() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {} }
function restoreState() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch { return null; } }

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

function eventDate(ev) {
    if (ev.strTimestamp) return ev.strTimestamp.replace(' ', 'T');
    if (ev.dateEvent && ev.strTime) {
        const t = ev.strTime.length === 8 ? ev.strTime : `${ev.strTime}:00`;
        return `${ev.dateEvent}T${t}Z`;
    }
    return ev.dateEvent || '';
}

function statusKind(ev) {
    const s = (ev.strStatus || ev.strProgress || '').toLowerCase();
    if (/(ft|aet|pen|finished|final)/.test(s)) return 'finished';
    if (/(1h|2h|ht|half|live|in play|extra time|penalt|1st|2nd)/.test(s) || /'$/.test(s)) return 'live';
    if (ev.intHomeScore != null && ev.intHomeScore !== '' && ev.intAwayScore != null && ev.intAwayScore !== '') {
        const d = new Date(eventDate(ev));
        if (!isNaN(d) && (Date.now() - d.getTime()) > 3 * 3600 * 1000) return 'finished';
    }
    return 'scheduled';
}

function statusLabel(ev) {
    const s = (ev.strStatus || '').trim();
    const kind = statusKind(ev);
    if (kind === 'live') {
        if (/ht|half/i.test(s)) return 'Entretiempo';
        if (/pen/i.test(s))     return 'Penales';
        if (/^\d+/.test(s))     return `${s.replace(/[^\d]+$/, '')}'`;
        return s || 'En vivo';
    }
    if (kind === 'finished') {
        if (/aet/i.test(s)) return 'Final (T. Extra)';
        if (/pen/i.test(s)) return 'Final (Penales)';
        return 'Final';
    }
    if (/postp/i.test(s))  return 'Postergado';
    if (/cancel/i.test(s)) return 'Cancelado';
    return 'Programado';
}

const transparentPx = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>';
function teamLogo(t) { return t?.strBadge || t?.strTeamBadge || transparentPx; }
function teamName(t) { return t?.strTeam || t?.strTeamShort || '—'; }
function shortName(s) { s = s || ''; return s.length > 14 ? s.slice(0, 13) + '…' : s; }

// ---------- Filter init ----------
function fillLeagues() {
    els.leagueSelect.innerHTML = LEAGUES
        .map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('');
    els.leagueSelect.value = String(state.league);
}

async function fillSeasons() {
    els.seasonSelect.disabled = true;
    els.seasonSelect.innerHTML = '<option>Cargando…</option>';
    try {
        const data = await api('list-seasons', { league: state.league });
        let seasons = (data.seasons || [])
            .map(s => s.strSeason || s.season || s)
            .filter(Boolean);
        seasons = Array.from(new Set(seasons))
            .sort((a, b) => String(b).localeCompare(String(a)));
        if (!seasons.length) {
            const y = new Date().getFullYear();
            for (let i = 1; i >= -3; i--) seasons.push(String(y + i));
        }
        els.seasonSelect.innerHTML = seasons
            .map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
        if (state.season && seasons.includes(state.season)) {
            els.seasonSelect.value = state.season;
        } else {
            const yr = String(new Date().getFullYear());
            const match = seasons.find(s => String(s).includes(yr)) || seasons[0];
            state.season = match;
            els.seasonSelect.value = match;
        }
    } catch (e) {
        console.warn('list-seasons failed:', e.message);
        const y = new Date().getFullYear();
        const fb = [String(y), String(y - 1), `${y - 1}-${y}`];
        els.seasonSelect.innerHTML = fb.map(s => `<option value="${s}">${s}</option>`).join('');
        if (!state.season) state.season = fb[0];
        els.seasonSelect.value = state.season;
    } finally {
        els.seasonSelect.disabled = false;
    }
}

async function fillTeams() {
    els.teamSelect.disabled = true;
    els.teamSelect.innerHTML = '<option value="">Cargando equipos…</option>';
    try {
        const data = await api('list-teams', { league: state.league });
        const teams = (data.teams || [])
            .filter(t => t && (t.idTeam || t.strTeam))
            .sort((a, b) => (a.strTeam || '').localeCompare(b.strTeam || '', 'es'));
        const opts = ['<option value="">Todos los equipos</option>']
            .concat(teams.map(t => `<option value="${t.idTeam}">${escapeHtml(t.strTeam)}</option>`));
        els.teamSelect.innerHTML = opts.join('');
        if (state.team && teams.some(t => String(t.idTeam) === String(state.team))) {
            els.teamSelect.value = String(state.team);
        } else {
            state.team = '';
            els.teamSelect.value = '';
        }
    } catch (e) {
        els.teamSelect.innerHTML = '<option value="">— sin equipos —</option>';
        console.warn('list-teams failed:', e.message);
    } finally {
        els.teamSelect.disabled = false;
    }
}

// ---------- Fetch + Render ----------
async function loadFixtures() {
    setLoading(true);
    hideState();
    try {
        let events = await fetchEvents();
        events = mergeLive(events, await safeLive());
        events = applyClientFilters(events);
        sortEvents(events);
        renderEvents(events);
        updateHeader(events.length);
    } catch (e) {
        console.error(e);
        showState(`No pudimos cargar los partidos. ${e.message}`, true);
        els.fixtures.innerHTML = '';
        updateHeader(0);
    } finally {
        setLoading(false);
    }
}

async function fetchEvents() {
    if (state.team) {
        const data = await api('schedule-team', { team: state.team });
        return data.events || [];
    }
    if (state.view === 'live') {
        const data = await api('livescore-league', { league: state.league });
        return data.events || [];
    }
    if (state.view === 'upcoming' && !state.date) {
        const data = await api('next-league', { league: state.league });
        return data.events || [];
    }
    if (state.view === 'results' && !state.date) {
        const data = await api('previous-league', { league: state.league });
        return data.events || [];
    }
    const data = await api('schedule-league', { league: state.league, season: state.season });
    return data.events || [];
}

async function safeLive() {
    if (state.view === 'live' || state.team) return [];
    try {
        const data = await api('livescore-league', { league: state.league });
        return data.events || [];
    } catch { return []; }
}

function mergeLive(base, live) {
    if (!live.length) return base;
    const map = new Map(base.map(e => [e.idEvent, e]));
    live.forEach(e => map.set(e.idEvent, { ...(map.get(e.idEvent) || {}), ...e }));
    return Array.from(map.values());
}

function applyClientFilters(events) {
    let out = events;
    if (state.team && state.league) {
        const filtered = out.filter(e => String(e.idLeague) === String(state.league));
        if (filtered.length) out = filtered;
    }
    if (state.date) {
        out = out.filter(e => (e.dateEvent || '').slice(0, 10) === state.date);
    } else if (state.view === 'all' && !state.team) {
        const t = new Date(); t.setHours(0, 0, 0, 0);
        const min = new Date(t); min.setDate(t.getDate() - 21);
        const max = new Date(t); max.setDate(t.getDate() + 21);
        out = out.filter(e => {
            const d = new Date((e.dateEvent || '') + 'T00:00:00');
            return !isNaN(d) && d >= min && d <= max;
        });
    }
    if (state.view === 'live') {
        out = out.filter(e => statusKind(e) === 'live');
    } else if (state.view === 'results' && !state.date) {
        out = out.filter(e => statusKind(e) === 'finished');
    } else if (state.view === 'upcoming' && !state.date) {
        out = out.filter(e => statusKind(e) === 'scheduled');
    }
    return out;
}

function sortEvents(list) {
    const order = { live: 0, scheduled: 1, finished: 2 };
    list.sort((a, b) => {
        const ka = order[statusKind(a)];
        const kb = order[statusKind(b)];
        if (ka !== kb) return ka - kb;
        return new Date(eventDate(a)) - new Date(eventDate(b));
    });
}

function renderEvents(list) {
    els.fixtures.innerHTML = '';
    if (!list.length) { showState('Sin partidos para los filtros seleccionados.'); return; }
    const frag = document.createDocumentFragment();
    list.forEach(e => frag.appendChild(buildCard(e)));
    els.fixtures.appendChild(frag);
}

function buildCard(ev) {
    const node = els.tpl.content.firstElementChild.cloneNode(true);
    const kind = statusKind(ev);
    if (kind === 'live')      node.classList.add('is-live');
    if (kind === 'finished')  node.classList.add('is-finished');
    if (kind === 'scheduled') node.classList.add('is-scheduled');

    const lg = LEAGUES.find(l => String(l.id) === String(ev.idLeague));
    $('.card__league', node).textContent = lg?.short || ev.strLeague || '—';

    const stEl = $('.card__status', node);
    stEl.textContent = statusLabel(ev);
    stEl.classList.add(`is-${kind}`);

    const home = { idTeam: ev.idHomeTeam, strTeam: ev.strHomeTeam, strBadge: ev.strHomeTeamBadge || ev.strHomeBadge };
    const away = { idTeam: ev.idAwayTeam, strTeam: ev.strAwayTeam, strBadge: ev.strAwayTeamBadge || ev.strAwayBadge };

    const homeEl = $('.team--home', node);
    const awayEl = $('.team--away', node);
    $('.team__logo', homeEl).src = teamLogo(home);
    $('.team__logo', homeEl).alt = teamName(home);
    $('.team__name', homeEl).textContent = teamName(home);
    $('.team__logo', awayEl).src = teamLogo(away);
    $('.team__logo', awayEl).alt = teamName(away);
    $('.team__name', awayEl).textContent = teamName(away);

    if (kind === 'scheduled') {
        $('.score__home', node).textContent = '–';
        $('.score__away', node).textContent = '–';
    } else {
        $('.score__home', node).textContent = ev.intHomeScore ?? '0';
        $('.score__away', node).textContent = ev.intAwayScore ?? '0';
    }

    const iso = eventDate(ev);
    const when = $('.card__when', node);
    if (kind === 'scheduled')      when.textContent = iso ? `${fmtDayLabel(iso)} · ${fmtTime(iso)}` : '—';
    else if (kind === 'live')      when.textContent = iso ? fmtTime(iso) : '';
    else                           when.textContent = iso ? fmtDate(iso) : '';

    const venue = ev.strVenue ? `${ev.strVenue}${ev.strCity ? ' · ' + ev.strCity : ''}` : '';
    $('.card__venue', node).textContent = venue;
    $('.card__round', node).textContent = ev.intRound ? `Fecha ${ev.intRound}` : (ev.strRound || '');
    return node;
}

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
function updateHeader(n) {
    const labels = { all: 'Partidos', live: 'En vivo', results: 'Resultados', upcoming: 'Próximos partidos' };
    els.resultsTitle.textContent = labels[state.view] || 'Partidos';
    els.resultsCount.textContent = n ? `${n} partido${n === 1 ? '' : 's'}` : '';
}

function renderChips() {
    const chips = [];
    const lg = LEAGUES.find(l => l.id === Number(state.league));
    if (lg) chips.push({ key: 'league', label: lg.short });
    if (state.season) chips.push({ key: 'season', label: `Temporada ${state.season}` });
    if (state.team) {
        const opt = els.teamSelect.querySelector(`option[value="${state.team}"]`);
        chips.push({ key: 'team', label: opt ? opt.textContent : 'Equipo' });
    }
    if (state.date) chips.push({ key: 'date', label: fmtDate(state.date) });

    els.chips.innerHTML = chips.map(c => {
        const closeBtn = (c.key === 'team' || c.key === 'date')
            ? `<button type="button" data-clear="${c.key}" aria-label="Quitar filtro">×</button>` : '';
        return `<span class="chip">${escapeHtml(c.label)}${closeBtn}</span>`;
    }).join('');
}

async function refreshLiveStrip() {
    try {
        const data = await api('livescore-league', { league: state.league });
        const live = (data.events || []).filter(e => statusKind(e) === 'live');
        if (!live.length) { els.liveStrip.hidden = true; return; }
        els.liveStrip.hidden = false;
        const html = live.map(e => {
            const home = escapeHtml(shortName(e.strHomeTeam));
            const away = escapeHtml(shortName(e.strAwayTeam));
            const homeBadge = escapeHtml(e.strHomeTeamBadge || transparentPx);
            const awayBadge = escapeHtml(e.strAwayTeamBadge || transparentPx);
            const score = `${e.intHomeScore ?? 0}–${e.intAwayScore ?? 0}`;
            const min = escapeHtml(e.strProgress || e.strStatus || 'LIVE');
            return `<span class="live-pill" title="${escapeHtml(e.strHomeTeam)} vs ${escapeHtml(e.strAwayTeam)}">
                <img src="${homeBadge}" alt="">
                <span>${home}</span>
                <span class="live-pill__score">${score}</span>
                <span>${away}</span>
                <img src="${awayBadge}" alt="">
                <span class="live-pill__min">${min}</span>
            </span>`;
        }).join('');
        els.liveStripList.innerHTML = html;
    } catch {
        els.liveStrip.hidden = true;
    }
}

function setActiveTab(view) {
    els.tabs.forEach(t => t.classList.toggle('is-active', t.dataset.view === view));
}

function bind() {
    els.leagueSelect.addEventListener('change', async e => {
        state.league = Number(e.target.value);
        state.team = '';
        state.season = '';
        persistState();
        await fillSeasons();
        renderChips();
        await fillTeams();
        await loadFixtures();
        refreshLiveStrip();
    });
    els.seasonSelect.addEventListener('change', e => {
        state.season = e.target.value;
        persistState(); renderChips(); loadFixtures();
    });
    els.teamSelect.addEventListener('change', e => {
        state.team = e.target.value;
        persistState(); renderChips(); loadFixtures();
    });
    els.dateInput.addEventListener('change', e => {
        state.date = e.target.value;
        persistState(); renderChips(); loadFixtures();
    });
    els.resetBtn.addEventListener('click', () => {
        state.team = '';
        state.date = '';
        state.view = 'all';
        els.teamSelect.value = '';
        els.dateInput.value = '';
        setActiveTab('all');
        persistState(); renderChips(); loadFixtures();
    });
    els.chips.addEventListener('click', ev => {
        const btn = ev.target.closest('button[data-clear]');
        if (!btn) return;
        const k = btn.dataset.clear;
        if (k === 'team') { state.team = ''; els.teamSelect.value = ''; }
        if (k === 'date') { state.date = ''; els.dateInput.value = ''; }
        persistState(); renderChips(); loadFixtures();
    });
    els.tabs.forEach(t => t.addEventListener('click', () => {
        state.view = t.dataset.view;
        setActiveTab(state.view);
        persistState(); loadFixtures();
    }));
}

async function init() {
    fillLeagues();
    if (state.date) els.dateInput.value = state.date;
    setActiveTab(state.view);
    bind();
    await fillSeasons();
    await fillTeams();
    renderChips();
    await loadFixtures();
    refreshLiveStrip();

    setInterval(() => {
        if (state.view === 'live' || hasLiveOnScreen()) loadFixtures();
        refreshLiveStrip();
    }, 60_000);
}
function hasLiveOnScreen() { return !!els.fixtures.querySelector('.card.is-live'); }

document.addEventListener('DOMContentLoaded', init);
