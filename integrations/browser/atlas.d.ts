export interface AtlasBundle {
  manifest: object;
  files: Record<string, Uint8Array>;
}

/** Mount one self-contained adaptive player. Destroy it before replacing the bundle. */
export function mountGame(element: HTMLElement, bundle?: AtlasBundle): { destroy(): void };
