# Escala IBBV (ajuda.meuibbv.com/escala)

Volunteer schedules for Igreja Batista Bíblica do Vale. The first team is **Escala de Cultos** (Abertura, Ensino, Som / Áudio, Recepção / Porteiro) for Sunday morning, Sunday night and Wednesday night.

Node.js (Express) + MariaDB. No build step: the front end is plain HTML/CSS/JS in `public/`.

## What it does

**Admin (you)**
- Board of the month, one column per week, a card per service.
- Drag a name from the team list onto a slot. Drop it on another name to swap the two. Drag it back to the team list to remove it. On a phone, hold the name for a moment, then drag, or just tap a slot to pick from a list.
- Slots that break a rule turn grey while dragging (someone who can't do that role, or is already in that service). Someone who marked "não posso" shows amber, and you get a confirm.
- **Gerar automaticamente** fills only the empty slots of upcoming services, keeping anything you placed by hand. It balances totals and roles and avoids the same role in back-to-back services.
- **WhatsApp**: the whole month as formatted text to copy or open in WhatsApp.
- **Imprimir**: a one-page A4 table.
- **Configurações**: people (name, WhatsApp number, which roles they can do, active, password status, **Redefinir senha**, **Avisar no WhatsApp**), roles, and the fixed weekly services.
- Activity feed: generated months, swap requests and accepted swaps.

**Each man**
- Minhas escalas: his upcoming slots, with **Pedir troca**.
- Trocas que você pode assumir: open requests he is eligible for (right role, not already serving that service, not marked unavailable). The first to tap **Assumir** takes the slot.
- Disponibilidade: tap the services he can't serve. The generator skips him there.
- Escala do mês: the whole month, read-only.

**Login:** each person picks his name from a list and types his password. Everyone starts with `1300` (the `DEFAULT_PASSWORD` setting). Each man can change his own by tapping his name at the top of the screen → Mudar senha. In Configurações → Pessoas the admin sees who still uses the starting password and can **Redefinir senha**, which puts it back to 1300 and logs him out everywhere. **Avisar no WhatsApp** opens a message with the site address and the starting password. Phones stay logged in until **Sair**. After 10 wrong passwords for the same name in 10 minutes, that name is blocked for a few minutes.

The admin does not use 1300: the admin password comes from `ADMIN_PASSWORD`.

Starting data: the four roles, the three weekly services, and Daniel, Calebe, Leandro, Hudson (all roles) and Ailton (Som / Áudio and Recepção / Porteiro only). Tables and starting data are created automatically on first start.

## Where it lives: ajuda.meuibbv.com/escala

ajuda.meuibbv.com is a Portuguese landing page with links to each tool (Escala, Propriedades, more later). This app is the Escala and runs under `/escala`. The path comes from the `BASE_PATH` environment variable, and every link, asset and API call follows it. Leave `BASE_PATH` empty and the app runs at the domain root instead.

Paths under `/escala`:
- `/escala/` app (admin board or the man's own page)
- `/escala/imprimir?m=2027-01` print view
- `/escala/api/*` data

### Option A: plug it into the existing Node/Express site

If the site at ajuda.meuibbv.com (landing page + property tracking) is an Express app, mount this as a router:

```js
process.env.BASE_PATH = '/escala';          // or set it in hPanel
const escala = require('./escala/server');   // this folder, copied in as ./escala
await escala.init();                         // creates tables + starting data
app.use('/escala', escala.router);
```

This repository mounts Escala at `/escala`. Run `npm ci` at the repository root to install both apps' dependencies.

For an integrated deployment, keep the existing `ESCALA_DB_HOST`, `ESCALA_DB_PORT`, `ESCALA_DB_NAME`, `ESCALA_DB_USER`, and `ESCALA_DB_PASSWORD` settings. Configure a separate `ESCALA_ADMIN_PASSWORD` for the first password-based deployment and use `ESCALA_ADMIN_NAME` for an optional new admin name. The migration adds a password column and a session table. It keeps existing people, assignments, and settings in place. Old personal links open the new sign-in screen.

### Option B: run it standalone

`node server.js` with `BASE_PATH=/escala` serves the app at `/escala/` and redirects `/` there. Use this when ajuda.meuibbv.com's landing page and property tracking are part of the same Node app you control, or for testing.

Note: on Hostinger, a Node.js app attached to a domain receives every request for that domain. If the property tracking site is PHP or WordPress, `/escala` can't be a separate Node app on the same domain; the landing page and property site would need to run inside the same Node app (Option A), or the escala goes on its own subdomain.

### Environment variables

- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`
- `ADMIN_PASSWORD` (`ESCALA_ADMIN_PASSWORD` in the integrated app): initializes the admin password for a new or migrated account. For a reset, set the corresponding `ADMIN_PASSWORD_RESET=1` or `ESCALA_ADMIN_PASSWORD_RESET=1` for one restart, then remove the reset flag.
- `DEFAULT_PASSWORD` (optional, default `1300`): starting password for everyone else
- `ADMIN_NAME` (optional, default "Pastor Mike")
- `BASE_PATH=/escala`

After deploying, open `https://ajuda.meuibbv.com/escala/`, select your name, and enter your configured admin password. In Configurações → Pessoas, save each man's WhatsApp number (country code + area code, digits only, like `5569999999999`) and tap **Avisar no WhatsApp**.

## Run locally

```bash
npm install
cp .env.example .env   # fill in a local MariaDB
npm start              # http://localhost:3000/escala/ with BASE_PATH=/escala
```

## Adding another team later

The data model already supports several teams (music, kids, cleaning). Each team has its own roles, weekly services and eligible people. A second team is a row in `teams`; the team switcher appears in the header once there is more than one. A screen for creating teams is not built yet.

## Files

- `server.js`: API and pages
- `db.js`: connection, tables, starting data, passwords, admin account
- `generator.js`: balanced auto-fill
- `public/`: the app (index.html, app.css, app.js, icon, manifest)
