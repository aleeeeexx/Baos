import "../../../minigame/src/niuMaLasso.js";
import "../../../minigame/src/niuMaPop.js";

type Pen = CanvasRenderingContext2D;
declare global {
  var BaosNiuMaPop: {
    stir(ctx: Pen, x: number, y: number, time: number, reduced: boolean): void;
    appear(ctx: Pen, w: number, h: number, x: number, y: number, time: number, reduced: boolean, ending: number): void;
    blurAmount(ms: number): number;
  };
}

export const { stir, appear, blurAmount } = BaosNiuMaPop;
