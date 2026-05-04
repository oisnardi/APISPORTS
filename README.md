# ⚽ Fútbol Argentino — Resultados & Fixture

Sitio web para los hinchas del fútbol argentino. Muestra resultados, partidos en vivo y próximos encuentros con filtros por **liga**, **temporada**, **equipo** y **fecha**.

Stack mínimo, listo para Vercel:

- HTML + CSS + JavaScript vanilla (ES Modules) — sin build step.
- **Función serverless** en `/api/football` que actúa como proxy a [TheSportsDB](https://www.thesportsdb.com/documentation) y mantiene la API key oculta.
- Soporta **v2** (premium) y **v1** (free) — se cambia con una env var.

---

## ⚠️ V2 vs V1

> Según la doc oficial de TheSportsDB, **V2 es solo para suscriptores Premium ($9/mes)**.
>
> Si tu cuenta es **free**, las llamadas a v2 te van a devolver 401/403. En ese caso poné `THESPORTSDB_VER=v1` y `THESPORTSDB_KEY=123` (la free pública) o tu key personal.

| | v1 | v2 |
|---|---|---|
| Auth | key en URL | header `X-API-KEY` |
| Acceso | free + premium | sólo premium |
| Rate limit | 30/min free, 100/min premium | 100/min premium |

---

## 🏆 Ligas incluidas (IDs de TheSportsDB)

| Liga | idLeague |
|---|---|
| Liga Profesional Argentina | 4406 |
| Copa Argentina | 4684 |
| CONMEBOL Libertadores | 4480 |
| CONMEBOL Sudamericana | 4481 |

> Si querés sumar más, editá `LEAGUES` en `app.js` y `ALLOWED_LEAGUES` en `api/football.js`.

---

## 🚀 Deploy en Vercel (1 minuto)

1. Conseguí tu API key:
   - **Premium**: <https://www.thesportsdb.com/> → upgrade → tu key aparece en el perfil.
   - **Free**: usá `123` (válida sólo para v1).
2. Subí esta carpeta a un repo de GitHub.
3. En [vercel.com](https://vercel.com) → **New Project** → importá el repo.
4. En **Settings → Environment Variables** agregá:

   | Name | Value |
   |---|---|
   | `THESPORTSDB_KEY` | _tu API key_ (o `123` para v1) |
   | `THESPORTSDB_VER` | `v2` (premium) o `v1` (free) |

5. **Deploy**. Listo.

---

## 🧑‍💻 Desarrollo local

```bash
npm i -g vercel
cp .env.example .env.local
# editá .env.local
vercel dev
```

Abrí http://localhost:3000.

---

## 🗂️ Estructura

```
.
├── index.html          # markup
├── styles.css          # estilos (dark, responsive)
├── app.js              # lógica del cliente
├── api/
│   └── football.js     # proxy serverless (v1 + v2)
├── vercel.json         # headers de seguridad + cache
├── package.json
├── .env.example
└── README.md
```

---

## 📡 Endpoints proxy (`/api/football`)

Todas las llamadas pasan por la misma función con el parámetro `op`:

| op | Params | Descripción |
|---|---|---|
| `list-teams` | `league` | Equipos de una liga |
| `list-seasons` | `league` | Temporadas disponibles |
| `schedule-league` | `league`, `season` | Fixture completo de la temporada |
| `schedule-team` | `team` | Fixture completo de un equipo |
| `next-league` | `league` | Próximos 10 partidos de la liga |
| `previous-league` | `league` | Últimos 10 partidos de la liga |
| `livescore-league` | `league` | Partidos en vivo de la liga |
| `lookup-event` | `event` | Detalle de un partido |

El proxy normaliza la respuesta a `{ events: [], teams: [], seasons: [] }` para que el cliente no tenga que adivinar el nombre de la clave entre v1/v2.

---

## 🔐 Seguridad

- La API key **nunca** llega al cliente: vive sólo como variable de entorno en Vercel.
- El proxy filtra `op` y `league` con allowlists para evitar abuso de tu cuota.
- Cache CDN: 30s para livescores, 60s para fixtures, 10min para listados estáticos.

---

## ✨ Features

- Filtro combinado por **liga**, **temporada**, **equipo** y **fecha** calendario.
- Tabs **Todos / En vivo / Resultados / Próximos**.
- Tira "en vivo ahora" con marcador y minuto.
- Tarjeta de partido con escudos, marcador, estado, estadio y fecha/jornada.
- Auto-refresh de marcadores en vivo cada 60s.
- Persistencia de filtros en `localStorage`.
- 100% responsive (mobile-first).
- Accesible (focus visible, aria-labels, `prefers-reduced-motion`).

---

## 📝 Notas sobre TheSportsDB

- El **filtro por fecha** se hace en el cliente: v2 no expone un endpoint "events by date" para deportes, así que cacheamos el schedule de la temporada y filtramos en JS.
- Las **temporadas** vienen como strings (`"2024"` o `"2023-2024"` según la liga). Las cargamos dinámicamente con `list-seasons`.
- Algunas ligas argentinas usan año calendario, otras formato cruzado. La app se autoadapta.
