"use strict";

var recognize = require("./recognize");

function validCode(code) {
  return typeof code === "string" && /^[a-f0-9]{32}$/.test(code);
}

function createFriendHunt(wxObj, config, daily, storage) {
  if (!config || config.backend !== "cloud" || !config.directPhoto ||
      !wxObj || !wxObj.cloud || typeof wxObj.cloud.callFunction !== "function") return null;

  var pending = "";
  function receive(options, screen) {
    var code = options && options.query && options.query.hunt;
    if (!validCode(code)) return;
    pending = screen && (code === screen.invite || code === screen.friendCode) ? "" : code;
  }
  try {
    if (typeof wxObj.getLaunchOptionsSync === "function") receive(wxObj.getLaunchOptionsSync());
  } catch (e) { /* 正常进入游戏 */ }

  function takeInvite() {
    var code = pending;
    pending = "";
    return code;
  }

  // 只保留当天未获回执的确认请求，重连时不重传照片或重新识别。
  var queueKey = "baos_hunt_receipts_v1";
  var queue = null;
  if (storage && storage.registerPlainKey) storage.registerPlainKey(queueKey);

  function saveQueue() {
    try { if (storage) storage.setItem(queueKey, JSON.stringify(queue)); } catch (e) { /* 内存中继续重试 */ }
  }

  function pendingReceipts() {
    if (!queue) {
      queue = [];
      try {
        var saved = JSON.parse(storage.getItem(queueKey) || "[]");
        if (Array.isArray(saved)) saved.forEach(function (item) {
          if (!item || !validCode(item.spendId)) return;
          var row = { date: item.date, spendId: item.spendId, friendAction: item.friendAction };
          if (row.friendAction === "spend" && validCode(item.credit)) row.credit = item.credit;
          else if (row.friendAction !== "confirm") return;
          queue.push(row);
        });
      } catch (e) { /* 没有可恢复的回执 */ }
    }
    var date = daily.today();
    var current = queue.filter(function (item) { return item.date === date; });
    if (queue.length !== current.length) { queue = current; saveQueue(); }
    return queue;
  }

  function submit(receipt) {
    var request = { friendAction: receipt.friendAction, spendId: receipt.spendId };
    if (receipt.credit) request.credit = receipt.credit;
    return recognize.friendStatus(wxObj, config, request, 2000);
  }

  function confirm(receipt, date) {
    return submit(receipt).then(function (res) {
      return res || submit(receipt);
    }).then(function (res) {
      if (!res && date === daily.today()) {
        pendingReceipts().push(Object.assign({ date: date }, receipt));
        saveQueue();
      }
      return res;
    });
  }

  var syncing = null;
  function retryReceipts() {
    if (syncing) return syncing;
    var batch = pendingReceipts().slice();
    if (!batch.length) return Promise.resolve();
    syncing = Promise.all(batch.map(submit)).then(function (results) {
      syncing = null;
      queue = queue.filter(function (item) {
        var i = batch.indexOf(item);
        return i < 0 || !results[i];
      });
      saveQueue();
    });
    return syncing;
  }

  var inFlight = {};
  var latest = 0;

  function status(code, balanceOnly) {
    var action = balanceOnly ? "balance" : code ? "check" : "host";
    var key = daily.today() + action + (code || "");
    if (inFlight[key]) return inFlight[key];
    var seq = ++latest;
    var version = daily.balanceVersion();
    var request = { friendAction: action };
    if (code) request.friendCode = code;
    var promise = retryReceipts().then(function () {
      return recognize.friendStatus(wxObj, config, request);
    }).then(function (res) {
      delete inFlight[key];
      if (!res || res.date !== daily.today() || !Number.isSafeInteger(res.balance) || res.balance < 0) return { state: "failed" };
      // 迟到的查询不能把已用掉的次数加回来。
      if (seq === latest && version === daily.balanceVersion() &&
          !pendingReceipts().some(function (row) { return row.friendAction === "spend"; })) {
        daily.setFriendBalance(res.balance, res.date);
      }
      if (balanceOnly || (code && ["join", "done", "self", "expired"].indexOf(res.state) >= 0)) return res;
      if (!code && res.state === "open" && validCode(res.code)) return res;
      return { state: "failed" };
    });
    inFlight[key] = promise;
    return promise;
  }

  return { receive: receive, takeInvite: takeInvite, status: status, confirm: confirm };
}

module.exports = { createFriendHunt: createFriendHunt };
