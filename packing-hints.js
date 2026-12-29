// Packing hints: one-tap additions for the Packing list, worked out from what the trip already knows.
// Weather comes from the saved forecast (trip.weather.days: min, max, rain mm, rainPct); the plug type from the country of each day.
// Pure functions: hints(trip, countryCodes, have) -> [{ id, text, why }]. Nothing is added until the person taps it.

// Plug types and mains voltage by country (ISO code). Home is India (types C, D, M at 230 V), so India is left out.
const PLUGS = {
  US: ["A, B", 120], CA: ["A, B", 120], MX: ["A, B", 127], CU: ["A, B, C, L", 110], CO: ["A, B", 110], PE: ["A, B, C", 220], BR: ["C, N", 127], AR: ["C, I", 220], CL: ["C, L", 220],
  GB: ["G", 230], IE: ["G", 230], FR: ["C, E", 230], DE: ["C, F", 230], IT: ["C, F, L", 230], ES: ["C, F", 230], PT: ["C, F", 230], NL: ["C, F", 230], BE: ["C, E", 230],
  CH: ["C, J", 230], AT: ["C, F", 230], GR: ["C, F", 230], CZ: ["C, E", 230], PL: ["C, E", 230], HU: ["C, F", 230], SE: ["C, F", 230], NO: ["C, F", 230], DK: ["C, E, F, K", 230],
  FI: ["C, F", 230], IS: ["C, F", 230], HR: ["C, F", 230], TR: ["C, F", 230], RU: ["C, F", 230], MT: ["G", 230], CY: ["G", 240],
  JP: ["A, B", 100], CN: ["A, C, I", 220], HK: ["G", 220], TW: ["A, B", 110], KR: ["C, F", 220], TH: ["A, B, C, F, O", 220], VN: ["A, C, D", 220], KH: ["A, C, G", 230], LA: ["A, B, C, E, F", 230],
  SG: ["G", 230], MY: ["G", 240], ID: ["C, F", 230], PH: ["A, B, C", 220], LK: ["D, G, M", 230], NP: ["C, D, M", 230], BT: ["C, D, G", 230], MV: ["D, G, J, K, L", 230], BD: ["A, C, D, G, K", 220],
  AE: ["G", 230], QA: ["D, G", 240], SA: ["G", 230], OM: ["G", 240], IL: ["C, H", 230], JO: ["B, C, D, F, G, J", 230],
  EG: ["C, F", 220], MA: ["C, E", 220], ZA: ["C, D, M, N", 230], KE: ["G", 240], TZ: ["D, G", 230], AU: ["I", 230], NZ: ["I", 230], FJ: ["I", 240],
};
const LOW_VOLT = (v) => v < 200;

const region = (cc) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(cc) || cc; } catch { return cc; } };
const plural = (n, a, b) => `${n} ${n === 1 ? a : b || a + "s"}`;

export function plugHints(codes) {
  const out = [];
  for (const cc of [...new Set((codes || []).map((c) => String(c || "").toUpperCase()))]) {
    const p = PLUGS[cc];
    if (!p) continue;
    const [types, volts] = p;
    const ts = types.split(", ");
    if (ts.every((t) => "CDM".includes(t))) continue; // Indian plugs (C, D, M) fit there
    const maybe = ts.some((t) => t === "D" || t === "M");
    const one = types.indexOf(",") < 0;
    out.push({
      id: "plug-" + cc,
      text: `Travel adapter for ${region(cc)} (type ${types.replace(/, (?!.*,)/, " or ")})`,
      why: `${region(cc)} uses plug type${one ? "" : "s"} ${types} at ${volts} V.${maybe ? " Your Indian plugs may fit some sockets." : ""}${LOW_VOLT(volts) ? " Check that your chargers say 100-240 V." : ""}`,
    });
  }
  return out;
}

export function weatherHints(days) {
  days = (days || []).filter((d) => d && Number.isFinite(d.min) && Number.isFinite(d.max));
  if (!days.length) return [];
  const out = [];
  const rainy = (days || []).filter((d) => (d.rainPct ?? 0) >= 50 || (d.rain ?? 0) >= 5).length;
  if (rainy) out.push({ id: "rain", text: "Rain jacket or umbrella", why: `Rain likely on ${rainy} of ${plural(days.length, "day")}` });
  const lo = Math.min(...days.map((d) => d.min)), hi = Math.max(...days.map((d) => d.max));
  if (lo <= 10) out.push({ id: "cold", text: "Warm layers and a coat", why: `Lows of ${lo}°C` });
  else if (lo <= 16) out.push({ id: "cool", text: "A light jacket for the evenings", why: `Lows of ${lo}°C` });
  if (lo <= 3) out.push({ id: "gloves", text: "Gloves, scarf and a warm hat", why: `Lows of ${lo}°C` });
  if (hi >= 32) {
    out.push({ id: "sun", text: "Sunscreen, hat and sunglasses", why: `Highs of ${hi}°C` });
    out.push({ id: "water", text: "Reusable water bottle", why: `Highs of ${hi}°C` });
  }
  return out;
}

const key = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();
// What to suggest now: weather first, then plugs, leaving out anything already on the list (same words).
export function hints(trip, codes) {
  const have = new Set((trip?.checklist || []).filter((x) => x.group === "pack").map((x) => key(x.text)));
  return [...weatherHints(trip?.weather?.days), ...plugHints(codes)].filter((h) => !have.has(key(h.text)));
}
