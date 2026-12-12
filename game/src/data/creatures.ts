/** 角色配置（来自 docs/02-内容设定表.md）。角色图采用第 15 版彩色涂鸦。 */

export type Rarity = "N" | "R" | "SR" | "SSR";
export type Scene = "subway" | "office" | "home" | "street" | "unknown";
export type Series = "地铁" | "办公室" | "居家" | "马路" | "每周限定";

export interface Creature {
  id: string;
  no: string;
  name: string;
  series: Series;
  rarity: Rarity;
  scenes: Scene[];
  /** 环境属性贴合度（抽怪）；scenes 仅用于未收录提示等展示 */
  attributes?: Record<string, number>;
  triggerObjects?: string[];
  flavorText: string;
  imageDesc: string;
  image: string;
  isLimited?: boolean;
}

export const SCENE_LABEL: Record<Scene, string> = {
  subway: "地铁",
  office: "办公室",
  home: "家",
  street: "马路",
  unknown: "无法判断",
};

export const SERIES_ORDER: Series[] = ["地铁", "办公室", "居家", "马路", "每周限定"];

export const RARITY_SPAWN_WEIGHT: Record<Rarity, number> = {
  N: 60,
  R: 27,
  SR: 10,
  SSR: 3,
};

export const CATCH_ZONE_RATIO: Record<Rarity, number> = {
  N: 0.5,
  R: 0.35,
  SR: 0.22,
  SSR: 0.12,
};

