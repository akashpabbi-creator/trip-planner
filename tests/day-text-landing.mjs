// Share this day lists a flight on the day it lands ("Arrives"). Run: node tests/day-text-landing.mjs
import { dayText } from "../plan.js";
const b = { id: "b5", kind: "flight", title: "Night flight NH 101", from: "FCO", to: "HND", start: "2027-04-10T22:00", end: "2027-04-11T16:30" };
const mk = (i, role, at) => ({
  S: { trip: { destination: "Tokyo", days: [{ id: "d0" }, { id: "d1" }], bookings: [b] } },
  schedule: () => [], dayDate: (k) => new Date(2027, 3, 10 + k), fmtDay: () => "day", fromMin: (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
  dayBookings: () => [{ b, role, at }], bookingKinds: { flight: { label: "Flight" } }, esc: (x) => x, dayTown: () => "", money: String, dayCost: () => 0, dayWeather: () => "",
});
let t;
try { t = dayText(mk(1, "land", 990), 1); } catch (e) { console.log("  FAIL threw", e.message); process.exit(1); }
const ok = /16:30\s+Arrives: Night flight NH 101/.test(t);
console.log(ok ? "  ok   landing day lists the arrival" : "  FAIL\n" + t);
process.exit(ok ? 0 : 1);
