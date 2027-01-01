// 主页导航 — a single-password personal start page on Cloudflare Workers.
// The link list lives in a Durable Object (SQLite) and is only ever sent
// to a request carrying a valid session cookie. Editing happens online;
// there is no public copy of the list anywhere.

import {
  validateState,
  passwordMatches,
  signSession,
  verifySession,
  parseCookies,
  hashIp,
  extractTitle,
  isPrivateHost,
} from "./logic.js";
import { assets, faviconSvg, loginPage, appPage, configErrorPage } from "./page.js";

const SESSION_COOKIE = "home_nav_session";
const SESSION_DAYS = 30;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

const SECURITY_HEADERS = {
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};

function respond(body, status, contentType, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      "content-type": contentType,
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}
const html = (body, status = 200, headers) =>
  respond(body, status, "text/html; charset=utf-8", headers);
const json = (obj, status = 200, headers) =>
  respond(JSON.stringify(obj), status, "application/json; charset=utf-8", headers);

function configured(env) {
  return (
    typeof env.LOGIN_PASSWORD === "string" &&
    env.LOGIN_PASSWORD.length > 0 &&
    typeof env.AUTH_SECRET === "string" &&
    env.AUTH_SECRET.length >= 16
  );
}

async function hasSession(request, env) {
  const token = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE];
  return verifySession(env.AUTH_SECRET, token, Math.floor(Date.now() / 1000));
}

// Mutations must come from our own page: SameSite=Lax already blocks the
// cookie on cross-site POSTs, this is the second layer.
function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

function navStub(env) {
  return env.NAV.get(env.NAV.idFromName("main"));
}

async function handleLogin(request, env) {
  if (!sameOrigin(request)) return json({ error: "请求来源不合法" }, 403);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "请求格式不正确" }, 400);
  }
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const ipHash = await hashIp(ip, env.AUTH_SECRET);
  const stub = navStub(env);

  const check = await stub.fetch("https://do/attempt-check", {
    method: "POST",
    body: JSON.stringify({ ipHash }),
  }).then((r) => r.json());
  if (check.locked) {
    return json(
      { error: `尝试次数过多，请 ${check.retryAfterMinutes} 分钟后再试` },
      429,
    );
  }

  const ok = await passwordMatches(body?.password, env.LOGIN_PASSWORD);
  const record = await stub.fetch("https://do/attempt-record", {
    method: "POST",
    body: JSON.stringify({ ipHash, ok }),
  }).then((r) => r.json());

  if (!ok) {
    // Small delay so online guessing stays slow even below the lockout.
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (record.locked) {
      return json(
        { error: `密码错误次数过多，已锁定 ${LOCK_MINUTES} 分钟` },
        429,
      );
    }
    return json({ error: "密码错误" }, 401);
  }

  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const token = await signSession(env.AUTH_SECRET, expiresAt);
  return json({ ok: true }, 200, {
    "set-cookie":
      `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; ` +
      `Max-Age=${SESSION_DAYS * 86400}`,
  });
}

