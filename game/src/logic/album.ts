import { CREATURES, type Scene } from "../data/creatures";

export interface OwnedEntry {
  creatureId: string;
  count: number;
  firstCaughtAt: number;
  firstCaughtScene: Scene;
}

const KEY = "baos_album_v1";

export function loadAlbum(): Record<string, OwnedEntry> {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Record<string, OwnedEntry>;
  } catch {
    /* ignore */
  }
  return {};
}

export function saveAlbum(album: Record<string, OwnedEntry>) {
  localStorage.setItem(KEY, JSON.stringify(album));
}

export function addCatch(creatureId: string, scene: Scene): OwnedEntry {
  const album = loadAlbum();
  const prev = album[creatureId];
  if (prev) {
    prev.count += 1;
    saveAlbum(album);
    return prev;
  }
  const entry: OwnedEntry = {
    creatureId,
    count: 1,
    firstCaughtAt: Date.now(),
    firstCaughtScene: scene,
  };
  album[creatureId] = entry;
  saveAlbum(album);
  return entry;
}

export function ownedCount(): number {
  return Object.keys(loadAlbum()).length;
}

export function progressText(): string {
  return ownedCount() + " / " + CREATURES.length;
}
