/// <reference types="vite/client" />
import {
  NO_COMPATIBLE_PACK_MESSAGE,
  createEffectPackRegistry,
  type EffectPack,
} from "@pocket-party/effects";

const rawPackModules = import.meta.glob<string>(
  "../../../packages/effects/packs/*.yaml",
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

const registry = createEffectPackRegistry(rawPackModules);

export { NO_COMPATIBLE_PACK_MESSAGE };

export function matchBundledEffectPack(romSha256: string): EffectPack | null {
  return registry.match(romSha256);
}

export function listBundledEffectPacks(): readonly EffectPack[] {
  return registry.packs;
}