export const CREATURES: Creature[] = [
  {
    id: "dianche-zhi-lang",
    no: "No.001",
    name: "颠车之狼",
    series: "地铁",
    rarity: "SSR",
    scenes: ["subway"],
    attributes: { "地铁": 3, "吊环": 3, "拥挤": 2 },
    flavorText: "早高峰的王，晃到怀疑狼生。",
    imageDesc: "穿风衣、戴耳机、抓着地铁吊环、一脸生无可恋的狼",
    image: "doodle/dianche-zhi-lang.jpg",
  },
  {
    id: "diaohuan-hou",
    no: "No.002",
    name: "吊环猴",
    series: "地铁",
    rarity: "N",
    scenes: ["subway"],
    attributes: { "地铁": 3, "吊环": 3, "手机": 2 },
    flavorText: "站着也能刷完一条视频。",
    imageDesc: "单手抓吊环、另一只手刷手机的猴子",
    image: "doodle/diaohuan-hou.jpg",
  },
  {
    id: "rangzuo-ciwei",
    no: "No.003",
    name: "让座刺猬",
    series: "地铁",
    rarity: "R",
    scenes: ["subway"],
    attributes: { "地铁": 3, "座位": 3 },
    flavorText: "坐我这儿吧，我不扎人。",
    imageDesc: "背着尖刺、主动让出座位的刺猬",
    image: "doodle/rangzuo-ciwei.jpg",
  },
  {
    id: "niu-ma",
    no: "No.004",
    name: "牛马",
    series: "办公室",
    rarity: "N",
    scenes: ["office"],
    attributes: { "工位": 3, "文件": 3, "工牌": 2, "办公室": 1 },
    flavorText: "周一到周五，牛马不停蹄。",
    imageDesc: "牛头马身、挂工牌、背着一摞文件",
    image: "doodle/niu-ma.jpg",
  },
  {
    id: "shangsi-gou",
    no: "No.005",
    name: "上司狗",
    series: "办公室",
    rarity: "R",
    scenes: ["office"],
    attributes: { "领带": 3, "文件": 2, "工位": 2, "办公室": 2 },
    flavorText: "这个需求很简单，今晚能上线吧？",
    imageDesc: "戴领带、叼着文件夹、表情严肃的狗",
    image: "doodle/shangsi-gou.jpg",
  },
  {
    id: "plus-1",
    no: "No.006",
    name: "+1",
    series: "办公室",
    rarity: "R",
    scenes: ["office"],
    attributes: { "工位": 3, "办公室": 2, "工牌": 2 },
    flavorText: "你的领导还有领导。",
    imageDesc: "胸前挂着 +1 牌子的仓鼠",
    image: "doodle/plus-1.jpg",
  },
  {
    id: "plus-2",
    no: "No.007",
    name: "+2",
    series: "办公室",
    rarity: "SR",
    scenes: ["office"],
    attributes: { "工位": 3, "办公室": 2 },
    flavorText: "听说过我，但没见过我。",
    imageDesc: "挂着 +2 牌子、戴眼镜的动物",
    image: "doodle/plus-2.jpg",
  },
  {
    id: "zongcai",
    no: "No.008",
    name: "总裁",
    series: "办公室",
    rarity: "SSR",
    scenes: ["office"],
    attributes: { "老板办公室": 3, "老板椅": 3, "西装": 2, "办公室": 1 },
    flavorText: "格局打开。",
    imageDesc: "穿西装、坐老板椅、端着咖啡的狮子",
    image: "doodle/zongcai.jpg",
  },
  {
    id: "caiwu",
    no: "No.009",
    name: "财务",
    series: "办公室",
    rarity: "SR",
    scenes: ["office"],
    attributes: { "计算器": 3, "发票": 3, "办公室": 2 },
    flavorText: "这张发票不合规。",
    imageDesc: "戴袖套、抱着计算器的猫头鹰",
    image: "doodle/caiwu.jpg",
  },
  {
    id: "huiyi-ge",
    no: "No.010",
    name: "会议鸽",
    series: "办公室",
    rarity: "N",
    scenes: ["office"],
    attributes: { "会议室": 3, "办公室": 1 },
    flavorText: "同意同意，散会散会。",
    imageDesc: "在会议室里不停点头的鸽子",
    image: "doodle/huiyi-ge.jpg",
  },
  {
    id: "waimai-hou",
    no: "No.011",
    name: "外卖猴",
    series: "居家",
    rarity: "N",
    scenes: ["home"],
    attributes: { "外卖盒": 3, "家": 3, "睡衣": 2, "沙发": 2 },
    flavorText: "今天也是外卖养活的一天。",
    imageDesc: "穿着睡衣、抱着外卖盒、蹲在沙发上的猴子",
    image: "doodle/waimai-hou.jpg",
  },
  {
    id: "tiedan-jiche-xia",
    no: "No.012",
    name: "铁胆机车虾",
    series: "居家",
    rarity: "SR",
    scenes: ["home", "street", "office", "subway"],
    triggerObjects: ["delivery_rider"],
    attributes: { "外卖": 3 },
    flavorText: "风雨无阻，使命必达！",
    imageDesc: "戴头盔、骑电动车、背着外卖箱的虾",
    image: "doodle/tiedan-jiche-xia.jpg",
  },
  {
    id: "shafa-tudou-mao",
    no: "No.013",
    name: "沙发土豆猫",
    series: "居家",
    rarity: "N",
    scenes: ["home"],
    attributes: { "沙发": 3, "薯片": 3, "家": 3 },
    flavorText: "周末的终极形态。",
    imageDesc: "瘫在沙发上、抱着薯片的猫",
    image: "doodle/shafa-tudou-mao.jpg",
  },
  {
    id: "duli-nvxing",
    no: "No.014",
    name: "独立女性",
    series: "马路",
    rarity: "SR",
    scenes: ["street"],
    attributes: { "购物袋": 3, "商场": 2, "马路": 2 },
    flavorText: "我自己就能搞定。",
    imageDesc: "戴墨镜、拎着购物袋、气场十足的猫",
    image: "doodle/duli-nvxing.jpg",
  },
  {
    id: "zhaopai-hr",
    no: "No.015",
    name: "招牌 HR",
    series: "马路",
    rarity: "R",
    scenes: ["street"],
    attributes: { "招聘招牌": 3, "马路": 1 },
    flavorText: "我们这边薪资是有竞争力的。",
    imageDesc: "站在招聘招牌旁、拿着简历夹的狐狸",
    image: "doodle/zhaopai-hr.jpg",
  },
  {
    id: "fangdai-long",
    no: "No.016",
    name: "房贷龙",
    series: "马路",
    rarity: "SSR",
    scenes: ["street"],
    attributes: { "房子": 3, "住宅区": 2, "马路": 2 },
    flavorText: "三十年，稳稳的。",
    imageDesc: "背着一座小房子、气喘吁吁往前爬的龙",
    image: "doodle/fangdai-long.jpg",
  },
  {
    id: "gumin-lv",
    no: "No.017",
    name: "股民绿",
    series: "马路",
    rarity: "R",
    scenes: ["street"],
    attributes: { "马路": 1 },
    flavorText: "又绿了。",
    imageDesc: "全身绿色、盯着手机 K 线的动物",
    image: "doodle/gumin-lv.jpg",
  },
  {
    id: "gumin-hong",
    no: "No.018",
    name: "股民红",
    series: "马路",
    rarity: "R",
    scenes: ["street"],
    attributes: { "马路": 1 },
    flavorText: "终于红了！",
    imageDesc: "全身红色、举着小红旗的动物",
    image: "doodle/gumin-hong.jpg",
  },
  {
    id: "mabao-nan",
    no: "No.019",
    name: "妈宝男",
    series: "马路",
    rarity: "R",
    scenes: ["street"],
    attributes: { "毛衣": 2, "便当": 2, "马路": 1 },
    flavorText: "妈说了，外面冷。",
    imageDesc: "背着毛衣、拿着便当的兔子",
    image: "doodle/mabao-nan.jpg",
  },
  {
    id: "lukou-ge",
    no: "No.020",
    name: "路口鸽",
    series: "马路",
    rarity: "N",
    scenes: ["street"],
    attributes: { "路口": 3, "红绿灯": 3, "马路": 2 },
    flavorText: "走还是不走？",
    imageDesc: "在红绿灯前犹豫不决的鸽子",
    image: "doodle/lukou-ge.jpg",
  },
  {
    id: "shengdan-niuma",
    no: "No.021",
    name: "圣诞牛马",
    series: "每周限定",
    rarity: "SR",
    scenes: ["office"],
    flavorText: "加班也要过圣诞。",
    imageDesc: "戴圣诞帽的牛马（限定）",
    image: "doodle/shengdan-niuma.jpg",
    isLimited: true,
  },
];

export function getCreature(id: string): Creature | undefined {
  return CREATURES.find((c) => c.id === id);
}

export function creaturesBySeries(series: Series): Creature[] {
  return CREATURES.filter((c) => c.series === series);
}
