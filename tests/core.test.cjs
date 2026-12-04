const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../extension/core.js");

test("list metadata follows observed X schema, preserves explicit false, and only forwards allowed fields", () => {
  const raw = {
    core: { screen_name: "Example" },
    relationship_counts: { followers: 12 },
    is_blue_verified: true,
    verification: { verified: false, verified_type: "Business" },
    profile_bio: { description: "AI 产品研究与实践" },
    profile_description_language: "zh",
    grok_translated_bio_with_availability: { description: "Translated text" },
    relationship_perspectives: {
      following: false,
      followed_by: true,
      blocking: true,
    },
    location: { location: "never-forward" },
    secret: "never-forward",
  };
  assert.deepEqual(C.extract(raw), [
    {
      handle: "example",
      count: 12,
      verification: "gold",
      originalBio: "AI 产品研究与实践",
      bioLanguage: "zh",
      following: false,
      followedBy: true,
    },
  ]);
  assert.deepEqual(C.extract(raw, { profiles: false }), [
    { handle: "example", count: 12 },
  ]);
  assert.deepEqual(
    C.extract({ core: { screen_name: "missing" }, is_blue_verified: false }),
    [],
  );
  assert.equal(
    C.extract({
      ...raw,
      verification: { verified: false },
      is_blue_verified: false,
    })[0].verification,
    "none",
  );
  assert.equal(
    C.extract({
      ...raw,
      verification: { verified: false, verified_type: "Government" },
    })[0].verification,
    "grey",
  );
  assert.equal(
    C.extract({ ...raw, verification: { verified: false } })[0].verification,
    "blue",
  );
  assert.equal(
    C.extract({
      legacy: { screen_name: "older", followers_count: 9, verified: true },
    })[0].verification,
    undefined,
  );
});

test("language classification uses original biography, handles mixed scripts and abstains on sparse text", () => {
  assert.equal(C.bioLanguage("AI 产品研究与实践"), "zh");
  assert.equal(C.bioLanguage("Independent developer"), "non-zh");
  assert.equal(C.bioLanguage("分享产品实践 builder"), "mixed");
  assert.equal(C.bioLanguage("東京で働く研究者"), "non-zh");
  assert.equal(C.bioLanguage("人工知能研究所", "ja"), "non-zh");
  for (const s of ["", "AI", "🍀", "https://example.com @hello"])
    assert.equal(C.bioLanguage(s), "unknown");
  const r = C.sanitizeRecord({
    handle: "Alice",
    following: "false",
    verification: "unknown",
    originalBio: "中".repeat(3000),
    apiKey: "never-forward",
  });
  assert.equal(r.originalBio.length, 2000);
  assert.equal(r.following, undefined);
  assert.equal(r.apiKey, undefined);
});

test("current X relationship_counts schema, old legacy schema, v2 and zero followers", () => {
  const data = {
    users: [
      {
        core: { screen_name: "Current_User" },
        relationship_counts: { followers: 12345, following: 600 },
      },
      { legacy: { screen_name: "Old_User", followers_count: 178 } },
      { screen_name: "Zero", public_metrics: { followers_count: 0 } },
    ],
  };
  assert.deepEqual(
    C.extract(data).sort((a, b) => a.handle.localeCompare(b.handle)),
    [
      { handle: "current_user", count: 12345 },
      { handle: "old_user", count: 178 },
      { handle: "zero", count: 0 },
    ],
  );
});
test("never combine one user name with another nested user count", () => {
  assert.deepEqual(
    C.extract({
      core: { screen_name: "Missing" },
      nested: {
        core: { screen_name: "Actual" },
        relationship_counts: { followers: 7 },
      },
    }),
    [{ handle: "actual", count: 7 }],
  );
});
test("ignore missing, malformed and unsafe counts; handle cycles", () => {
  const data = {
    users: [
      -1,
      NaN,
      Infinity,
      "100",
      1.5,
      null,
      Number.MAX_SAFE_INTEGER + 1,
    ].map((followers) => ({
      core: { screen_name: "bad" },
      relationship_counts: { followers },
    })),
  };
  data.loop = data;
  assert.deepEqual(C.extract(data), []);
});
test("Chinese compact format does not round up over thresholds", () => {
  for (const [input, output] of [
    [0, "0"],
    [7, "7"],
    [9999, "9,999"],
    [10000, "1万"],
    [17999, "1.7万"],
    [99999999, "9,999.9万"],
    [100000000, "1亿"],
  ])
    assert.equal(C.format(input), output);
  assert.equal(C.format(123456, "exact"), "123,456");
});
test("profile URLs only, case-insensitive handles, strict domain", () => {
  assert.equal(C.fromHref("/Example_User"), "example_user");
  assert.equal(C.fromHref("https://twitter.com/Example_User/"), "example_user");
  for (const url of [
    "/example/status/123",
    "https://x.com.evil.test/example",
    "https://evil.test/example",
    "/i/lists/3",
    "javascript:alert(1)",
  ])
    assert.equal(C.fromHref(url), null);
});
test("intercept only X API URLs", () => {
  assert.equal(
    C.isApi("/i/api/graphql/abc/TweetDetail", "https://x.com"),
    true,
  );
  assert.equal(C.isApi("https://api.x.com/1.1/users/show.json"), true);
  assert.equal(
    C.isApi("https://evil.test/i/api/graphql/abc/TweetDetail"),
    false,
  );
  assert.equal(C.isApi("https://x.com/some-user"), false);
});
