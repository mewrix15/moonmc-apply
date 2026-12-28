// Moon MC staff applications API. No secrets in this file.
// Secrets: WEBHOOK, ADMIN_KEY, DISCORD_BOT_TOKEN (optional), RESEND_API_KEY (optional). KV: APPS
const SITE = "https://apply.moonmc.lk";
const STATUSES = ["Pending Review", "Under Review", "Interview", "Accepted", "Rejected"];
const MOD = ["IP spam + toxic player scenario", "Screen-share / cheat detection", "Ticket handling"];
const ROLES = {
  "Trial Staff": { color: 0xff5ad9, q: MOD },
  "Ticket Support": { color: 0xc0709a, q: ["Handling an angry player", "Missing store purchase", "When to escalate"] },
  "Jr Mod": { color: 0x00e693, q: MOD },
  Helper: { color: 0xfbbf24, q: MOD },
  Moderator: { color: 0x3b82f6, q: MOD },
  Developer: { color: 0xa855f7, q: ["Proxy player-info-forwarding setup", "Finding and fixing low TPS", "Plugins you configure best"] },
  Builder: { color: 0x22c55e, q: ["WorldEdit / Axiom / Arceon experience", "Preferred build styles"] },
  Media: { color: 0xec4899, q: ["YouTube / TikTok channel", "Average views", "Content ideas for MoonMC"] }
};
const NEWS = {
  Received: { hex: "#8b5cf6", title: "🌙 We received your MoonMC Staff Application", text: "Your application is now waiting for review." },
  Accepted: { hex: "#22c55e", title: "🎉 Your MoonMC Staff Application has been APPROVED!", text: "Open a ticket on https://discord.moonmc.lk so the team can set up your role." },
  Interview: { hex: "#38bdf8", title: "💬 You are invited to a MoonMC Staff Interview", text: "Open a ticket on https://discord.moonmc.lk to arrange your interview." },
  Rejected: { hex: "#ef4444", title: "MoonMC Staff Application update", text: "Your application was not accepted this time. Thank you for applying. If you have questions, open a ticket on https://discord.moonmc.lk" }
};
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");

