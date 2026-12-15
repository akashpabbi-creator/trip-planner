// Minimal MCP server over Streamable HTTP (stateless, JSON responses): initialize, ping, tools/list, tools/call.
import { TOOLS as BASE } from "./tools.js";
import { CONTROL } from "./control.js";
import { IMPORT } from "./import.js";
import { BACKUPS } from "./backups.js";
import { LEDGER_TOOLS } from "./ledger.js";
import { SETTINGS } from "./settings.js";
import { session, SignInExpired, NotAiUser } from "./session.js";
import { VIEWS, TOOL_CARDS, APP_TOOLS } from "./ui/cards.js";
import { cardHtml, csp, RESOURCE_MIME } from "./ui/shell.js";

// Tools that show a card carry _meta.ui.resourceUri; app-only helpers are marked so hosts hide them from the model.
const cardMeta = (t) => (TOOL_CARDS[t.name] ? { ui: { resourceUri: TOOL_CARDS[t.name].uri } } : undefined);
const TOOLS = [
  ...[...BASE, ...CONTROL, ...BACKUPS, ...LEDGER_TOOLS, ...SETTINGS, ...IMPORT].map((t) => (cardMeta(t) ? { ...t, _meta: { ...t._meta, ...cardMeta(t) } } : t)),
  ...APP_TOOLS.map((t) => ({ annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, ...t, description: "Card button action, not for direct use. " + t.description, _meta: { ui: { visibility: ["app"] } } })),
];
const byName = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS = [
  "Akash and Sanj's shared trip planner. Tools read the live plan; the signed-in account can only see trips it is a member of.",
  "Rules: they are vegetarian (any restaurant is fine if it has vegetarian, vegan or egg options). Never fill empty days unless asked. Things shared from screenshots, links and chats are saved with save_ideas, which puts them in Ideas (never on a day); keep any tip such as 'book 2 days ahead', 'go early' or 'closed Mondays' on the idea.",
  "Changes the user asks for (plan_day, move_item, update_item, update_day, bookings, Kit and so on) apply at once and are logged with an Undo; say what you changed and offer undo_change. Every change tool returns `warnings` (vegetarian options, rest block, too many sights): always pass them on, never hide them. Run check_plan after a big edit. Do not fill or rebuild days the user didn't ask for, and don't delete when moving to Ideas will do.",
  "Building a plan: when the user asks you to plan or fill days, first look the places up yourself (Google Maps / Search): check opening days and hours, vegetarian, vegan or egg options for every restaurant, and get each place's exact name, lat/lng and a Google Maps link. Set how they get between stops (walk, transit, bus, train, car, rental, taxi, bike, ferry, flight) on each stop's travel. Then call import_plan ONCE with the whole plan; it skips places already in the trip and gives one Undo. Use apply_changes to run several edits as one change, and set_travel to change one leg.",
  "After import_plan or apply_changes, tell the user every warning and every unpinned stop. Never fill days they didn't ask for, and shared links, screenshots and captions still go to Ideas with save_ideas, not onto days.",
  "Backups: for weather-sensitive or must-book stops offer an indoor or nearby backup, and a backup lunch spot (add_backup, or `backups` on a stop in import_plan; add_backup_day or `backupDays` for a whole plan-B day). Backups never count as Ideas or on the timeline. If it rains or a place is closed, suggest swap_backup or swap_day and wait for the user's yes: never swap unasked. get_day shows each stop's backups and get_trip lists the backup days.",
  "Reading booking emails: for each booking save it (add_booking, with itemId when it is for a stop), attach its confirmation link (attach_document, a link only: files can't be sent through this connector), add the expense in the currency actually paid (add_expense; the app converts to INR at that date's rate; paidWith \"points\" for points bookings), and clear To book (attaching does it; mark_to_book with clear true otherwise). Use mark_to_book with a deadline and note for stops that need booking ahead. get_trip shows the budget, the To book list, open to-dos and every document.",
  "New trips and settings: create_trip starts a trip (check list_trips first; it is empty until asked), set_preferences changes pace, getting around, day start/end and the food and style notes, suggest_covers + set_cover choose a cover photo (say where it came from; prefer freely licensed ones), list_members and invite_link (owner only) cover people, set_drive_folder links the trip's Drive folder. get_trip shows the weather now and each day's weather (a ~ or kind typical means last year's dates, not a forecast); get_day gives each stop's Google Maps Directions link in its leg's mode and \"startInGoogleMaps\" for the whole day. Tell the user which weather is a forecast and which is typical.",
  "Only a restaurant confirmed to have no vegetarian, vegan or egg options is a warning; an unchecked one is not, but check the menu when you can.",
  "Pick the trip by name or destination; if unsure, call list_trips and ask.",
].join(" ");

