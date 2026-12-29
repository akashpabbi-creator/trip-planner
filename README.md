# Our Trip Planner

A free, private web app for planning a trip together. Both of you edit the same plan at the same time and see each other's changes instantly.

## What it does

- **Save inspiration from anywhere.** Paste a link (Instagram, Facebook, Google Maps, blogs, hotel sites). The app pulls the title, photo, description and, where it can, the location. On Android you can install the app and use **Share → Trips** straight from Instagram or Chrome.
- **Links land in Ideas first.** The app reads each shared link: the places it mentions (a caption listing five cafés becomes five stops), what kind of place each is, opening hours, prices, whether a restaurant is vegetarian, and the best time to go (sunrise, sunset, evening). Every place waits in Ideas until you move it to a day (tap Add to day, and the app suggests the day it fits best: near what is already planned, with room left, at the right time of day). With a Gemini key, advice in the post ("book 3 days ahead", "go before 8am", "cash only") is kept in the place's notes, booking advice becomes a to-do in the Kit, and general tips become a trip note. With a Gemini key, Gemini reads the page itself for better results. Whole-country trips (say, Italy) work too: the sample plan gives each of the top cities a block of days with "Staying in" set, and links land on the days in the matching city. If you would rather have links placed on days automatically, turn that on under Discover → Edit preferences.
- **Vegetarian check.** Every restaurant needs vegetarian, vegan or egg options; any cuisine is fine. Places with none, or not yet checked, are never dropped: Smart alerts you. Cards show 🥗 Veg options, ⚠️ No veg/egg options or ❓ unchecked options. Cuisine never excludes a place, and Gemini or Claude can check restaurants through the connector. The Smart tab alerts you to any planned restaurant with no veg/vegan/egg options (or unchecked) and offers a nearby swap.
- **Ideas → days.** Saved links land in *Ideas*. Drop them onto days, reorder with ↑/↓ (moving past the end of a day hops to the next day), set fixed times or let the app estimate them.
- **Grow or shrink the trip.** Go from 2 to 5 days (or back). Removing a day sends its stops back to Ideas, so nothing is lost.
- **Getting around.** Between every two stops you can record how you'll travel (walk, metro/bus/train, own car, rental car, taxi, ferry, flight), how long it takes and what it costs, with a one-tap Google Maps directions link.
- **Budget.** Expected budget vs. planned spend, planned cost by day, plus extra costs like flights home or visas. Expenses are added and removed by hand (amount, day, optional detail). No category breakdown and no who-owes-whom.
- **Live together.** Shows who's online, flashes cards the other person just changed, and every card says who added or edited it and when.
- **Changes log.** A timeline of every change with the time and who made it.
- **Plan check.** Warns about must-dos that aren't scheduled yet, days that run too late, impossible timings and going over budget.
- **Your preferences built in.** Each trip starts from your Trip Sheet preferences: vegetarian food (eggs fine), street food and markets plus one notable restaurant, a rest block every afternoon, and one splurge each in food, stay and experience. The pace is picked per destination: full days in big cities, slow days at beaches and hills. When a trip opens, its empty days are filled with a sample itinerary built from the travel guide around these rules, and stays and backup options go to Ideas. Edit the preferences under Discover; the Smart checks and Gemini follow them too.
- **Bot checks and articles.** Sites that answer link readers with a robot check are skipped and read another way. "Where to eat in…" style articles are read in full and each place heading becomes a stop.
- **Discover.** Opening a trip loads a cover photo and short description of the destination (Wikipedia), the weather for your dates (Open-Meteo: a forecast close to the trip, otherwise last year's weather on the same dates) and the travel guide's picks for sights, things to do, food, drinks and places to stay (Wikivoyage). Days stay empty until you or Gemini or Claude (through the connector) fill them.
- **Itinerary.** A clean day-by-day itinerary you can print, save as PDF or copy as text.
- **Map.** A Map tab shows every day's stops as numbered pins in that day's colour, joined by a line, with your Ideas as grey pins. Pick a day with the chips along the top, tap a pin to add it to a day or get directions, or switch to the list. Each day has a small Map button that opens the map on that day. Places without coordinates are listed so you can find them.
- **One heart.** Every card has a single heart (tap again to clear). Cards you both love get a "Both love it" badge, and Ideas can be filtered by kind or by both-loved. Older thumbs and comments stay in the data but have no buttons.
- **Bookings.** Kit → Bookings keeps flights, hotels, trains and tickets in one place with times, confirmation codes (tap to copy), addresses and cost. Paste a confirmation email and the details fill in (Gemini if you have a key, otherwise a built-in reader), then you confirm. Bookings show as a small strip on the right day, count in the budget, and a hotel can set "staying in" for its nights.
- **Today.** While the trip is on, the Plan tab opens at today's day and starts with a Today card: the stop you're on, the next one, when to leave, one-tap Directions, today's weather and bookings with their codes. It works offline from what the phone already has.
- **Kit checklist.** Shared packing and to-do lists with live tick boxes that show who ticked what. "Suggest items" adds rule-based ideas once (rain gear for wet days, sunscreen for hot ones, passport and insurance abroad, "download tickets" for bookings), and you can add your own.
- **Expenses.** Budget → Expenses logs what you actually pay (amount, currency, day, optional detail), converted to the trip currency with free exchange rates, with spent against planned against budget.
- **My Maps export.** The Itinerary tab gives you a `.kml` file for Google My Maps (a folder per day plus Ideas), next to Print and Copy as text. Each day also has a Route button that opens the whole day in Google Maps.
- **Easy on the phone.** A bottom bar (Plan, Map, Ideas, Kit, More), a small "Saved / Saving / Offline" indicator at the top, one-tap Directions on every stop and big enough buttons to hit with a thumb.

## Offline

- The app shell, the Firebase SDK and the fonts are cached by the service worker, so the app opens with no signal (after one online visit). Trips you've opened are kept on the phone.
- You can keep editing offline: changes show straight away, are queued, and sync when you're back online (the top indicator says "Offline / Saving / Saved"). If two people edit the same list offline, the last one to sync wins.
- Deleting a trip, the Claude link and link previews need a connection. On iPhone, add the app to the Home Screen and open it once online so it can cache itself.
- Updates: when a new version is deployed, an open app shows "New version ready · Refresh". Tap it to load the new code. (Maintainers: bump `CACHE` in `sw.js` on each release.)

## Link previews: what works

| Source | What you get |
|---|---|
| Websites, blogs, hotels, restaurants | Title, photo, description. Location when the site publishes it. |
| Google Maps links | Place name and location, read from the link itself. |
| Instagram public posts/reels | The full caption (read from Instagram's public embed page) and photo. A caption that lists several places becomes several stops. Private posts only save the link. |
| Facebook | Often blocked by Facebook. The link is always saved, and the app asks you to type a name and location. |

Previews use the free [Microlink](https://microlink.io) service (about 50 lookups a day per device), with a free fallback. If a preview fails the link is still saved.

## Friends, and AI only for one account

The planner is one app for everyone. Gemini and Claude are only for accounts listed in the `aiUsers` collection; everyone else gets the same planner with no Gemini or Claude buttons or text (the rule-based features stay: Fill empty days, travel guide, link reader, bookings email reader, map, budget, kit, ideas, votes).

- **Make an AI user.** In the Firebase console, Firestore → Start collection `aiUsers`, document id = the lowercase Google email, any field (for example `on: true`). The app never writes it, and no email is in the code.
- **Invite link.** Invite (top of a trip) → Invite link → Create. Share or copy it; anyone who opens it and signs in with Google joins the trip. Reset link makes a new one and the old one stops working. The owner can also Remove people; everyone else can Leave this trip. Invite by email still works.
- **iPhone.** In Safari (not yet on the Home Screen) the app shows a one-time tip to add it to the Home Screen and sign in in Safari first.
- **Rules.** Publish the new `firestore.rules` (they add `aiUsers`, `private`, `joins`, leaving a trip, joining by link, and close the old Claude link, and add `creators`: only approved people can start trips).
- **Demo mode.** Everyone is an AI user, unless the address has `?noai` or `localStorage["tripplanner-demo-noai"] = "1"`.

## Gemini and Claude

There is no AI inside the app. Gemini and Claude work through the Trips connector (`mcp/`, see Connector under Trip): they read the plan, add and move stops, and import whole plans, and every change they make shows in Recent changes with Undo.

## Trips connector (MCP) for Claude and Gemini

A small free Cloudflare Worker in `mcp/` that speaks MCP, so Claude and Gemini can read and change your trips from their own apps.

- **Sign-in.** The assistant registers itself (OAuth, dynamic client registration) and sends you to the Worker's consent page, then to `connect.html` on this site for Google sign-in. `connect.html` hands your Firebase refresh token to the Worker, which keeps it encrypted inside the OAuth grant. It only ever posts to the address in `mcp-config.js`.
- **Runs as you.** Every call turns that token into a short-lived Firebase ID token and calls the Firestore REST API with it, so `firestore.rules` still decide everything: only your trips, and only accounts with an `aiUsers` doc can connect (checked at sign-in and every few minutes after). No rules or console changes.
- **Read tools:** `whoami`, `list_trips`, `get_trip`, `get_day`, `search_items`, `recent_activity`.
- **Capture tools:** `save_ideas` (places from screenshots, links, chats: always to Ideas, never a day; duplicates by name skipped; tips kept on the idea, booking tips also become Kit to-dos), `add_trip_note`, `undo_change`. Each change writes an activity entry named after the app that made it ("Claude", "Gemini", from its OAuth registration).
- **Undo log.** Entries in the trip's existing `activity` collection carry `undo` (JSON list of inverse steps: `deleteItem`, `removeListed`) and `undone`; `mcp/src/undo.js` runs them. Later tools add steps to the same table.
- **Cards (MCP Apps).** Tools can show a live card in Claude: `mcp/src/ui/cards.js` registers views (`ui://trips/<name>`) and which tools open them; `shell.js` wraps a view with the app's `tokens.css` + `icons.svg` and the pinned MCP Apps client (served at `/ui/app.js`); `shell-client.txt` is the in-card runtime (`Trips.view`, Undo bar, Open in app, skeleton). Card tools add `structuredContent`; the text answer never changes. Render a card locally with `node tests/mcp-card-host.mjs card.html data.json outDir`.
- **Deploy:** `.github/workflows/mcp.yml` tests the Worker on every change and deploys it when the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets exist (it skips otherwise). One-time setup: `HANDOFF-connector.md` in the project files.
- **Tests:** `node tests/mcp-core.mjs` (Worker + emulators) and `node tests/mcp-connect.mjs` (real browser through the sign-in).

## Trip folder in Google Drive

Each trip can have a Drive folder (Kit tab, top). AI users pick it once with Google's folder picker: either an existing folder, or "Create Goa - December 2026 inside a folder I pick" (pick `Travel - Sanj_Akash`). The folder id and link are stored on the trip doc as `driveFolder` (not a secret; Drive's own sharing decides who can open it).

- **Permission.** Only the narrow `drive.file` scope, asked for (a Google sign-in popup for the same account) when a folder is set or when a screenshot is filed; it only sees folders you picked and files the app makes. The token lives in memory for about an hour. Needs the Drive API and Picker API on `our-trips-ab49a` and the scope on the consent screen (done 2026-10-23).
- **Connector.** `get_trip` returns `driveFolder` ({id, name, url}) so Claude files the Trip Sheet PDF there.
- **Test:** `node tests/drive.mjs`.

## Design system, deep links and checks

- **Shared look:** `tokens.css` holds the colours (light and dark), radii, type sizes and fonts as `--t-*` CSS variables only, and `icons.svg` is the line-icon sprite (24 viewBox, stroke `currentColor` 1.8, round caps). Both are standalone files, so the connector cards in `mcp/` import them too. Use an icon with `<svg class="i" aria-hidden="true"><use href="icons.svg#pin"/></svg>` (or `ic("pin")` from `icons.js`). Fonts: Space Grotesk for headings, Inter for text. `styles.css` maps its older variable names onto the tokens. No emoji in the interface.
- **Deep links:** `#trip=<tripId>&tab=<tabId>&day=<n>`. `tab` is a tab id (`plan`, `ideas`, `map`, `kit`, `discover`, `budget`, `itinerary`, `changes`, `trip`), `day` is 1-based and only used on `plan`. Unknown tabs and days outside the trip are ignored. Opened cold or in a running app, the trip lands there and the address settles to `#trip=<tripId>`. Example: `https://akashpabbi-creator.github.io/trip-planner/#trip=abc123&tab=plan&day=2`. Invite links stay `#join=<code>`.
- **Ideas and the + sheet (2026-11, `ideas.js`):** Ideas shows one quiet card per idea (photo, name, where it came from, tip and veg badges, one Add to day button); tapping a card opens its sheet with reactions, comments, Edit and Directions. A "New" mark and the tab badge show what the other person added since this device last left Ideas (kept in this browser only). "Book ahead" lists places whose notes say "book N days ahead", with the real date to book by once the place is on a day of a dated trip. Top picks (Gemini or Claude picks and the travel guide) moved here from Discover and open from the "Top picks" button or the Trip hub. On phones the + sheet puts the link field first and reads the clipboard when it opens (a link there fills the field; nothing is saved until Save). Your trips marks a trip "New from <name>" when the other person changed it since this device last closed it.
- **Navigation (2026-11):** phones have a bottom bar of Plan, Ideas, +, Map and Trip; the Trip tab (`trip-hub.js`) is the hub for Bookings, Packing and to-dos, Trip notes (all on `kit`), Budget, Smart suggestions, Discover, Preferences, Connect Claude and Connector (AI users), Activity and Itinerary. Those pages keep their tab ids and deep links and show a back link to the hub. Desktop keeps a side menu with every tab. The old top bar and hero are replaced by one slim header (back, title and dates, search, Ask, sync state when not Saved).
- **Things to check (`ask.js`):** the Trip hub row opens one full-page screen with the rule checks (veg, rest, pace) and a link to Activity. The in-app Ask, Gemini key, Plan with Gemini or Claude, paste and Fill empty days were removed on 2026-12-15; Gemini and Claude use the connector.
- **Checks on every pull request** (`.github/workflows/ui-tests.yml`): all UI tests (`node tests/run-ui.mjs 1/4`), `tests/feature-map.mjs` (every action in `tests/feature-map.json` must still be rendered and handled; retire one only by removing it there), `tests/sw-check.mjs` (every app file is in `SHELL`; `CACHE` must be bumped when app files change), and `tests/screens.mjs` (screenshots of every screen, phone and desktop, light and dark, uploaded as the `screens` artifact).
- `tests/_clock.mjs` starts the test browser's clock at a fixed date for tests that build trips around 2026-11-10.

## Free services used

Everything runs on free services with no keys: OpenStreetMap (map tiles and place search), OSRM (road routes for Stops along the way), Overpass (places near a route), Open-Meteo (weather), Wikipedia and Wikivoyage (destination and guide), Microlink (link previews), and Frankfurter with open.er-api.com as a fallback (exchange rates for the spending log). Leaflet (the map library) is loaded from unpkg. The only optional key is your own free Gemini key.

## Cost

Free. Firebase's free "Spark" plan (no card needed) gives 50,000 reads and 20,000 writes a day, far more than two people planning a trip will use. Hosting on GitHub Pages is free.

## Privacy

You sign in with Google. A trip is visible only to the email addresses on it; the database rules (`firestore.rules`) enforce this on Google's servers, so even someone with the link can't read it. The Firebase config in `config.js` is not a secret; it only identifies the project.

## Setup (one time, about 10 minutes)

A Claude desktop or Cowork session can do all of this for you: see `HANDOFF-desktop-session.md`. The manual steps are below.


### 1. Firebase (login + live database)
1. Go to <https://console.firebase.google.com>, click **Create a project**, name it (e.g. `our-trips`), turn Google Analytics off.
2. **Build → Authentication → Get started → Google → Enable**, pick your support email, Save.
3. **Build → Firestore Database → Create database**, pick a location near you, choose **production mode**.
4. In Firestore open the **Rules** tab, replace everything with the contents of `firestore.rules`, click **Publish**.
5. **Project settings (⚙️) → Your apps → Web (`</>`)**, register an app (no hosting), and copy the `firebaseConfig` values into `config.js`.

### 2. Hosting (GitHub Pages)
1. Put these files in a GitHub repository (e.g. `trip-planner`).
2. **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root → Save.**
3. Your app will be at `https://<your-github-username>.github.io/trip-planner/`.
4. Back in Firebase: **Authentication → Settings → Authorized domains → Add domain** → `<your-github-username>.github.io`.

### 3. Use it
1. Open the app, sign in with Google, create a trip.
2. Click **Invite** and add a Gmail address, or create an invite link and send it. They open the app (or the link), sign in, and the trip is there.
3. On phones, use the browser's **Add to Home screen**. On Android this also adds "Trips" to the share menu.

## Try it without setup

Leave `config.js` as is and open `index.html` through any local web server (`python3 -m http.server`). It runs in demo mode with data stored in that browser; open two tabs with different names to try joint editing.

## Files

- `index.html`, `styles.css`, `app.js`: the app
- `tokens.css`, `icons.svg`, `icons.js`: shared colours, type, icons
- `store.js`: Firebase and demo data layers
- `unfurl.js`: link previews
- `smart.js`: the Smart plan engine
- `map.js`: the Map tab
- `social.js`: the one heart, and the Ideas filter and sort
- `undo.js`: records what an AI change touched and powers the Undo bar
- `capture.js`: screenshots and shared images
- `bookings.js`, `kit.js`: bookings, price checks, Today, checklist, spending log and exports
- `changes.js`: the change ops engine, Recent changes and proposals
- `docs/claude-skill.md`: the skill file for Claude
- `discover.js`: destination photo, weather and travel guide picks
- `profile.js`: your travel preferences and the sample itinerary
- `linkinfo.js`: reads places, hours, prices and best times from shared links
- `firestore.rules`: privacy rules to paste into Firebase
- `manifest.webmanifest`, `sw.js`, `icons/`: installable app + share target
