import { createContext, useContext, useEffect, useState } from 'react';
import type { EdgeKind, NodeKind } from './model';

export type Scheme = 'light' | 'dark';

/**
 * Visual styles to compare. Colours come from IBM Carbon's categorical palettes (separate
 * light and dark sets tuned for contrast); each style decides how much of that colour it uses.
 *  - blueprint: IBM technical-diagram look: square corners, hairlines, mono kind tags, colour as a top rule
 *  - turbo: React Flow's "turbo" example: dark-first, gradient borders with a soft glow
 *  - minimal: monochrome boxes; colour only on edges and a small kind dot
 *  - bold: the xyflow look with thick borders in each kind's colour (default)
 *  - xyflow: React Flow's own xy-theme.css look (soft-shadow nodes, lilac groups, pink accent)
 */
export const STYLES = {
  bold: 'xyflow bold (coloured borders)',
  blueprint: 'Blueprint (technical)',
  turbo: 'Turbo (gradient glow)',
  minimal: 'Minimal (mono)',
  xyflow: 'xyflow default (xy-theme)',
} as const;
export type StyleName = keyof typeof STYLES;

export interface Palette {
  node: Record<NodeKind, string>;
  edge: Record<EdgeKind, string>;
  mixed: string;
}

export const PALETTES: Record<Scheme, Palette> = {
  light: {
    node: {
      client: '#525252',
      app: '#0f62fe',
      component: '#1192e8',
      lib: '#6f6f6f',
      db: '#198038',
      table: '#24a148',
      bus: '#ba4e00',
      topic: '#b28600',
      cdc: '#6929c4',
      orchestrator: '#9f1853',
      workflow: '#d02670',
      activity: '#ee538b',
      external: '#8d8d8d',
      tool: '#8e6a00',
    },
    edge: {
      http: '#0f62fe',
      grpc: '#1192e8',
      message: '#ba4e00',
      cdc: '#8a3ffc',
      sql: '#198038',
      workflow: '#d02670',
      call: '#6f6f6f',
      devtime: '#a8a8a8',
    },
    mixed: '#525252',
  },
  dark: {
    node: {
      client: '#c6c6c6',
      app: '#4589ff',
      component: '#33b1ff',
      lib: '#a8a8a8',
      db: '#42be65',
      table: '#6fdc8c',
      bus: '#ff832b',
      topic: '#f1c21b',
      cdc: '#a56eff',
      orchestrator: '#ff7eb6',
      workflow: '#ee5396',
      activity: '#ffafd2',
      external: '#8d8d8d',
      tool: '#d2a106',
    },
    edge: {
      http: '#78a9ff',
      grpc: '#33b1ff',
      message: '#ff832b',
      cdc: '#be95ff',
      sql: '#42be65',
      workflow: '#ff7eb6',
      call: '#a8a8a8',
      devtime: '#6f6f6f',
    },
    mixed: '#a8a8a8',
  },
};

/** Follows the OS light/dark preference live. */
export function useScheme(): Scheme {
  const query = '(prefers-color-scheme: dark)';
  const [scheme, setScheme] = useState<Scheme>(() => (matchMedia(query).matches ? 'dark' : 'light'));
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setScheme(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return scheme;
}

export const ThemeContext = createContext<{ scheme: Scheme; palette: Palette }>({
  scheme: 'light',
  palette: PALETTES.light,
});
export const useTheme = () => useContext(ThemeContext);
