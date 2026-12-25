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

// Event functions use their own CloudBase identity. Do not forward a client
// token or keep a database password in the game. Normal scans skip PG entirely.
let connection;
function database() {
  if (!connection) {
    const tcb = require("@cloudbase/node-sdk");
    const env = process.env.TCB_ENV || process.env.SCF_NAMESPACE;
    if (!env) throw new Error("missing CloudBase environment");
    connection = tcb.init({ env }).rdb();
  }
  return connection;
}

function checked(result) {
  if (!result || result.error) throw new Error("friend_hunts query failed");
  return result;
}

async function first(db, filter) {
  const result = await db.from("friend_hunts").select("*").match(filter).limit(1);
  return checked(result).data[0];
}

async function balance(db, owner, day) {
  const result = await db.from("friend_hunts").select("id", { count: "exact" })
    .match({ owner, day, state: "earned" }).limit(1);
  const { count } = checked(result);
  if (!Number.isSafeInteger(count)) throw new Error("missing friend_hunts count");
  return count;
}

async function insert(db, record) {
  checked(await db.from("friend_hunts").insert(record));
}

// These transitions always include the primary key and expected state.
// Returning the changed key distinguishes a race from a database error.
async function update(db, filter, values) {
  const result = await db.from("friend_hunts").update(values).match(filter).select("id");
  return checked(result).data.length === 1;
}

// Concurrent opens may race on the same id. Never replace an existing state.
async function ensure(cards, record) {
  const filter = { id: record.id };
  const existing = await first(cards, filter);
  if (existing) return existing;
  try {
    await insert(cards, record);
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
  if (!await first(cards, { id: code, state: "invite" })) return null;
  return ensure(cards, {
    id: key(["visit", code, user.APPID, user.OPENID, date]),
    owner: code, day: date, state: "opened"
  });
}

async function status(event, db, user) {
  const owner = inviteId(user);
  const code = event.friendCode;
  try {
    const cards = db || database();
    const response = { statusCode: 200, date: today() };
    if (event.friendAction === "host") {
      await ensure(cards, { id: owner, state: "invite" });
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
    response.balance = await balance(cards, owner, response.date);
    return response;
  } catch {
    return { statusCode: 503, error: "hunt_unavailable" };
  }
}

async function nextCredit(db, user, date) {
  const cards = db || database();
  const row = await first(cards, { owner: inviteId(user), day: date, state: "earned" });
  return row && row.id;
}

// Only a successful server-side scan can issue a receipt. Until the game
// accepts the result, neither player's balance changes.
async function prepare(db, user, date, credit, code) {
  const cards = db || database();
  let target = "", huntResult;
  if (code) {
    try {
      const row = await visit(cards, code, user, date);
      if (row && row.state === "opened") target = row.id;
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
  await insert(cards, {
    id: spendId, state: "receipt", owner: inviteId(user), day: date,
    initial, selected: initial, target
  });
  result.spendId = spendId;
  if (credit) result.friendCredit = credit;
  return result;
}

// All retries of one receipt follow the same selected credit. Only switch
// after proving a different receipt consumed it. A conditional update on
// the receipt prevents concurrent retries from charging separate credits.
async function debit(cards, receipt) {
  const { owner, day, id: spendId } = receipt;
  const available = { owner, day, state: "earned" };
  let selected = receipt.selected;
  while (selected) {
    if (await update(cards, { ...available, id: selected }, { state: "spent", spend_id: spendId })) return true;
    const spent = await first(cards, { id: selected, owner, day, state: "spent" });
    if (!spent) throw new Error("credit state unavailable");
    if (spent.spend_id === spendId) return true;
    const next = await first(cards, available);
    if (next && next.id === selected) throw new Error("credit update not visible");
    const replacement = next ? next.id : "";
    const filter = { id: spendId, owner, day, state: "receipt" };
    const swapped = await update(cards, { ...filter, selected }, { selected: replacement });
    selected = swapped ? replacement : (await first(cards, filter)).selected;
  }
  return false;
}

async function confirm(cards, owner, event) {
  const initial = event.friendAction === "spend" ? event.credit : "";
  const receipt = await first(cards, { id: event.spendId, owner, initial, state: "receipt" });
  const changed = { statusCode: 200, state: "changed" };
  if (!receipt) return changed;
  // A scan crossing midnight keeps its result, never today's credit or visit.
  const { day: date, target } = receipt;
  if (date !== today()) return { ...changed, expired: true, date };
  if (initial && !await debit(cards, receipt)) return changed;

  const result = { statusCode: 200, state: initial ? "spent" : "confirmed", date };
  if (target) {
    const filter = { id: target, day: date };
    const granted = await update(cards, { ...filter, state: "opened" },
      { state: "earned", granted_by: receipt.id });
    const completed = granted || await first(cards, { ...filter, granted_by: receipt.id });
    result.huntResult = completed ? "completed" : "closed";
  }
  if (initial) result.balance = await balance(cards, owner, date);
  return result;
}

module.exports = { status, prepare, nextCredit, today };
