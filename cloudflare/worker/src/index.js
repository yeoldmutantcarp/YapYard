const ROOMS = ["lobby", "gaming", "art", "music", "questions", "off-topic"];
const REASONS = [
  "Bullying or harassment",
  "Personal information",
  "Spam or suspicious content",
  "Inappropriate content",
  "Something else"
];
const SITE_ORIGIN = "https://yeoldmutantcarp.github.io";
const LOCAL_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5500"];

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers }
  });
}
function validRoom(room) {
  return ROOMS.includes(room);
}
function validSession(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function safeText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function hasPrivateContact(text) {
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const link = /\b(?:https?:\/\/|www\.)\S+/i;
  const phone = /(?:\+?\d[\d\s().-]{7,}\d)/;
  return email.test(text) || link.test(text) || phone.test(text);
}
function allowedOrigin(origin) {
  return !origin || origin === SITE_ORIGIN || LOCAL_ORIGINS.includes(origin);
}
function cors(request) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (origin && allowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function authorized(request, env) {
  const supplied = request.headers.get("Authorization") || "";
  return Boolean(env.ADMIN_SECRET) && supplied === "Bearer " + env.ADMIN_SECRET;
}
async function readBody(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 2500) throw new Error("Message is too large.");
  return await request.json();
}
async function roomPresence(env, room) {
  const id = env.CHAT_ROOMS.idFromName(room);
  const stub = env.CHAT_ROOMS.get(id);
  const response = await stub.fetch("https://chat-room.internal/presence");
  const data = await response.json();
  return data.count || 0;
}
async function broadcast(env, room, data) {
  const id = env.CHAT_ROOMS.idFromName(room);
  const stub = env.CHAT_ROOMS.get(id);
  await stub.fetch("https://chat-room.internal/broadcast", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const corsHeaders = cors(request);

    if (!allowedOrigin(origin)) return json({ error: "Origin not allowed." }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, service: "yapyard-api", freeTier: true }, 200, corsHeaders);
    }

    if (url.pathname === "/api/ws" && request.method === "GET") {
      const room = url.searchParams.get("room") || "lobby";
      if (!validRoom(room)) return json({ error: "Unknown room." }, 400, corsHeaders);
      if (request.headers.get("Upgrade") !== "websocket") return json({ error: "WebSocket upgrade required." }, 426, corsHeaders);
      const id = env.CHAT_ROOMS.idFromName(room);
      return env.CHAT_ROOMS.get(id).fetch(request);
    }

    if (url.pathname === "/api/presence" && request.method === "GET") {
      const counts = {};
      await Promise.all(ROOMS.map(async room => { counts[room] = await roomPresence(env, room); }));
      return json({ counts, total: Object.values(counts).reduce((a, b) => a + b, 0) }, 200, corsHeaders);
    }

    if (url.pathname === "/api/messages" && request.method === "GET") {
      const room = url.searchParams.get("room") || "lobby";
      if (!validRoom(room)) return json({ error: "Unknown room." }, 400, corsHeaders);
      const result = await env.DB.prepare(
        "SELECT id, room, username, message, created_at FROM messages WHERE room = ? AND hidden = 0 ORDER BY id DESC LIMIT 60"
      ).bind(room).all();
      const messages = (result.results || []).reverse();
      return json({ messages }, 200, corsHeaders);
    }

    if (url.pathname === "/api/messages" && request.method === "POST") {
      let body;
      try { body = await readBody(request); } catch (error) { return json({ error: error.message || "Invalid request." }, 400, corsHeaders); }
      const room = safeText(body.room, 24);
      const username = safeText(body.username, 20).replace(/\s+/g, " ");
      const message = safeText(body.message, 320);
      const sessionId = body.sessionId;

      if (!validRoom(room)) return json({ error: "Choose a valid chat room." }, 400, corsHeaders);
      if (username.length < 2 || !/^[\p{L}\p{N}_ -]+$/u.test(username)) return json({ error: "Use a nickname between 2 and 20 letters, numbers, spaces or underscores." }, 400, corsHeaders);
      if (!validSession(sessionId)) return json({ error: "Refresh the page and try again." }, 400, corsHeaders);
      if (!message || message.length > 320) return json({ error: "Messages must be between 1 and 320 characters." }, 400, corsHeaders);
      if (hasPrivateContact(message)) return json({ error: "For everyone's privacy, messages cannot include links, email addresses or phone numbers." }, 400, corsHeaders);

      const banned = await env.DB.prepare("SELECT session_id FROM banned_sessions WHERE session_id = ?").bind(sessionId).first();
      if (banned) return json({ error: "This browser session has been blocked from posting. Please contact the site owner if you think this is a mistake." }, 403, corsHeaders);

      const now = Date.now();
      const rate = await env.DB.prepare("SELECT last_at, window_start, message_count FROM rate_limits WHERE session_id = ?").bind(sessionId).first();
      if (rate && now - Number(rate.last_at) < 2500) return json({ error: "Please wait a moment before sending another message." }, 429, corsHeaders);
      if (rate && now - Number(rate.window_start) < 60000 && Number(rate.message_count) >= 8) {
        return json({ error: "That's plenty of yapping for one minute. Please take a short break." }, 429, corsHeaders);
      }

      const write = await env.DB.prepare(
        "INSERT INTO messages (room, username, session_id, message) VALUES (?, ?, ?, ?)"
      ).bind(room, username, sessionId, message).run();
      const id = write.meta.last_row_id;
      const created = await env.DB.prepare(
        "SELECT id, room, username, message, created_at FROM messages WHERE id = ?"
      ).bind(id).first();

      const resetWindow = !rate || now - Number(rate.window_start) >= 60000;
      await env.DB.prepare(
        "INSERT INTO rate_limits (session_id, last_at, window_start, message_count) VALUES (?, ?, ?, 1) " +
        "ON CONFLICT(session_id) DO UPDATE SET last_at = excluded.last_at, " +
        "window_start = CASE WHEN ? THEN excluded.window_start ELSE rate_limits.window_start END, " +
        "message_count = CASE WHEN ? THEN 1 ELSE rate_limits.message_count + 1 END"
      ).bind(sessionId, now, now, resetWindow ? 1 : 0, resetWindow ? 1 : 0).run();

      await broadcast(env, room, { type: "message", message: created });
      return json({ ok: true, message: created }, 201, corsHeaders);
    }

    if (url.pathname === "/api/reports" && request.method === "POST") {
      let body;
      try { body = await readBody(request); } catch (error) { return json({ error: error.message || "Invalid request." }, 400, corsHeaders); }
      const messageId = Number(body.messageId);
      const reason = safeText(body.reason, 80);
      const reporterSession = body.sessionId;
      if (!Number.isSafeInteger(messageId) || messageId < 1) return json({ error: "Invalid message." }, 400, corsHeaders);
      if (!REASONS.includes(reason) || !validSession(reporterSession)) return json({ error: "Invalid report." }, 400, corsHeaders);
      const exists = await env.DB.prepare("SELECT id FROM messages WHERE id = ? AND hidden = 0").bind(messageId).first();
      if (!exists) return json({ error: "That message is no longer available." }, 404, corsHeaders);
      await env.DB.prepare("INSERT INTO reports (message_id, reason, reporter_session) VALUES (?, ?, ?)").bind(messageId, reason, reporterSession).run();
      return json({ ok: true }, 201, corsHeaders);
    }

    if (url.pathname.startsWith("/api/admin/")) {
      if (!env.ADMIN_SECRET) return json({ error: "Moderator access is not configured yet." }, 503, corsHeaders);
      if (!authorized(request, env)) return json({ error: "Moderator password is incorrect." }, 401, corsHeaders);

      if (url.pathname === "/api/admin/reports" && request.method === "GET") {
        const result = await env.DB.prepare(
          "SELECT r.id AS report_id, r.reason, r.created_at AS reported_at, " +
          "m.id AS message_id, m.room, m.username, m.message, m.session_id, m.created_at AS message_created_at " +
          "FROM reports r JOIN messages m ON m.id = r.message_id " +
          "WHERE r.resolved = 0 ORDER BY r.created_at DESC LIMIT 100"
        ).all();
        return json({ reports: result.results || [] }, 200, corsHeaders);
      }

      const deleteMatch = url.pathname.match(/^\/api\/admin\/messages\/(\d+)$/);
      if (deleteMatch && request.method === "DELETE") {
        const id = Number(deleteMatch[1]);
        const message = await env.DB.prepare("SELECT id, room FROM messages WHERE id = ?").bind(id).first();
        if (!message) return json({ error: "Message not found." }, 404, corsHeaders);
        await env.DB.prepare("UPDATE messages SET hidden = 1 WHERE id = ?").bind(id).run();
        await broadcast(env, message.room, { type: "remove", id });
        return json({ ok: true }, 200, corsHeaders);
      }

      if (url.pathname === "/api/admin/ban" && request.method === "POST") {
        let body;
        try { body = await readBody(request); } catch (error) { return json({ error: "Invalid request." }, 400, corsHeaders); }
        if (!validSession(body.sessionId)) return json({ error: "Invalid session." }, 400, corsHeaders);
        await env.DB.prepare("INSERT OR IGNORE INTO banned_sessions (session_id) VALUES (?)").bind(body.sessionId).run();
        return json({ ok: true }, 200, corsHeaders);
      }

      const resolveMatch = url.pathname.match(/^\/api\/admin\/reports\/(\d+)$/);
      if (resolveMatch && request.method === "DELETE") {
        await env.DB.prepare("UPDATE reports SET resolved = 1 WHERE id = ?").bind(Number(resolveMatch[1])).run();
        return json({ ok: true }, 200, corsHeaders);
      }
      return json({ error: "Not found." }, 404, corsHeaders);
    }

    return json({ error: "Not found." }, 404, corsHeaders);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(Promise.all([
      env.DB.prepare("DELETE FROM messages WHERE created_at < datetime('now', '-30 days')").run(),
      env.DB.prepare("DELETE FROM reports WHERE created_at < datetime('now', '-90 days')").run(),
      env.DB.prepare("DELETE FROM rate_limits WHERE last_at < ?").bind(Date.now() - 86400000).run()
    ]));
  }
};

export class ChatRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/presence" && request.method === "GET") {
      return json({ count: this.ctx.getWebSockets().length });
    }

    if (url.pathname === "/broadcast" && request.method === "POST") {
      const payload = await request.json();
      this.sendAll(payload);
      return json({ ok: true });
    }

    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "connected" }));
    this.sendAll({ type: "presence", count: this.ctx.getWebSockets().length });
    return new Response(null, { status: 101, webSocket: client });
  }

  sendAll(payload) {
    const message = JSON.stringify(payload);
    for (const socket of this.ctx.getWebSockets()) {
      try { socket.send(message); } catch (_) {}
    }
  }

  webSocketClose() {
    this.sendAll({ type: "presence", count: this.ctx.getWebSockets().length });
  }

  webSocketError() {
    this.sendAll({ type: "presence", count: this.ctx.getWebSockets().length });
  }
}