async function sendEmail(env, to, kind, id, role, note) {
  if (!to) return false;
  if (!env.RESEND_API_KEY) { console.log("RESEND_API_KEY not set, email skipped for " + id); return false; }
  const n = NEWS[kind];
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #ddd;border-top:6px solid ${n.hex};border-radius:12px;padding:24px;color:#111">
<h2 style="margin-top:0">${esc(n.title)}</h2>
<p><b>Application ID:</b> ${esc(id)}<br><b>Role:</b> ${esc(role)}</p>
<p>${esc(n.text)}</p>${note ? `<p style="border-left:3px solid ${n.hex};padding-left:12px;white-space:pre-wrap"><b>Note from staff:</b> ${esc(note)}</p>` : ""}
<p><a href="${SITE}">Track your application at apply.moonmc.lk</a></p></div>`;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "MoonMC Staff <noreply@moonmc.lk>", to: [to], subject: n.title + " (" + id + ")", html: html })
    });
    if (!r.ok) console.log("Resend failed " + r.status + " " + (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) { console.log("Resend error " + e.message); return false; }
}

async function sendDM(env, userId, kind, id, role, note) {
  if (!/^\d{17,19}$/.test(userId || "")) return false;
  if (!env.DISCORD_BOT_TOKEN) { console.log("DISCORD_BOT_TOKEN not set, DM skipped for " + id); return false; }
  const n = NEWS[kind];
  const call = (path, body) => fetch("https://discord.com/api/v10" + path, {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json", "User-Agent": "DiscordBot (" + SITE + ", 1.0)" },
    body: JSON.stringify(body)
  });
  try {
    const c = await call("/users/@me/channels", { recipient_id: userId });
    if (!c.ok) { console.log("DM channel failed " + c.status); return false; }
    const fields = [{ name: "Tracking ID", value: "`" + id + "`", inline: true }, { name: "Role", value: role, inline: true }];
    if (note) fields.push({ name: "Note from staff", value: note });
    const m = await call("/channels/" + (await c.json()).id + "/messages", {
      allowed_mentions: { parse: [] },
      embeds: [{ title: n.title, description: n.text, color: parseInt(n.hex.slice(1), 16), fields: fields, url: SITE, footer: { text: "Moon MC Network" } }]
    });
    if (!m.ok) console.log("DM send failed " + m.status);
    return m.ok;
  } catch (e) { console.log("DM error " + e.message); return false; }
}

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
      if (url.pathname === "/admin/delete" && req.method === "POST") {
        let u;
        try { u = await req.json(); } catch (e) { return json({ error: "bad json" }, 400); }
        if (!u || !isId(u.id)) return json({ error: "bad request" }, 400);
        await env.APPS.delete(u.id);
        return json({ ok: true });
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
        let emailSent = false, dmSent = false;
        if (["Accepted", "Interview", "Rejected"].includes(u.status)) {
          [emailSent, dmSent] = await Promise.all([
            sendEmail(env, rec.email, u.status, u.id, rec.role, rec.note),
            sendDM(env, rec.discordId, u.status, u.id, rec.role, rec.note)
          ]);
        }
        return json({ ok: true, emailSent: emailSent, dmSent: dmSent });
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
    const email = text(d.email, 100).toLowerCase();
    const discordId = text(d.discordId, 20);
    if (!role || !/^[A-Za-z0-9_.]{2,20}$/.test(ign) || !text(d.discord, 40)) return json({ error: "missing fields" }, 400);
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(email)) return json({ error: "bad email" }, 400);
    if (discordId && !/^\d{17,19}$/.test(discordId)) return json({ error: "bad discord id" }, 400);

    const ipKey = "cd:" + (req.headers.get("CF-Connecting-IP") || "unknown");
    if (await env.APPS.get(ipKey)) return json({ error: "slow down" }, 429);

    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const id = "MOON-" + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => abc[b % abc.length]).join("");
    const answers = [];
    const add = (name, v, n, inline) => answers.push({ name: name, value: text(v, n) || "-", inline: !!inline });
    add("Minecraft", ign, 20, true); add("Discord", d.discord, 40, true); add("Age", d.age, 3, true);
    if (discordId) add("Discord ID", discordId, 19, true);
    add("Position", d.role, 20, true); add("Hours per day", d.hours, 10, true); add("Time zone", d.timezone, 40, true);
    add("Experience", d.experience, 700);
    role.q.forEach((label, i) => add(label, d["q" + (i + 1)], 700));
    add("Friend breaks a rule", d.scenario, 600); add("Why Moon MC?", d.why, 600); add("Proof / portfolio", d.proof, 200);

    const created = new Date().toISOString();
    // email stays out of the Discord post; it is only visible in the admin panel
    const rec = { status: "Pending Review", role: d.role, ign: ign, email: email, discordId: discordId, created: created, note: "", answers: answers };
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

    // one confirmation per address per 10 minutes, so the form can't be used to spam someone
    const once = async (key, send) => {
      if (await env.APPS.get(key)) return false;
      const ok = await send();
      if (ok) await env.APPS.put(key, "1", { expirationTtl: 600 });
      return ok;
    };
    let emailSent = false, dmSent = false;
    try {
      [emailSent, dmSent] = await Promise.all([
        once("n:e:" + email, () => sendEmail(env, email, "Received", id, d.role, "")),
        discordId ? once("n:d:" + discordId, () => sendDM(env, discordId, "Received", id, d.role, "")) : false
      ]);
    } catch (e) { console.log("notify error " + e.message); }
    return json({ id: id, status: "Pending Review", emailSent: emailSent, dmSent: dmSent });
  }
};
