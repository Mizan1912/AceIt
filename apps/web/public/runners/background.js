/* global CapacitorKV, CapacitorNotifications */
// AceIt background check (Android app). Runs every ~30 minutes even when the
// app is closed, and once each time the app opens. No Firebase: the phone asks
// your own server what to show.
//
// - Prayer times for the next days: scheduled at the exact minute with the
//   prayer sound (channel "prayer").
// - Exam Radar changes and due study reminders: shown once each.

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h % 2000000000) + 1000;
}

function seenList() {
  try {
    return JSON.parse(CapacitorKV.get("seen").value || "[]");
  } catch {
    return [];
  }
}

async function check() {
  const server = (CapacitorKV.get("server") || {}).value;
  const token = (CapacitorKV.get("token") || {}).value;
  if (!server) return "no server yet";
  const res = await fetch(server + "/api/phone/alerts", {
    headers: token ? { Authorization: "Bearer " + token, "x-studyos-app": "1" } : { "x-studyos-app": "1" },
  });
  if (!res.ok) return "server said " + res.status;
  const d = await res.json();
  const seen = seenList();
  const out = [];
  for (const p of d.prayers || []) {
    if (seen.indexOf(p.id) >= 0) continue;
    seen.push(p.id);
    out.push({
      id: hash(p.id),
      title: p.title,
      body: p.body,
      scheduleAt: new Date(p.at),
      channelId: "prayer",
      autoCancel: true,
    });
  }
  if (d.notificationsOn !== false) {
    for (const n of (d.radar || []).concat(d.reminders || [])) {
      if (seen.indexOf(n.id) >= 0) continue;
      seen.push(n.id);
      out.push({
        id: hash(n.id),
        title: n.title,
        body: n.body,
        scheduleAt: new Date(Date.now() + 2000),
        channelId: n.id.indexOf("radar-") === 0 ? "radar" : "study",
        extra: { link: n.link || "/" },
        autoCancel: true,
      });
    }
  }
  if (out.length) CapacitorNotifications.schedule(out);
  CapacitorKV.set("seen", JSON.stringify(seen.slice(-300)));
  return out.length + " scheduled";
}

addEventListener("check", async (resolve, reject) => {
  try {
    resolve({ result: await check() });
  } catch (e) {
    reject(e);
  }
});

// The app passes its server address and sign-in token here when they change.
addEventListener("configure", (resolve, reject, args) => {
  try {
    if (args && args.server) CapacitorKV.set("server", args.server);
    if (args && typeof args.token === "string") CapacitorKV.set("token", args.token);
    resolve();
  } catch (e) {
    reject(e);
  }
});