// Fetch a page's <title> so the add-site dialog can fill the name when the
// user leaves it blank. Authenticated and same-origin only; reads at most
// 128 KB and gives up after 6 seconds.
async function handleTitle(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "请求格式不正确" }, 400);
  }
  let url;
  try {
    url = new URL(body?.url);
  } catch {
    return json({ error: "地址不合法" }, 400);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return json({ error: "只支持 http/https" }, 400);
  }
  if (isPrivateHost(url.hostname)) {
    return json({ title: "" });
  }
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(6000),
      headers: {
        "user-agent":
          "Mozilla/5.0 (compatible; home-nav/1.0; +https://github.com/ahua80-arch/home-nav)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    if (!res.ok || !res.body) return json({ title: "" });
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (total < 131072) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    reader.cancel().catch(() => {});
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk.subarray(0, total - offset), offset);
      offset += chunk.length;
      if (offset >= total) break;
    }
    // Charset from the header, else a <meta charset> sniff (GBK pages are
    // common enough that UTF-8-only would garble their titles).
    let charset = /charset=([\w-]+)/i.exec(res.headers.get("content-type") || "")?.[1];
    if (!charset) {
      const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
      charset = /charset=["']?([\w-]+)/i.exec(head)?.[1];
    }
    let html;
    try {
      html = new TextDecoder(charset || "utf-8").decode(bytes);
    } catch {
      html = new TextDecoder("utf-8").decode(bytes);
    }
    return json({ title: extractTitle(html) });
  } catch {
    return json({ title: "" });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (assets[path]) {
      const [body, type] = assets[path];
      return respond(body, 200, type, { "cache-control": "public, max-age=3600" });
    }
    if (path === "/favicon.svg") {
      return respond(faviconSvg, 200, "image/svg+xml", {
        "cache-control": "public, max-age=86400",
      });
    }
    if (!configured(env)) return html(configErrorPage(), 503);

    if (path === "/api/login" && request.method === "POST") {
      return handleLogin(request, env);
    }
    if (path === "/api/logout" && request.method === "POST") {
      return json({ ok: true }, 200, {
        "set-cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
      });
    }

    const authed = await hasSession(request, env);

    if (path === "/") {
      return html(authed ? appPage() : loginPage());
    }
    if (path === "/api/title" && request.method === "POST") {
      if (!authed) return json({ error: "未登录" }, 401);
      if (!sameOrigin(request)) return json({ error: "请求来源不合法" }, 403);
      return handleTitle(request);
    }
    if (path === "/api/state" && request.method === "GET") {
      if (!authed) return json({ error: "未登录" }, 401);
      return navStub(env).fetch("https://do/state");
    }
    if (path === "/api/state" && request.method === "PUT") {
      if (!authed) return json({ error: "未登录" }, 401);
      if (!sameOrigin(request)) return json({ error: "请求来源不合法" }, 403);
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "请求格式不正确" }, 400);
      }
      let clean;
      try {
        clean = validateState(body);
      } catch (err) {
        return json({ error: err.message }, 400);
      }
      if (!Number.isInteger(body.baseVersion)) {
        return json({ error: "缺少版本号，请刷新页面" }, 400);
      }
      return navStub(env).fetch("https://do/state", {
        method: "PUT",
        body: JSON.stringify({ baseVersion: body.baseVersion, ...clean }),
      });
    }
    return json({ error: "不存在" }, 404);
  },
};

// One Durable Object holds the whole list as a single JSON document plus
// login-attempt counters. Single-threaded, so read-modify-write is safe;
// the version counter catches two tabs editing at once.
export class NavDO {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS attempts " +
        "(ip TEXT PRIMARY KEY, fails INTEGER NOT NULL, locked_until INTEGER NOT NULL)",
    );
  }

  readState() {
    const row = this.sql.exec("SELECT v FROM kv WHERE k = 'state'").toArray()[0];
    if (!row) return { version: 0, groups: [], links: [] };
    return JSON.parse(row.v);
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    const now = Math.floor(Date.now() / 1000);

    if (path === "/state" && request.method === "GET") {
      return json(this.readState());
    }
    if (path === "/state" && request.method === "PUT") {
      const body = await request.json();
      const current = this.readState();
      if (body.baseVersion !== current.version) {
        return json({ error: "清单已在别处修改" }, 409);
      }
      const next = {
        version: current.version + 1,
        groups: body.groups,
        links: body.links,
      };
      this.sql.exec(
        "INSERT INTO kv (k, v) VALUES ('state', ?) " +
          "ON CONFLICT(k) DO UPDATE SET v = excluded.v",
        JSON.stringify(next),
      );
      return json(next);
    }
    if (path === "/attempt-check") {
      const { ipHash } = await request.json();
      const row = this.sql
        .exec("SELECT locked_until FROM attempts WHERE ip = ?", ipHash)
        .toArray()[0];
      const lockedUntil = row?.locked_until ?? 0;
      if (lockedUntil > now) {
        return json({
          locked: true,
          retryAfterMinutes: Math.ceil((lockedUntil - now) / 60),
        });
      }
      return json({ locked: false });
    }
    if (path === "/attempt-record") {
      const { ipHash, ok } = await request.json();
      if (ok) {
        this.sql.exec("DELETE FROM attempts WHERE ip = ?", ipHash);
        return json({ locked: false });
      }
      const row = this.sql
        .exec("SELECT fails, locked_until FROM attempts WHERE ip = ?", ipHash)
        .toArray()[0];
      // A lock that already expired starts the count over.
      const fails = row && row.locked_until <= now && row.fails >= MAX_FAILS
        ? 1
        : (row?.fails ?? 0) + 1;
      const lockedUntil = fails >= MAX_FAILS ? now + LOCK_MINUTES * 60 : 0;
      this.sql.exec(
        "INSERT INTO attempts (ip, fails, locked_until) VALUES (?, ?, ?) " +
          "ON CONFLICT(ip) DO UPDATE SET fails = excluded.fails, " +
          "locked_until = excluded.locked_until",
        ipHash,
        fails,
        lockedUntil,
      );
      return json({ locked: lockedUntil > now });
    }
    return json({ error: "不存在" }, 404);
  }
}
