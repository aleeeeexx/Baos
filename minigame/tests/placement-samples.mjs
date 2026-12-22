// Synthetic photo annotations. Boxes are in the orientation the player sees.
export const enabled = ["keyboard", "strap", "sofa"];
const subjects = [
  ["niu-ma", "办公室", "工位", 0, .52, .95, .50],
  ["diaohuan-hou", "地铁", "吊环", 0, .75, .28, .84],
  ["shafa-tudou-mao", "家", "沙发", .46, .52, .95, .68],
];

export function sample(index) {
  const positive = index < 30;
  const n = index % 10;
  const k = positive ? Math.floor(index / 10) : n % 3;
  const [id, environment, tag, random, contactX, contactY, surface] = subjects[k];
  const [width, height] = [[960,720],[720,960],[800,800],[1024,576],[576,1024]][n%5];
  const dx = (n-4.5)*.023, dy = ((n*7)%5-2)*.035;
  const [l,t,r,b] = [[.21,.53,.79,.77],[.445,.09,.555,.32],[.16,.38,.84,.85]][k];
  const box = [l+dx,t+dy,r+dx,b+dy];
  const anchor = { kind:enabled[k], confidence:positive ? .91 : .6, box };
  const anchors = !positive && n<5 ? [] : [anchor];
  return { index, id, width, height, random, positive, kind:enabled[k], box, contactX, contactY, surface,
    response:{ creatureId:id, reason:tag, environment, tags:[tag], objects:[], confidence:.95, anchors } };
}
