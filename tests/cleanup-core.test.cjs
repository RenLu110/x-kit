const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../extension/core.js");
const DAY = C.DAY;

test("list responses expose post counts and default-avatar flags from current and legacy schemas", () => {
  const current = {
    core: { screen_name: "Quiet" },
    relationship_counts: { followers: 30 },
    legacy: { statuses_count: 4, default_profile_image: true },
    relationship_perspectives: { following: true, followed_by: false },
  };
  assert.deepEqual(C.extract(current), [
    {
      handle: "quiet",
      count: 30,
      following: true,
      followedBy: false,
      posts: 4,
      defaultAvatar: true,
    },
  ]);
  assert.equal(
    C.extract({
      core: { screen_name: "Avatar" },
      avatar: { image_url: "https://pbs.twimg.com/profile_images/1/a.jpg" },
      tweet_counts: { tweets: 120 },
    })[0].posts,
    120,
  );
  assert.equal(
    C.extract({
      screen_name: "v2",
      public_metrics: { followers_count: 1, tweet_count: 0 },
    })[0].posts,
    0,
  );
  // Post counts are profile fields: never read outside list pages.
  assert.deepEqual(C.extract(current, { profiles: false }), [
    { handle: "quiet", count: 30 },
  ]);
  assert.equal(C.sanitizeRecord({ handle: "a", posts: -1 }), null);
  assert.equal(C.sanitizeRecord({ handle: "a", posts: "5" }), null);
});

test("activity snapshots only prove quiet time between two sightings with no increase", () => {
  const t0 = Date.UTC(2026, 11, 4);
  let entry = C.observeActivity(null, 120, t0);
  assert.deepEqual(entry, { b: 120, s: t0, p: 120, t: t0 });
  assert.equal(C.quietDays(entry), 0);
  entry = C.observeActivity(entry, 120, t0 + 22 * DAY);
  assert.equal(C.quietDays(entry), 22);
  // Deleting posts lowers the count; it is not new activity.
  entry = C.observeActivity(entry, 118, t0 + 23 * DAY);
  assert.equal(C.quietDays(entry), 23);
  // Any increase restarts the quiet window from this sighting.
  entry = C.observeActivity(entry, 121, t0 + 24 * DAY);
  assert.deepEqual(entry, {
    b: 121,
    s: t0 + 24 * DAY,
    p: 121,
    t: t0 + 24 * DAY,
  });
  assert.equal(C.quietDays(entry), 0);
  assert.deepEqual(C.observeActivity(entry, undefined, t0), entry);
  for (const bad of [null, { b: 1 }, { b: 1, s: 5, p: 1, t: 4 }, { b: -1, s: 1, p: 1, t: 1 }])
    assert.equal(C.activityEntry(bad), null);
});

test("cleanup candidates require following, an explicit no-follow-back, no note and an inactivity reason", () => {
  const t0 = Date.UTC(2026, 11, 4);
  const base = { following: true, followedBy: false, posts: 500 };
  const quiet = { b: 500, s: t0, p: 500, t: t0 + 30 * DAY };
  assert.equal(C.cleanupInfo(base).candidate, false);
  const few = C.cleanupInfo({ ...base, posts: 3, originalBio: "", defaultAvatar: true });
  assert.equal(few.candidate, true);
  assert.deepEqual(few.reasons.map((r) => r.text), ["发帖 3 条"]);
  assert.deepEqual(few.hints, ["无简介", "默认头像"]);
  assert.deepEqual(
    C.cleanupInfo({ ...base, activity: quiet }).reasons.map((r) => r.type),
    ["quiet"],
  );
  for (const blocked of [
    { followedBy: true },
    { followedBy: undefined },
    { following: false },
    { following: undefined },
    { note: "老朋友" },
  ])
    assert.equal(
      C.cleanupInfo({ ...base, posts: 0, ...blocked }).candidate,
      false,
      JSON.stringify(blocked),
    );
  const users = [
    { handle: "few", ...base, posts: 2 },
    { handle: "quiet", ...base, activity: quiet },
    { handle: "active", ...base },
    { handle: "mutual", ...base, posts: 0, followedBy: true },
  ];
  const names = (cleanup) =>
    C.filterUsers(users, { cleanup }).users.map((u) => u.handle);
  assert.deepEqual(names("all"), ["few", "quiet", "active", "mutual"]);
  assert.deepEqual(names("candidates"), ["few", "quiet"]);
  assert.deepEqual(names("few-posts"), ["few"]);
  assert.deepEqual(names("quiet"), ["quiet"]);
});

test("unfollow pacing counts a rolling 24 hours and a 15-minute burst", () => {
  const now = Date.UTC(2026, 11, 4, 12);
  const log = [
    { h: "a", t: now - 25 * 60 * 60 * 1000 },
    { h: "b", t: now - 2 * 60 * 60 * 1000 },
    { h: "c", t: now - 10 * 60 * 1000 },
    { h: "d", t: now - 60 * 1000 },
    { h: "e", t: "bad" },
  ];
  assert.deepEqual(C.unfollowCounts(log, now), { day: 3, burst: 2 });
  assert.deepEqual(C.unfollowCounts(null, now), { day: 0, burst: 0 });
});
