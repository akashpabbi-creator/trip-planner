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
  "Akash and Sanj's shared trip planner; you only see trips the signed-in account belongs to. Start with list_trips, then get_trip / get_day before changing anything.",
  "Food: they are vegetarian; any restaurant is fine if it has vegetarian, vegan or egg options (flagged only when confirmed to have none).",
  "Planning: when asked to plan, look every place up in Google Maps / Search first: exact name, lat/lng, Maps link, opening days and hours, and veg options for restaurants. Set each leg's mode (walk, transit, bus, train, car, rental, taxi, bike, ferry, flight). Then call import_plan ONCE with pins, legs and backups (add_backup / `backups`; add_backup_day / `backupDays` for a plan-B day). Use apply_changes to batch edits as one Undo; set_travel changes one leg. Other tools: move_item, update_item, update_day, check_plan, undo_change.",
  "Backups never count as Ideas. If it rains or a place is closed, suggest swap_backup or swap_day and wait for a yes: never swap unasked.",
  "Bookings from email: add_booking (with itemId for a stop), attach_document (link only), add_expense in the currency paid (paidWith \"points\" for points), mark_to_book for stops needing booking ahead.",
  "Changes apply at once with an Undo; say what changed. Report EVERY warning and unpinned stop; never hide them. Never fill days that weren't asked for. Shared links, screenshots and tips ('book ahead', 'closed Mondays') go to Ideas via save_ideas, with the tip kept on the idea. Write closed days on a place as \"Closed Mondays\" (or \"Closed Mon, Tue\"): the app flags a stop on a closed day only from that wording.",
  "Also available: create_trip (check list_trips first), set_preferences, suggest_covers + set_cover (say where a photo came from), list_members, invite_link (owner only), set_drive_folder. Weather marked ~ or typical is last year's, not a forecast; get_day gives Google Maps directions per stop.",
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
  // One at a time, in order: a batch may hold several changes to the same trip, and they must not race each other.
  const origin = new URL(env.PUBLIC_URL || request.url).origin, out = [];
  for (const m of msgs) { const r = await handle(m, env, props, origin); if (r) out.push(r); }
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? out : out[0]);
}
