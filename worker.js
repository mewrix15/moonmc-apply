// Moon MC staff applications API. No secrets in this file.
// Bindings: WEBHOOK (secret), APPS (KV namespace)
const SITE = "https://apply.moonmc.lk";
const ROLES = {
  Helper: { color: 0xfbbf24, q: ["IP spam + toxic player scenario", "Screen-share / cheat detection", "Ticket handling"] },
  Moderator: { color: 0x3b82f6, q: ["IP spam + toxic player scenario", "Screen-share / cheat detection", "Ticket handling"] },
  Developer: { color: 0xa855f7, q: ["Proxy player-info-forwarding setup", "Finding and fixing low TPS", "Plugins you configure best"] },
  Builder: { color: 0x22c55e, q: ["WorldEdit / Axiom / Arceon experience", "Preferred build styles"] },
  Media: { color: 0xec4899, q: ["YouTube / TikTok channel", "Average views", "Content ideas for MoonMC"] }
};

export default {
  async fetch(req, env) {
    const cors = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
    const json = (body, status) => Response.json(body, { status: status || 200, headers: cors });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.headers.get("Origin") !== SITE) return json({ error: "forbidden" }, 403);

    if (req.method === "GET") {
      const id = String(new URL(req.url).searchParams.get("id") || "").trim().toUpperCase();
      if (!/^MOON-[A-Z0-9]{6}$/.test(id)) return json({ error: "bad id" }, 400);
      const rec = await env.APPS.get(id, "json");
      return rec ? json({ id: id, status: rec.status, role: rec.role, created: rec.created }) : json({ error: "not found" }, 404);
    }
    if (req.method !== "POST") return json({ error: "method" }, 405);

    let d;
    try { d = await req.json(); } catch (e) { return json({ error: "bad json" }, 400); }
    const text = (v, n) => String(v || "").trim().slice(0, n);
    if (!d || d.website) return json({ error: "rejected" }, 400);
    const role = Object.hasOwn(ROLES, d.role) ? ROLES[d.role] : null;
    const ign = text(d.ign, 20);
    if (!role || !/^[A-Za-z0-9_.]{2,20}$/.test(ign) || !text(d.discord, 40)) return json({ error: "missing fields" }, 400);

    const ipKey = "cd:" + (req.headers.get("CF-Connecting-IP") || "unknown");
    if (await env.APPS.get(ipKey)) return json({ error: "slow down" }, 429);

    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const id = "MOON-" + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => abc[b % abc.length]).join("");
    const field = (name, v, n, inline) => ({ name: name, value: text(v, n) || "-", inline: !!inline });
    const fields = [
      field("Minecraft", ign, 20, true), field("Discord", d.discord, 40, true), field("Age", d.age, 3, true),
      field("Position", d.role, 20, true), field("Hours per day", d.hours, 10, true), field("Time zone", d.timezone, 40, true),
      field("Experience", d.experience, 700)
    ];
    role.q.forEach((label, i) => fields.push(field(label, d["q" + (i + 1)], 700)));
    fields.push(field("Why Moon MC?", d.why, 700), field("Proof / portfolio", d.proof, 200));

    const res = await fetch(env.WEBHOOK, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allowed_mentions: { parse: [] }, embeds: [{
        title: "🌙 New " + d.role + " Application", color: role.color, fields: fields,
        thumbnail: { url: "https://mc-heads.net/avatar/" + encodeURIComponent(ign) },
        footer: { text: "Tracking ID: " + id }, timestamp: new Date().toISOString()
      }] })
    });
    if (!res.ok) return json({ error: "discord" }, 502);

    await env.APPS.put(id, JSON.stringify({ status: "Pending Review", role: d.role, created: new Date().toISOString() }));
    await env.APPS.put(ipKey, "1", { expirationTtl: 60 });
    return json({ id: id, status: "Pending Review" });
  }
};
