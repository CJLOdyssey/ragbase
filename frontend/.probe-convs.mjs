import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext();
const p = await ctx.newPage();
await p.request.post("http://localhost:5175/api/auth/login", { data: { email: "admin@example.com", password: "admin123" } });
const r = await p.request.get("http://localhost:5175/api/sessions?limit=50");
const j = await r.json();
console.log(r.status(), JSON.stringify((j.items || j).map((s) => ({ id: s.id, title: s.title, pinned: s.is_pinned }))));
await b.close();
