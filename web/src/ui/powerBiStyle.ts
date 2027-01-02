import type { PowerBiStyle } from '../core/powerBiTheme';
import { KIND_PATHS } from './Icon';
import { DEPTH_COLORS, DEPTH_WIDTHS, PALETTE, PLAIN_EDGE, WARNING } from './labels';

/** Aspect de l'outil, pour le rapport Power BI. */
export const POWER_BI_STYLE: PowerBiStyle = {
  palette: PALETTE,
  warning: WARNING,
  plainEdge: PLAIN_EDGE,
  depthColors: DEPTH_COLORS,
  depthWidths: DEPTH_WIDTHS,
  icons: KIND_PATHS,
};
