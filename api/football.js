// =============================================================
// Vercel Serverless Function — proxy a API-Football v3
// (api-sports.io)
// =============================================================
//
// Variables de entorno:
//   API_FOOTBALL_KEY  → tu key de api-sports.io / api-football.com
//
// Endpoint genérico:
//   /api/football?op=<op>&...params
//
// Operaciones:
//   list-leagues                 → /leagues (filtrado a las permitidas)
//   list-teams                   → /teams?league&season
//   schedule-league              → /fixtures?league&season
//   schedule-team                → /fixtures?team&season
//   fixtures-by-date             → /fixtures?date[&league&season]
//   live                         → /fixtures?live=all[&league]
//   standings                    → /standings?league&season
//
// Devuelve { response, paging, results, errors, _meta: { remaining, limit } }
// =============================================================

const KEY = process.env.API_FOOTBALL_KEY || '';
const API_BASE = 'https://v3.football.api-sports.io';

const ALLOWED_OPS = new Set([
    'list-leagues', 'list-teams', 'lookup-team',
    'schedule-league', 'schedule-team',
    'fixtures-by-date', 'live',
    'standings',
]);

// 128=Liga Profesional, 130=Copa Argentina, 13=Libertadores, 11=Sudamericana, 1=World Cup
const ALLOWED_LEAGUES = new Set(['128', '130', '13', '11', '1']);

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

    if (!KEY) {
        return res.status(500).json({
            error: 'API_FOOTBALL_KEY no configurada. Definila en Vercel → Settings → Environment Variables (o .env.local en dev).',
        });
    }

    const { op, league, team, season, date } = req.query || {};
    if (!op || !ALLOWED_OPS.has(op)) {
        return res.status(400).json({ error: 'op inválida o ausente. Permitidas: ' + [...ALLOWED_OPS].join(', ') });
    }
    if (league && !ALLOWED_LEAGUES.has(String(league))) {
        return res.status(400).json({ error: 'liga no permitida: ' + league });
    }

    let upstreamUrl, cacheKind;
    try {
        ({ upstreamUrl, cacheKind } = build(op, { league, team, season, date }));
    } catch (e) {
        return res.status(400).json({ error: e.message });
    }

    try {
        const upstream = await fetch(upstreamUrl, {
            headers: { 'x-apisports-key': KEY, 'Accept': 'application/json' },
        });
        const text = await upstream.text();
        let json;
        try { json = JSON.parse(text); } catch { json = { raw: text }; }

        // Adjuntar metadata de quota desde headers del upstream
        const meta = {
            remaining: upstream.headers.get('x-ratelimit-requests-remaining'),
            limit: upstream.headers.get('x-ratelimit-requests-limit'),
            second_remaining: upstream.headers.get('X-RateLimit-Remaining'),
        };
        if (json && typeof json === 'object') json._meta = meta;

        const sMaxAge = cacheKind === 'live' ? 30
            : cacheKind === 'today' ? 60
            : cacheKind === 'fixtures' ? 600   // schedule completo: 10min en CDN
            : 86400;                            // listados estáticos: 24h
        res.setHeader('Cache-Control', `s-maxage=${sMaxAge}, stale-while-revalidate=${sMaxAge * 2}`);
        res.setHeader('Content-Type', 'application/json');
        return res.status(upstream.status).json(json);
    } catch (e) {
        return res.status(502).json({ error: 'Upstream error', detail: e.message });
    }
}

function build(op, p) {
    switch (op) {
        case 'list-leagues': {
            return { upstreamUrl: `${API_BASE}/leagues`, cacheKind: 'static' };
        }
        case 'list-teams': {
            need(p.league, 'league'); need(p.season, 'season');
            return { upstreamUrl: `${API_BASE}/teams?league=${p.league}&season=${p.season}`, cacheKind: 'static' };
        }
        case 'lookup-team': {
            need(p.team, 'team');
            return { upstreamUrl: `${API_BASE}/teams?id=${p.team}`, cacheKind: 'static' };
        }
        case 'schedule-league': {
            need(p.league, 'league'); need(p.season, 'season');
            return { upstreamUrl: `${API_BASE}/fixtures?league=${p.league}&season=${p.season}`, cacheKind: 'fixtures' };
        }
        case 'schedule-team': {
            need(p.team, 'team'); need(p.season, 'season');
            return { upstreamUrl: `${API_BASE}/fixtures?team=${p.team}&season=${p.season}`, cacheKind: 'fixtures' };
        }
        case 'fixtures-by-date': {
            need(p.date, 'date');
            const qs = new URLSearchParams({ date: p.date });
            if (p.league)  qs.set('league', p.league);
            if (p.season)  qs.set('season', p.season);
            return { upstreamUrl: `${API_BASE}/fixtures?${qs}`, cacheKind: 'today' };
        }
        case 'live': {
            const qs = new URLSearchParams({ live: 'all' });
            if (p.league) qs.set('league', p.league);
            return { upstreamUrl: `${API_BASE}/fixtures?${qs}`, cacheKind: 'live' };
        }
        case 'standings': {
            need(p.league, 'league'); need(p.season, 'season');
            return { upstreamUrl: `${API_BASE}/standings?league=${p.league}&season=${p.season}`, cacheKind: 'static' };
        }
        default: throw new Error('op no soportada: ' + op);
    }
}

function need(v, name) { if (!v) throw new Error('Falta el parámetro ' + name); }
