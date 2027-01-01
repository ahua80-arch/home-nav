// Pure logic shared by the Worker and the tests: state validation,
// session tokens and password comparison. No platform APIs beyond
// WebCrypto, which exists in both Workers and Node.

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_GROUPS = 50;
export const MAX_LINKS = 500;

function fail(message) {
  throw new Error(message);
}

function cleanName(value, label, max) {
  if (typeof value !== "string") fail(`${label}必须是文字`);
  const name = value.trim();
  if (!name) fail(`${label}不能为空`);
  if (name.length > max) fail(`${label}太长（最多 ${max} 字）`);
  return name;
}

function cleanId(value, label) {
  if (typeof value !== "string" || !ID_RE.test(value)) fail(`${label} id 不合法`);
  return value;
}

// Validate and normalize a {groups, links} state object. Unknown fields are
// stripped, sort order is reassigned from array order, and only http/https
// URLs survive (a javascript: URL in a card would run on click).
export function validateState(input) {
  if (!input || typeof input !== "object") fail("数据格式不正确");
  const { groups, links } = input;
  if (!Array.isArray(groups) || !Array.isArray(links)) fail("数据格式不正确");
  if (groups.length > MAX_GROUPS) fail(`分组太多（最多 ${MAX_GROUPS} 个）`);
  if (links.length > MAX_LINKS) fail(`站点太多（最多 ${MAX_LINKS} 个）`);

  const groupIds = new Set();
  const cleanGroups = groups.map((g, i) => {
    if (!g || typeof g !== "object") fail("分组格式不正确");
    const id = cleanId(g.id, "分组");
    if (groupIds.has(id)) fail("分组 id 重复");
    groupIds.add(id);
    return { id, name: cleanName(g.name, "分组名", 40), sort: i };
  });

  const linkIds = new Set();
  const cleanLinks = links.map((l, i) => {
    if (!l || typeof l !== "object") fail("站点格式不正确");
    const id = cleanId(l.id, "站点");
    if (linkIds.has(id)) fail("站点 id 重复");
    linkIds.add(id);
    if (typeof l.url !== "string" || l.url.length > 2048) fail("站点地址不合法");
    let url;
    try {
      url = new URL(l.url.trim());
    } catch {
      fail(`站点地址不合法：${l.url}`);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      fail(`站点地址只支持 http/https：${l.url}`);
    }
    let groupId = null;
    if (l.groupId !== null && l.groupId !== undefined && l.groupId !== "") {
      groupId = cleanId(l.groupId, "分组");
      if (!groupIds.has(groupId)) fail("站点所属分组不存在");
    }
    return {
      id,
      name: cleanName(l.name, "站点名", 60),
      url: url.toString(),
      groupId,
      sort: i,
      pinned: l.pinned === true,
      enabled: l.enabled !== false,
    };
  });

  return { groups: cleanGroups, links: cleanLinks };
}

const enc = new TextEncoder();

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(text) {
  return crypto.subtle.digest("SHA-256", enc.encode(text));
}

// Compare via digests so the comparison itself is constant-time and does
// not leak the expected length.
export async function passwordMatches(input, expected) {
  if (typeof input !== "string" || typeof expected !== "string" || !expected) return false;
  const [a, b] = await Promise.all([sha256(input), sha256(expected)]);
  const av = new Uint8Array(a);
  const bv = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

// Session token: "<expiry-unix-seconds>.<hmac>". Stateless; rotating
// AUTH_SECRET invalidates every session.
export async function signSession(secret, expiresAt) {
  const sig = await hmacHex(secret, `session:${expiresAt}`);
  return `${expiresAt}.${sig}`;
}

export async function verifySession(secret, token, nowSeconds) {
  if (!secret || typeof token !== "string") return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const expiresAt = Number(token.slice(0, dot));
  if (!Number.isInteger(expiresAt) || expiresAt <= nowSeconds) return false;
  const expected = await hmacHex(secret, `session:${expiresAt}`);
  const given = token.slice(dot + 1);
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return out;
}

export async function hashIp(ip, secret) {
  return toHex(await sha256(`ip:${secret}:${ip}`)).slice(0, 32);
}

// Extract a page <title> from an HTML snippet: decode entities, collapse
// whitespace, cap the length. Returns "" when there is no usable title.
export function extractTitle(html) {
  if (typeof html !== "string") return "";
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return "";
  const decoded = match[1]
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
  return decoded.replace(/\s+/g, " ").trim().slice(0, 60);
}

// Hostnames a title fetch must never chase (loopback / private / link-local
// literals and mDNS names). Workers cannot reach the user's LAN anyway;
// this is belt and braces against using the endpoint as a probe.
export function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
    return host.includes(":");
  }
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}
