// Moon MC staff applications API. No secrets in this file.
// Bindings: WEBHOOK (secret), ADMIN_KEY (secret), APPS (KV namespace)
const SITE = "https://apply.moonmc.lk";
const STATUSES = ["Pending Review", "Under Review", "Interview", "Accepted", "Rejected"];
const MOD = ["IP spam + toxic player scenario", "Screen-share / cheat detection", "Ticket handling"];
const ROLES = {
  Helper: { color: 0xfbbf24, q: MOD },
  Moderator: { color: 0x3b82f6, q: MOD },
  Developer: { color: 0xa855f7, q: ["Proxy player-info-forwarding setup", "Finding and fixing low TPS", "Plugins you configure best"] },
  Builder: { color: 0x22c55e, q: ["WorldEdit / Axiom / Arceon experience", "Preferred build styles"] },
  Media: { color: 0xec4899, q: ["YouTube / TikTok channel", "Average views", "Content ideas for MoonMC"] }
};

export default {
  async fetch(req, env) {
    const cors = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Vary": "Origin", "Cache-Control": "no-store" };
    const json = (body, status) => Response.json(body, { status: status || 200, headers: cors });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.headers.get("Origin") !== SITE) return json({ error: "forbidden" }, 403);
    const url = new URL(req.url);
    const text = (v, n) => String(v || "").trim().slice(0, n);
    const isId = (v) => /^MOON-[A-Z0-9]{6}$/.test(v);

    if (url.pathname.startsWith("/admin/")) {
      const hash = async (v) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
      const a = await hash(req.headers.get("Authorization") || "");
      const b = await hash("Bearer " + env.ADMIN_KEY);
      let diff = 0;
      a.forEach((x, i) => { diff |= x ^ b[i]; });
      if (!env.ADMIN_KEY || diff) return json({ error: "unauthorized" }, 401);

      if (url.pathname === "/admin/list" && req.method === "GET") {
        let keys = [], cursor;
        do {
          const page = await env.APPS.list({ prefix: "MOON-", cursor: cursor });
          keys = keys.concat(page.keys);
          cursor = page.list_complete ? null : page.cursor;
        } while (cursor);
        keys.sort((x, y) => String((y.metadata || {}).created || "").localeCompare(String((x.metadata || {}).created || "")));
        const offset = Math.max(0, parseInt(url.searchParams.get("offset"), 10) || 0);
        const apps = await Promise.all(keys.slice(offset, offset + 40).map(async (k) => Object.assign({ id: k.name }, await env.APPS.get(k.name, "json"))));
        return json({ apps: apps, total: keys.length });
      }
      if (url.pathname === "/admin/update" && req.method === "POST") {
        let u;
        try { u = await req.json(); } catch (e) { return json({ error: "bad json" }, 400); }
        if (!u || !isId(u.id) || !STATUSES.includes(u.status)) return json({ error: "bad request" }, 400);
        const rec = await env.APPS.get(u.id, "json");
        if (!rec) return json({ error: "not found" }, 404);
        rec.status = u.status;
        rec.note = text(u.note, 500);
        rec.updated = new Date().toISOString();
        await env.APPS.put(u.id, JSON.stringify(rec), { metadata: { created: rec.created } });
        return json({ ok: true });
      }
      return json({ error: "not found" }, 404);
    }

    if (req.method === "GET") {
      const id = text(url.searchParams.get("id"), 20).toUpperCase();
      if (!isId(id)) return json({ error: "bad id" }, 400);
      const rec = await env.APPS.get(id, "json");
      return rec ? json({ id: id, status: rec.status, role: rec.role, created: rec.created, note: rec.note || "" }) : json({ error: "not found" }, 404);
    }
    if (req.method !== "POST") return json({ error: "method" }, 405);

    let d;
    try { d = await req.json(); } catch (e) { return json({ error: "bad json" }, 400); }
    if (!d || d.website) return json({ error: "rejected" }, 400);
    const role = Object.hasOwn(ROLES, d.role) ? ROLES[d.role] : null;
    const ign = text(d.ign, 20);
    if (!role || !/^[A-Za-z0-9_.]{2,20}$/.test(ign) || !text(d.discord, 40)) return json({ error: "missing fields" }, 400);

    const ipKey = "cd:" + (req.headers.get("CF-Connecting-IP") || "unknown");
    if (await env.APPS.get(ipKey)) return json({ error: "slow down" }, 429);

    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const id = "MOON-" + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => abc[b % abc.length]).join("");
    const answers = [];
    const add = (name, v, n, inline) => answers.push({ name: name, value: text(v, n) || "-", inline: !!inline });
    add("Minecraft", ign, 20, true); add("Discord", d.discord, 40, true); add("Age", d.age, 3, true);
    add("Position", d.role, 20, true); add("Hours per day", d.hours, 10, true); add("Time zone", d.timezone, 40, true);
    add("Experience", d.experience, 700);
    role.q.forEach((label, i) => add(label, d["q" + (i + 1)], 700));
    add("Friend breaks a rule", d.scenario, 600); add("Why Moon MC?", d.why, 600); add("Proof / portfolio", d.proof, 200);

    const created = new Date().toISOString();
    const rec = { status: "Pending Review", role: d.role, ign: ign, created: created, note: "", answers: answers };
    await env.APPS.put(id, JSON.stringify(rec), { metadata: { created: created } });

    const res = await fetch(env.WEBHOOK, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allowed_mentions: { parse: [] }, embeds: [{
        title: "🌙 New " + d.role + " Application", color: role.color, fields: answers,
        url: SITE + "/#admin",
        thumbnail: { url: "https://mc-heads.net/avatar/" + encodeURIComponent(ign) },
        footer: { text: "Tracking ID: " + id }, timestamp: created
      }] })
    });
    if (!res.ok) { await env.APPS.delete(id); return json({ error: "discord" }, 502); }

    await env.APPS.put(ipKey, "1", { expirationTtl: 60 });
    return json({ id: id, status: "Pending Review" });
  }
};
