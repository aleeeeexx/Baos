import type { Creature } from "../data/creatures";

const COLORS = ["#6bcB77", "#ff6b6b", "#4ecdc4", "#ffe66d", "#a29bfe", "#fd79a8", "#74b9ff", "#e17055"];

/** 无图角色：生成同风格粗线平涂的简易占位图（标注占位） */
export function placeholderDataUrl(creature: Creature): string {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const bg = COLORS[Math.abs(hash(creature.id)) % COLORS.length]!;
  ctx.fillStyle = "#2a2233";
  ctx.fillRect(0, 0, 384, 512);
  // body
  ctx.fillStyle = bg;
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 6;
  roundRect(ctx, 72, 140, 240, 260, 40);
  ctx.fill();
  ctx.stroke();
  // head
  ctx.beginPath();
  ctx.arc(192, 150, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // tired eyes
  ctx.fillStyle = "#111";
  ctx.beginPath();
  ctx.ellipse(162, 145, 14, 8, 0, 0, Math.PI * 2);
  ctx.ellipse(222, 145, 14, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(166, 147, 3, 0, Math.PI * 2);
  ctx.arc(226, 147, 3, 0, Math.PI * 2);
  ctx.fill();
  // mouth
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(172, 178);
  ctx.quadraticCurveTo(192, 168, 212, 178);
  ctx.stroke();
  // label
  ctx.fillStyle = "#f4efe8";
  ctx.font = "bold 28px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(creature.name, 192, 440);
  ctx.font = "16px sans-serif";
  ctx.fillStyle = "#ffd9a0";
  ctx.fillText("占位美术 · 后续替换", 192, 470);
  return canvas.toDataURL("image/png");
}

export function creatureSrc(creature: Creature): string {
  if (creature.image) return "/" + creature.image.replace(/^\/+/, "");
  return placeholderDataUrl(creature);
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
