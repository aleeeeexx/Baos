import type { Creature } from "../data/creatures";

export function creatureSrc(creature: Creature): string {
  return "/" + creature.image;
}
