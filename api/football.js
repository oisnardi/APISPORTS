// =============================================================
// Vercel Serverless Function — proxy a TheSportsDB
// =============================================================
// Soporta v1 (free) y v2 (premium, header X-API-KEY).
// Variables de entorno:
//   THESPORTSDB_KEY   → tu key (premium para v2; "123" sirve para v1)
//   THESPORTSDB_VER   → "v1" | "v2"  (default: v2)
// =============================================================

const VERSION = (process.env.THESPORTSDB_VER || 'v2').toLowerCase();
const KEY = process.env.THESPORTSDB_KEY || '';

const BASE_V1 = 'https://www.thesportsdb.com/api/v1/json';
const BASE_V2 = 'https://www.thesportsdb.com/api/v2/json';

const ALLOWED_OPS = new Set([
    'list-teams', 'list-seasons', 'list-players',
    'schedule-league', 'schedule-team',
    'next-league', 'previous-league',
    'next-team', 'previous-team',
    'livescore-league', 'livescore-sport',
    'lookup-event', 'lookup-league', 'lookup-team',
]);

const ALLOWED_LEAGUES = new Set([
    '4406', '4684', '4480', '4481', '4493',
]);

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

    if (!KEY) {
        return res.status(500).json({
            error: 'THESPORTSDB_KEY no configurada. Definila en Vercel → Settings → Environment Variables (o .env.local en dev). Para v1 podés usar "123".',
        });
    }

    const { op, league, team, season, event, sport } = req.query || {};
    if (!op || !ALLOWED_OPS.has(op)) {
        return res.status(400).json({ error: 'op inválida o ausente. Permitidas: ' + [...ALLOWED_OPS].join(', ') });
    }
    if (league && !ALLOWED_LEAGUES.has(String(league))) {
        return res.status(400).json({ error: 'liga no permitida: ' + league });
    }

    let upstreamUrl;
    let cacheKind = 'static';
    try {
        const built = (VERSION === 'v2')
            ? buildV2Url(op, { league, team, season, event, sport })
            : buildV1Url(op, { league, team, season, event, sport });
        upstreamUrl = built.upstreamUrl;
        cacheKind = built.cacheKind;
    } catch (e) {
        return res.status(400).json({ error: e.message });
    }

    const headers = { 'Accept': 'application/json' };
    if (VERSION === 'v2') headers['X-API-KEY'] = KEY;

    try {
        const upstream = await fetch(upstreamUrl, { headers });
        const text = await upstream.text();
        let json;
        try { json = JSON.parse(text); } catch { json = { raw: text }; }
        const normalized = normalize(json, op);

        const sMaxAge = cacheKind === 'live' ? 30
            : cacheKind === 'fixtures' ? 60
            : 600;
        res.setHeader('Cache-Control', `s-maxage=${sMaxAge}, stale-while-revalidate=${sMaxAge * 4}`);
        res.setHeader('Content-Type', 'application/json');
        return res.status(upstream.status).json(normalized);
    } catch (e) {
        return res.status(502).json({ error: 'Upstream error', detail: e.message });
    }
}

