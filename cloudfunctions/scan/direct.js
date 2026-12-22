"use strict";

const core = require("./core");
const recent = new Map();
let nextSweep = 0;

// One warm instance can process concurrent calls. Never trust event-supplied identity.
async function scan(event, cloud, env, fetchImpl) {
  const user = cloud.getWXContext();
  if (!user || !user.OPENID || user.APPID !== env.SCAN_DIRECT_APPID) {
    return { statusCode: 403, error: "wechat_required" };
  }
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
  if (recent.get(user.OPENID) > now) return { statusCode: 429, error: "model_busy" };
  recent.set(user.OPENID, now + 3000);
  try {
    const out = await core.recognizeImage(Buffer.from(photo, "base64"), { env, fetch: fetchImpl, recentIds: event.recentIds });
    return Object.assign({ statusCode: out.status }, out.body);
  } catch {
    return { statusCode: 500, error: "server_error" };
  }
}

module.exports = { scan };
