"use strict";

const core = require("./core");
const friendHunt = require("./friendHunt");
const recent = new Map();
let nextSweep = 0;

// One warm instance can process concurrent calls. Never trust event-supplied identity.
async function scan(event, cloud, env, fetchImpl, huntDb) {
  const user = cloud.getWXContext();
  if (!user || !user.OPENID || user.APPID !== env.SCAN_DIRECT_APPID) {
    return { statusCode: 403, error: "wechat_required" };
  }
  if (event.friendAction !== undefined) return friendHunt.status(event, huntDb, user);
  const photo = event.photo;
  if (typeof photo !== "string" || !photo.length || photo.length > 983040 ||
      photo.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) {
    return { statusCode: 400, error: "bad_image" };
  }
  const now = Date.now();
  if (now >= nextSweep) {
    for (const [id, expiry] of recent) if (expiry <= now) recent.delete(id);
    nextSweep = now + 60000;
  }
  // One extra credit scan may wait for the next slot on this instance.
  // Reserve the slot before awaiting anything and keep the 3-second spacing.
  const wait = Math.max(0, (recent.get(user.OPENID) || 0) - now);
  if (wait && (event.useFriendScan !== true || wait > 3000)) {
    return { statusCode: 429, error: "model_busy" };
  }
  recent.set(user.OPENID, now + wait + 3000);
  try {
    const date = friendHunt.today(now);
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    const credit = event.useFriendScan === true ? await friendHunt.nextCredit(huntDb, user, date) : null;
    if (event.useFriendScan === true && !credit) return { statusCode: 409, error: "friend_balance_empty" };
    const out = await core.recognizeImage(Buffer.from(photo, "base64"), { env, fetch: fetchImpl, recentIds: event.recentIds });
    const result = Object.assign({ statusCode: out.status }, out.body);
    const encounter = out.status === 200 && typeof result.creatureId === "string";
    const blurry = out.status === 200 && result.creatureId === null && result.environment === "无法判断";
    if (credit || event.friendCode) result.scanDate = date;
    if ((credit && (encounter || blurry)) || (event.friendCode && encounter)) {
      try {
        const receipt = await friendHunt.prepare(huntDb, user, date, credit, encounter && event.friendCode);
        Object.assign(result, receipt);
      } catch {
        if (credit) return { statusCode: 503, error: "hunt_unavailable" };
        result.huntResult = "unavailable";
      }
    }
    return result;
  } catch {
    return { statusCode: 500, error: "server_error" };
  }
}

module.exports = { scan };
