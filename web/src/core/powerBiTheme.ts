import type { NodeKind } from './graph';
import { Depth } from './model';

/** Couleurs, épaisseurs et icônes viennent de l'interface, comme pour les autres exports. */
export interface PowerBiStyle {
  palette: Record<'ink' | 'ground' | 'muted' | 'soft' | 'sheet' | 'control' | 'frame' | 'hairline', string>;
  warning: Record<'line' | 'ground' | 'ink', string>;
  /** Attribution d'un rôle, appartenance à une équipe : aucune portée à montrer. */
  plainEdge: { color: string; width: number };
  depthColors: Record<Depth, string>;
  depthWidths: Record<Depth, number>;
  /** Tracé de chaque nature d'élément, dans un carré de 18. */
  icons: Record<NodeKind, string>;
}

/** Nom du fichier, et nom que Power BI affiche. Les deux doivent être égaux, extension comprise. */
export const THEME = 'AccessMap.json';
const SCHEMA = 'https://raw.githubusercontent.com/microsoft/powerbi-desktop-samples/main/Report%20Theme%20JSON%20Schema/reportThemeSchema-2.148.json';
const FONT = 'Segoe UI';
const STRONG = 'Segoe UI Semibold';

/**
 * Thème du rapport, d'après `styles.css` : des cadres blancs sur un fond vert pâle. Tout ce qui n'est pas propre à un visuel
 * est ici, pas dans le visuel : un visuel ajouté dans Power BI prend le même aspect.
 */
export function reportTheme({ palette, depthColors }: PowerBiStyle): object {
  const { ink, ground, muted, soft, sheet, control, frame, hairline } = palette;
  const fill = (color: string) => ({ solid: { color } });
  const text = (color: string, fontFamily: string, fontSize: number) => ({ fontColor: fill(color), fontFamily, fontSize });
  const framed = (color: string, radius: number) => [{ show: true, color: fill(color), radius, width: 1 }];
  const card = (backgroundColor: string) => ({
    backgroundColor: fill(backgroundColor),
    foregroundColor: fill(ink),
    borderColor: fill(frame),
    inputBoxColor: fill(sheet),
  });
  return {
    $schema: SCHEMA,
    name: THEME,
    dataColors: [Depth.Local, Depth.Global, Depth.Basic, Depth.Deep].map((depth) => depthColors[depth]).concat(muted, control, frame),
    foreground: ink,
    foregroundNeutralSecondary: muted,
    foregroundNeutralTertiary: control,
    background: sheet,
    backgroundLight: soft,
    backgroundNeutral: frame,
    tableAccent: ink,
    textClasses: {
      label: { fontFace: FONT, fontSize: 10, color: ink },
      title: { fontFace: STRONG, fontSize: 12, color: ink },
      header: { fontFace: STRONG, fontSize: 12, color: ink },
      callout: { fontFace: STRONG, fontSize: 28, color: ink },
    },
    visualStyles: {
      '*': {
        '*': {
          background: [{ show: true, color: fill(sheet), transparency: 0 }],
          border: framed(frame, 6),
          title: [{ ...text(ink, STRONG, 13), titleWrap: true }],
          subTitle: [{ ...text(muted, FONT, 10), titleWrap: true }],
          dropShadow: [{ show: false }],
        },
      },
      page: {
        '*': {
          background: [{ color: fill(ground), transparency: 0 }],
          outspace: [{ color: fill(ground), transparency: 0 }],
          outspacePane: [{ ...card(sheet), checkboxAndApplyColor: fill(ink) }],
          filterCard: [
            { $id: 'Applied', ...card(soft) },
            { $id: 'Available', ...card(sheet) },
          ],
        },
      },
      textbox: { '*': { background: [{ show: false }], border: [{ show: false }] } },
      slicer: {
        '*': {
          border: framed(control, 5),
          title: [text(muted, FONT, 10)],
          items: [{ fontColor: fill(ink), background: fill(sheet), fontFamily: FONT, textSize: 10 }],
          searchBox: [{ background: fill(sheet), borderColor: fill(control) }],
        },
      },
      actionButton: {
        '*': {
          background: [{ show: false }],
          border: [{ show: false }],
          fill: [
            { $id: 'default', fillColor: fill(sheet), transparency: 0 },
            { $id: 'hover', fillColor: fill(soft), transparency: 0 },
          ],
          outline: [
            { $id: 'default', lineColor: fill(control), weight: 1, transparency: 0 },
            { $id: 'hover', lineColor: fill(ink), weight: 1, transparency: 0 },
          ],
          text: ['default', 'hover'].map(($id) => ({ $id, ...text(ink, STRONG, 11), horizontalAlignment: 'center', verticalAlignment: 'middle' })),
        },
      },
      pivotTable: {
        '*': {
          grid: [{ gridHorizontal: true, gridHorizontalColor: fill(hairline), gridVertical: false, outlineColor: fill(frame), rowPadding: 4 }],
          columnHeaders: [{ ...text(muted, STRONG, 10), backColor: fill(soft) }],
          rowHeaders: [{ ...text(ink, FONT, 10), backColor: fill(sheet) }],
          values: [
            {
              fontColorPrimary: fill(ink),
              backColorPrimary: fill(sheet),
              fontColorSecondary: fill(ink),
              backColorSecondary: fill(sheet),
              fontFamily: FONT,
              fontSize: 10,
            },
          ],
        },
      },
    },
  };
}
