/**
 * Type declarations for the zh-TW build-time translation plugin.
 */
import type { Plugin } from 'vite';

export declare function zhTW(): Plugin;
export declare function loadTable(): Record<string, string>;
export declare function translateVue(
  src: string,
  file: string,
): { code: string; hits: number; misses: string[] };

declare const _default: Plugin;
export default _default;