function buildV2Url(op, p) {
    const base = BASE_V2;
    switch (op) {
        case 'list-teams':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/list/teams/${p.league}`, cacheKind: 'static' };
        case 'list-seasons':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/list/seasons/${p.league}`, cacheKind: 'static' };
        case 'list-players':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/list/players/${p.team}`, cacheKind: 'static' };
        case 'schedule-league':
            need(p.league, 'league'); need(p.season, 'season');
            return { upstreamUrl: `${base}/schedule/league/${p.league}/${p.season}`, cacheKind: 'fixtures' };
        case 'schedule-team':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/schedule/full/team/${p.team}`, cacheKind: 'fixtures' };
        case 'next-league':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/schedule/next/league/${p.league}`, cacheKind: 'fixtures' };
        case 'previous-league':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/schedule/previous/league/${p.league}`, cacheKind: 'fixtures' };
        case 'next-team':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/schedule/next/team/${p.team}`, cacheKind: 'fixtures' };
        case 'previous-team':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/schedule/previous/team/${p.team}`, cacheKind: 'fixtures' };
        case 'livescore-league':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/livescore/${p.league}`, cacheKind: 'live' };
        case 'livescore-sport':
            return { upstreamUrl: `${base}/livescore/${p.sport || 'soccer'}`, cacheKind: 'live' };
        case 'lookup-event':
            need(p.event, 'event');
            return { upstreamUrl: `${base}/lookup/event/${p.event}`, cacheKind: 'fixtures' };
        case 'lookup-league':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/lookup/league/${p.league}`, cacheKind: 'static' };
        case 'lookup-team':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/lookup/team/${p.team}`, cacheKind: 'static' };
        default: throw new Error('op no soportada en v2: ' + op);
    }
}

function buildV1Url(op, p) {
    const base = `${BASE_V1}/${KEY}`;
    switch (op) {
        case 'list-teams':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/lookup_all_teams.php?id=${p.league}`, cacheKind: 'static' };
        case 'list-seasons':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/search_all_seasons.php?id=${p.league}`, cacheKind: 'static' };
        case 'schedule-league':
            need(p.league, 'league'); need(p.season, 'season');
            return { upstreamUrl: `${base}/eventsseason.php?id=${p.league}&s=${encodeURIComponent(p.season)}`, cacheKind: 'fixtures' };
        case 'schedule-team':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/eventslast.php?id=${p.team}`, cacheKind: 'fixtures' };
        case 'next-league':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/eventsnextleague.php?id=${p.league}`, cacheKind: 'fixtures' };
        case 'previous-league':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/eventspastleague.php?id=${p.league}`, cacheKind: 'fixtures' };
        case 'next-team':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/eventsnext.php?id=${p.team}`, cacheKind: 'fixtures' };
        case 'previous-team':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/eventslast.php?id=${p.team}`, cacheKind: 'fixtures' };
        case 'livescore-league':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/livescore.php?l=${p.league}`, cacheKind: 'live' };
        case 'livescore-sport':
            return { upstreamUrl: `${base}/livescore.php?s=${p.sport || 'Soccer'}`, cacheKind: 'live' };
        case 'lookup-event':
            need(p.event, 'event');
            return { upstreamUrl: `${base}/lookupevent.php?id=${p.event}`, cacheKind: 'fixtures' };
        case 'lookup-league':
            need(p.league, 'league');
            return { upstreamUrl: `${base}/lookupleague.php?id=${p.league}`, cacheKind: 'static' };
        case 'lookup-team':
            need(p.team, 'team');
            return { upstreamUrl: `${base}/lookupteam.php?id=${p.team}`, cacheKind: 'static' };
        default: throw new Error('op no soportada en v1: ' + op);
    }
}

function need(v, name) { if (!v) throw new Error('Falta el parámetro ' + name); }

function normalize(json, op) {
    if (!json || typeof json !== 'object') return { events: [], teams: [], seasons: [], raw: json };
    const pickList = (...keys) => {
        for (const k of keys) {
            const v = json[k];
            if (Array.isArray(v)) return v;
        }
        return [];
    };
    if (op === 'list-teams' || op === 'lookup-team') return { teams: pickList('teams', 'list', 'team') };
    if (op === 'list-seasons') return { seasons: pickList('seasons', 'list') };
    if (op === 'list-players') return { players: pickList('player', 'players', 'list') };
    if (op === 'lookup-league') return { leagues: pickList('leagues', 'league') };
    if (op === 'lookup-event') return { events: pickList('events', 'event', 'lookup') };
    if (op.startsWith('livescore')) return { events: pickList('livescore', 'events', 'live') };
    return { events: pickList('events', 'schedule', 'list') };
}
