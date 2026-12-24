"use strict";

const { createHash, randomBytes } = require("crypto");

function today(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}

function key(parts) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

function inviteId(user) {
  return key(["invite", user.APPID, user.OPENID]);
}

function validId(id) {
  return typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
}

async function first(cards, filter) {
  return (await cards.where(filter).limit(1).get()).data[0];
}

// Concurrent opens may race on the same _id. Never replace an existing state.
async function ensure(cards, record) {
  const filter = { _id: record._id };
  const existing = await first(cards, filter);
  if (existing) return existing;
  try {
    await cards.add({ data: record });
    return record;
  } catch (err) {
    const other = await first(cards, filter);
    if (!other) throw err;
    return other;
  }
}

// One visit per host / guest / Beijing day. The same invitation stays usable
// for other guests and on later days. No raw account IDs leave this function.
async function visit(cards, code, user, date = today()) {
  if (!validId(code) || code === inviteId(user)) return null;
  if (!await first(cards, { _id: code, state: "invite" })) return null;
  return ensure(cards, {
    _id: key(["visit", code, user.APPID, user.OPENID, date]),
    owner: code, date, state: "opened"
  });
}

async function status(event, cloud, user) {
  const owner = inviteId(user);
  const code = event.friendCode;
  try {
    const cards = cloud.database().collection("friend_hunts");
    const response = { statusCode: 200, date: today() };
    const available = { owner, date: response.date, state: "earned" };
    if (event.friendAction === "host") {
      await ensure(cards, { _id: owner, state: "invite" });
      response.state = "open";
      response.code = owner;
    } else if (event.friendAction === "check" && validId(code)) {
      const row = await visit(cards, code, user, response.date);
      response.state = code === owner ? "self" : !row ? "expired" : row.state === "opened" ? "join" : "done";
    } else if (validId(event.spendId) && (event.friendAction === "confirm" ||
               (event.friendAction === "spend" && validId(event.credit)))) {
      return await confirm(cards, owner, event);
    } else if (event.friendAction === "balance") {
      response.state = "balance";
    } else {
      return { statusCode: 400, error: "bad_request" };
    }
    response.balance = (await cards.where(available).count()).total;
    return response;
  } catch {
    return { statusCode: 503, error: "hunt_unavailable" };
  }
}

async function nextCredit(cloud, user, date) {
  const cards = cloud.database().collection("friend_hunts");
  const row = await first(cards, { owner: inviteId(user), date, state: "earned" });
  return row && row._id;
}

// Only a successful server-side scan can issue a receipt. Until the game
// accepts the result, neither player's balance changes.
async function prepare(cloud, user, date, credit, code) {
  const cards = cloud.database().collection("friend_hunts");
  let target = "", huntResult;
  if (code) {
    try {
      const row = await visit(cards, code, user, date);
      if (row && row.state === "opened") target = row._id;
      else huntResult = "closed";
    } catch {
      huntResult = "unavailable";
    }
  }
  const result = {};
  if (huntResult) result.huntResult = huntResult;
  if (!credit && !target) return result;
  const spendId = randomBytes(16).toString("hex");
  const initial = credit || "";
  await cards.add({ data: {
    _id: spendId, state: "receipt", owner: inviteId(user), date,
    initial, selected: initial, target
  } });
  result.spendId = spendId;
  if (credit) result.friendCredit = credit;
  return result;
}

// All retries of one receipt follow the same selected credit. Only switch
// after proving a different receipt consumed it. A conditional update on
// the receipt prevents concurrent retries from charging separate credits.
async function debit(cards, receipt) {
  const { owner, date, _id: spendId } = receipt;
  const available = { owner, date, state: "earned" };
  let selected = receipt.selected;
  while (selected) {
    const res = await cards.where({ ...available, _id: selected })
      .update({ data: { state: "spent", spendId } });
    if (res.stats.updated === 1) return true;
    const spent = await first(cards, { _id: selected, owner, date, state: "spent" });
    if (!spent) throw new Error("credit state unavailable");
    if (spent.spendId === spendId) return true;
    const next = await first(cards, available);
    if (next && next._id === selected) throw new Error("credit update not visible");
    const replacement = next ? next._id : "";
    const filter = { _id: spendId, owner, date, state: "receipt" };
    const swap = await cards.where({ ...filter, selected }).update({ data: { selected: replacement } });
    selected = swap.stats.updated === 1 ? replacement : (await first(cards, filter)).selected;
  }
  return false;
}

async function confirm(cards, owner, event) {
  const initial = event.friendAction === "spend" ? event.credit : "";
  const receipt = await first(cards, { _id: event.spendId, owner, initial, state: "receipt" });
  const changed = { statusCode: 200, state: "changed" };
  if (!receipt) return changed;
  // A scan crossing midnight keeps its result, never today's credit or visit.
  const { date, target } = receipt;
  if (date !== today()) return { ...changed, expired: true, date };
  if (initial && !await debit(cards, receipt)) return changed;

  const result = { statusCode: 200, state: initial ? "spent" : "confirmed", date };
  if (target) {
    const filter = { _id: target, date };
    const grant = await cards.where({ ...filter, state: "opened" })
      .update({ data: { state: "earned", grantedBy: receipt._id } });
    const completed = grant.stats.updated === 1 || await first(cards, { ...filter, grantedBy: receipt._id });
    result.huntResult = completed ? "completed" : "closed";
  }
  if (initial) result.balance = (await cards.where({ owner, date, state: "earned" }).count()).total;
  return result;
}

module.exports = { status, prepare, nextCredit, today };
