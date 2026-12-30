// Closed-day badge: whole day names right next to "closed", ranges, "Monday: Closed"; not "not closed", part-day or "first Monday". Run: node tests/closed-days.mjs
import { closedOn } from "../plan.js";
let bad = 0;
const D={Sun:8,Mon:9,Tue:10,Wed:11,Thu:12,Fri:13,Sat:14};
const T=(n,d,want)=>{const g=closedOn({notes:n},new Date(2026,10,D[d]));if (g !== want) bad++; console.log(g===want?"  ok   ":"  FAIL ",d,JSON.stringify(n),"->",JSON.stringify(g),"want",JSON.stringify(want))};
T("Closed Mondays","Mon","Mon");T("Hours: 9-19 · Closed Mon & Tue","Tue","Tue");T("Closed after sunset","Sun","");T("Gates closed at sunset","Sun","");T("Closed during the monsoon","Mon","");T("Closed for weddings","Wed","");T("Not closed on Mondays","Mon","");T("Never closed, busiest on Sundays","Sun","");T("Closed Mon-Wed","Tue","Tue");T("Closed Monday to Thursday","Wed","Wed");T("Monday: Closed","Mon","Mon");T("Mondays closed","Mon","Mon");T("Closed 13:00-15:00, busy Sat","Sat","");T("Open Tue-Sun, closed Mon","Mon","Mon");T("Open Tue-Sun, closed Mon","Tue","");T("closed on Fridays (mosque prayers Sunday)","Sun","");T("Kitchen closed Sunday evening","Sun","");T("Closed first Monday of the month","Mon","");
T("Closed: Monday","Mon","Mon");T("Open Tue-Sun 9:00-17:00","Mon","Mon");T("Open Tue-Sun 9:00-17:00","Wed","");T("Tuesday to Sunday, 10am-6pm","Mon","Mon");T("Open daily except Monday","Mon","Mon");T("Open daily except Monday","Tue","");T("Open Monday to Saturday","Sun","Sun");T("Mon-Fri 9-17, Sat 10-12","Sat","");T("Mon-Fri 9-17, Sat 10-12","Sun","Sun");T("Open Mondays; closed Tuesdays","Wed","");T("Closed Mon-Wed","Fri","");
console.log(bad ? `\n${bad} failure(s)` : "\nAll closed-day checks passed");
process.exit(bad ? 1 : 0);
