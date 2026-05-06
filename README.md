# ⚽ Fútbol Argentino — Resultados & Fixture

Sitio web para los hinchas del fútbol argentino con landing de íconos y fixture por liga. Muestra resultados, partidos en vivo y próximos encuentros.

Stack mínimo, listo para Vercel:

- HTML + CSS + JS vanilla (ES Modules) — sin build step.
- **Función serverless** en `/api/football` que actúa como proxy a [API-Football v3](https://www.api-football.com/documentation-v3) y mantiene la API key oculta.
- **Caché agresivo en `localStorage`**: una vez que entrás a una liga, los partidos se guardan localmente y solo se refrescan los del día (1 request por visita).

---

## 🎯 Cómo está pensado el flujo

1. **Landing**: 5 cards grandes (Mundial 2026 destacado + las 4 ligas argentinas).
2. **Click en una liga** → se baja el fixture completo de la temporada (1 request) y se cachea en localStorage.
3. **Visita siguiente** a la misma liga → instantáneo desde caché. En background se refresca solo el día de hoy (1 request).
4. **Tab "En vivo"** → polling cada 60s mientras hay partidos en vivo.
5. **Botón "↻ Refrescar"** en la liga → fuerza re-bajar el schedule completo (consumiendo 1 request).

Con esto, una visita típica = 0–2 requests. La cuota free de 100/día alcanza para todo el mes si no estás todo el día abriendo el sitio.

---

## 🏆 Ligas incluidas (IDs API-Football)

| Liga | id |
|---|---|
| Mundial 2026 | 1 |
| Liga Profesional Argentina | 128 |
| Copa Argentina | 130 |
| Copa Libertadores | 13 |
| Copa Sudamericana | 11 |

Para sumar más, editá `LEAGUES` en `app.js` y `ALLOWED_LEAGUES` en `api/football.js`.

---

## 🚀 Deploy en Vercel

1. Conseguí tu API key en <https://dashboard.api-football.com/>.
2. Subí esta carpeta a un repo de GitHub.
3. En [vercel.com](https://vercel.com) → **New Project** → importá el repo.
4. En **Settings → Environment Variables** agregá:

   | Name | Value |
   |---|---|
   | `API_FOOTBALL_KEY` | _tu API key_ |

5. **Deploy**. Listo.

---

## 🧑‍💻 Dev local

```bash
npm i -g vercel
cp .env.example .env.local
# editá .env.local con tu key
vercel dev
```

Abrí http://localhost:3000.

---

## 📡 Endpoints proxy (`/api/football`)

| op | Params | Descripción |
|---|---|---|
| `list-leagues` | — | Catálogo de ligas |
| `list-teams` | `league`, `season` | Equipos de una liga |
| `schedule-league` | `league`, `season` | Fixture completo de la temporada |
| `schedule-team` | `team`, `season` | Fixture de un equipo |
| `fixtures-by-date` | `date`[, `league`, `season`] | Partidos de una fecha |
| `live` | [`league`] | Partidos en vivo |
| `standings` | `league`, `season` | Tabla de posiciones |
| `lookup-team` | `team` | Detalle de un equipo |

El proxy:
- Mantiene la API key oculta (`x-apisports-key` se setea en el server).
- Hace cache CDN: 30s para live, 60s para today, 10min para schedules, 24h para listados estáticos.
- Adjunta a la respuesta `_meta: { remaining, limit }` para que el cliente muestre la cuota restante.

---

## 🗂️ Estructura

```
.
├── index.html          # markup (landing + league view)
├── styles.css          # estilos (dark, responsive)
├── app.js              # routing por hash + cache localStorage
├── api/
│   └── football.js     # proxy serverless a API-Football v3
├── vercel.json         # headers de seguridad + cache
├── package.json
├── .env.example
└── README.md
```

---

## 🔐 Seguridad

- La API key **nunca** llega al cliente.
- Allowlist de `op` y de ligas en el proxy (anti-abuso de tu cuota).
- Headers `X-Frame-Options`, `nosniff`, `Permissions-Policy` configurados en `vercel.json`.

---

## ✨ Features

- Landing con íconos grandes, Mundial 2026 destacado.
- Filtros por **equipo** y **fecha** dentro de cada liga.
- Tabs **Todos / En vivo / Resultados / Próximos**.
- Tira "en vivo ahora" con marcador y minuto.
- Tarjeta de partido con escudos, marcador, estado, estadio y jornada.
- Auto-refresh de marcadores SOLO cuando hay partidos en vivo.
- Persistencia completa del fixture en `localStorage` (historial offline).
- Indicador de cuota restante en el header.
- 100% responsive, accesible (`prefers-reduced-motion`, focus visible, aria-labels).