const rpc = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcErr = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
const text = (v) => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 1) }] });

// Card-linked tools also return structuredContent (what the card draws). The text content is exactly what it always was,
// so Gemini and any text-only client see no difference.
async function withCard(name, args, result, c, env) {
  const card = TOOL_CARDS[name];
  const out = text(result);
  if (!card || result === null || typeof result !== "object") return out;
  const plain = Array.isArray(result) ? { items: result } : result;
  try { out.structuredContent = card.structure ? await card.structure(plain, args, c, env) : plain; } catch (e) { console.error("card data failed", name, e?.message || e); }
  return out;
}

async function callTool(params, env, props) {
  const tool = byName[params?.name];
  if (!tool) return { ...text(`Unknown tool "${params?.name}".`), isError: true };
  try {
    const s = await session(env, props.refreshToken, props.client);
    const args = params.arguments || {};
    return await withCard(tool.name, args, await tool.run(args, s), s, env);
  } catch (e) {
    if (e instanceof SignInExpired) return { ...text("The sign-in for this connector has expired. Remove the Trips connector and add it again to sign in."), isError: true };
    if (e instanceof NotAiUser) return { ...text("This account isn't enabled for Claude and Gemini in the trip planner."), isError: true };
    if (e?.status === 403) return { ...text("The trip planner refused this (not a member of that trip, or the rules don't allow it). " + (e.detail || "")), isError: true };
    return { ...text(String(e?.message || e)), isError: true };
  }
}

const viewList = () => Object.entries(VIEWS).map(([uri, v]) => ({ uri, name: v.title, title: v.title, mimeType: RESOURCE_MIME }));

async function handle(msg, env, props, origin) {
  const { id, method, params } = msg || {};
  if (id === undefined) return null; // notification (e.g. notifications/initialized): nothing to answer
  switch (method) {
    case "initialize": {
      const v = VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0];
      return rpc(id, { protocolVersion: v, capabilities: { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false } }, serverInfo: { name: "trips", title: "Trip planner", version: "1.0.0" }, instructions: INSTRUCTIONS });
    }
    case "ping": return rpc(id, {});
    case "tools/list": return rpc(id, { tools: TOOLS.map(({ run, ...t }) => t) });
    case "resources/list": return rpc(id, { resources: viewList() });
    case "resources/templates/list": return rpc(id, { resourceTemplates: [] });
    case "resources/read": {
      const view = VIEWS[params?.uri];
      if (!view) return rpcErr(id, -32002, "Resource not found: " + params?.uri);
      return rpc(id, { contents: [{ uri: params.uri, mimeType: RESOURCE_MIME, text: cardHtml(view, origin), _meta: { ui: { csp: csp(origin), prefersBorder: false } } }] });
    }
    case "tools/call": return rpc(id, await callTool(params, env, props));
    default: return rpcErr(id, -32601, "Method not found: " + method);
  }
}

export async function handleMcp(request, env, props) {
  if (request.method === "DELETE") return new Response(null, { status: 200 });
  if (request.method !== "POST") return new Response("This endpoint speaks MCP over POST.", { status: 405, headers: { Allow: "POST, DELETE" } });
  let body;
  try { body = await request.json(); } catch { return Response.json(rpcErr(null, -32700, "Parse error"), { status: 400 }); }
  const msgs = Array.isArray(body) ? body : [body];
  const out = (await Promise.all(msgs.map((m) => handle(m, env, props, new URL(env.PUBLIC_URL || request.url).origin)))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? out : out[0]);
}
