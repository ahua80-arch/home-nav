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
