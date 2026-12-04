// Synthetic fixtures only. This file is never included in the extension.
// No browser-response metadata or new X requests are used by this preview.
const sampleProfiles = new Map([
  [
    "demo_alice",
    {
      verification: "blue",
      bioLanguage: "zh",
      following: false,
      followedBy: true,
    },
  ],
  [
    "demo_bob",
    {
      verification: "none",
      bioLanguage: "zh",
      following: true,
      followedBy: false,
      posts: 800,
    },
  ],
  [
    "demo_carol",
    {
      verification: "gold",
      bioLanguage: "non-zh",
      following: true,
      followedBy: true,
    },
  ],
  ["demo_unknown", { following: true, followedBy: false, posts: 3, defaultAvatar: true }],
  [
    "demo_dave",
    {
      verification: "grey",
      bioLanguage: "mixed",
      following: false,
      followedBy: false,
    },
  ],
]);
const sampleCache = new Map();
const sampleNotes = new Map([
  ["demo_alice", { text: "值得长期阅读 · AI 产品案例" }],
]);
let demoTimer;
const demoSchedule = () => {
  if (!demoTimer)
    demoTimer = setTimeout(() => {
      demoTimer = null;
      sampleFilter.update();
    }, 50);
};
// In-memory only: seeds a 30-day-old snapshot for demo_bob so the quiet filter has data.
const sampleActivity = createActivityStore({
  C: globalThis.__XFB_CORE_V1__,
  onChange: () => demoSchedule(),
});
sampleActivity.observe("demo_bob", 800, Date.now() - 30 * 86400000);
const sampleFilter = createListFilter({
  activity: sampleActivity,
  C: globalThis.__XFB_CORE_V1__,
  cache: sampleCache,
  noteMap: sampleNotes,
  schedule: demoSchedule,
  getProfile: (handle) => sampleProfiles.get(handle),
});
window.addEventListener("message", (event) => {
  if (
    event.source !== window ||
    event.origin !== location.origin ||
    event.data?.type !== "records"
  )
    return;
  for (const row of event.data.records || []) sampleCache.set(row.handle, row);
  demoSchedule();
});
demoSchedule();
