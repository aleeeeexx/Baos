"use strict";

// 云函数独立部署。本地后端也使用这里的提示词和校验规则。
function anchorPrompt(base) {
  var lines = base.split("\n");
  var schema = lines.pop();
  lines.push(
    "- anchors：仅标注可见键盘 keyboard、地铁吊环 strap、沙发 sofa。不确定或无法判断环境时返回空数组。不要把标注写入 objects。",
    "- 每项形如 {\"kind\":\"keyboard\",\"box\":[0.18,0.55,0.82,0.78],\"confidence\":0.91}。box 以方向校正后上传图的左上角为原点，依次为左、上、右、下，向右向下递增，坐标和置信度均在 0 到 1 之间。",
    schema.replace(/}$/, ',"anchors":[]}')
  );
  return lines.join("\n");
}

function withAnchors(result, raw) {
  if (!Array.isArray(raw)) return result;
  var anchors = [];
  for (var item of raw) {
    if (!item || !["keyboard", "strap", "sofa"].includes(item.kind)) continue;
    var box = item.box;
    if (!Array.isArray(box) || box.length !== 4) continue;
    var x = box[0], y = box[1], right = box[2], bottom = box[3];
    if (![x, y, right, bottom, item.confidence].every(inUnitRange)) continue;
    if (right <= x || bottom <= y) continue;
    anchors.push({ kind: item.kind, box: [x, y, right, bottom], confidence: item.confidence });
  }
  if (anchors.length) result.anchors = anchors;
  return result;
}

function inUnitRange(n) {
  return Number.isFinite(n) && n >= 0 && n <= 1;
}

module.exports = { anchorPrompt: anchorPrompt, withAnchors: withAnchors };
