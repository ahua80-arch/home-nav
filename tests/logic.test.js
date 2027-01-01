import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateState,
  passwordMatches,
  signSession,
  verifySession,
  parseCookies,
} from "../src/logic.js";

const group = { id: "g1", name: "自建服务" };
const link = {
  id: "l1",
  name: "示例",
  url: "https://example.com/path",
  groupId: "g1",
  pinned: true,
  enabled: true,
};

test("validateState normalizes and strips unknown fields", () => {
  const out = validateState({
    groups: [{ ...group, extra: "x" }],
    links: [{ ...link, password: "nope" }],
  });
  assert.deepEqual(out.groups, [{ id: "g1", name: "自建服务", sort: 0 }]);
  assert.equal(out.links[0].sort, 0);
  assert.equal("password" in out.links[0], false);
  assert.equal(out.links[0].url, "https://example.com/path");
});

test("validateState defaults: ungrouped, enabled, unpinned", () => {
  const out = validateState({
    groups: [],
    links: [{ id: "a", name: "A", url: "http://a.example" }],
  });
  assert.equal(out.links[0].groupId, null);
  assert.equal(out.links[0].enabled, true);
  assert.equal(out.links[0].pinned, false);
});

test("validateState rejects dangerous or broken input", () => {
  const bad = [
    { groups: [], links: [{ ...link, url: "javascript:alert(1)" }] },
    { groups: [], links: [{ ...link, url: "data:text/html,hi" }] },
    { groups: [], links: [{ ...link, url: "not a url" }] },
    { groups: [], links: [{ ...link, groupId: "missing" }] },
    { groups: [group, group], links: [] },
    { groups: [], links: [{ ...link, groupId: null }, { ...link, groupId: null }] },
    { groups: [], links: [{ ...link, name: "  ", groupId: null }] },
    { groups: [{ id: "bad id!", name: "x" }], links: [] },
    null,
    { groups: [] },
  ];
  for (const input of bad) assert.throws(() => validateState(input));
});

test("passwordMatches", async () => {
  assert.equal(await passwordMatches("s3cret", "s3cret"), true);
  assert.equal(await passwordMatches("s3cret", "other"), false);
  assert.equal(await passwordMatches("", "s3cret"), false);
  assert.equal(await passwordMatches("s3cret", ""), false);
  assert.equal(await passwordMatches(undefined, "s3cret"), false);
});

test("session sign/verify, expiry and tampering", async () => {
  const secret = "a-long-random-secret-value";
  const token = await signSession(secret, 2000);
  assert.equal(await verifySession(secret, token, 1000), true);
  assert.equal(await verifySession(secret, token, 2000), false);
  assert.equal(await verifySession("wrong-secret-value-1234", token, 1000), false);
  assert.equal(await verifySession(secret, token.replace("2000", "9999"), 1000), false);
  assert.equal(await verifySession(secret, "garbage", 1000), false);
  assert.equal(await verifySession(secret, undefined, 1000), false);
});

test("parseCookies", () => {
  assert.deepEqual(parseCookies("a=1; home_nav_session=123.abc; b=2"), {
    a: "1",
    home_nav_session: "123.abc",
    b: "2",
  });
  assert.deepEqual(parseCookies(null), {});
});

import { extractTitle, isPrivateHost } from "../src/logic.js";

test("extractTitle", () => {
  assert.equal(extractTitle("<html><head><title>Example Domain</title>"), "Example Domain");
  assert.equal(extractTitle("<TITLE lang='zh'>  我的\n  主页 &amp; 导航 </TITLE>"), "我的 主页 & 导航");
  assert.equal(extractTitle("<title>&#x4e2d;&#25991;标题</title>"), "中文标题");
  assert.equal(extractTitle("<html><body>no title</body>"), "");
  assert.equal(extractTitle(""), "");
  assert.equal(extractTitle(null), "");
  assert.equal(extractTitle(`<title>${"长".repeat(100)}</title>`).length, 60);
});

test("isPrivateHost", () => {
  for (const h of ["localhost", "127.0.0.1", "10.0.0.5", "192.168.1.1", "172.16.0.1",
                   "172.31.255.1", "169.254.169.254", "::1", "nas.local", "x.internal"]) {
    assert.equal(isPrivateHost(h), true, h);
  }
  for (const h of ["example.com", "172.32.0.1", "8.8.8.8", "home-nav.shh-cloud.com"]) {
    assert.equal(isPrivateHost(h), false, h);
  }
});
