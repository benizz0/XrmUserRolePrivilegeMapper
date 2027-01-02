import type { NodeKind } from '../core/graph';

const circle = (x: number, y: number, r: number): string =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

const ring = circle(9, 9, 7.2);

/** Côté du dessin, puis son tracé. Un seul tracé par icône : le graphe s'en sert aussi, hors du HTML. */
const ICONS = {
  user: [18, `${circle(9, 6, 3)}M3 16c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5`],
  team: [
    18,
    `${circle(6.5, 6.5, 2.5)}${circle(12.5, 6.5, 2.5)}M1.5 15c0-2.8 2.2-4.5 5-4.5s5 1.7 5 4.5M13 10.6c2.1.3 3.5 1.9 3.5 4.4`,
  ],
  role: [18, 'M9 1.8l6 2.2v4.4c0 3.7-2.5 6.5-6 7.8-3.5-1.3-6-4.1-6-7.8V4zM6.4 9l1.9 1.9 3.4-3.6'],
  entity: [18, 'M2 3h14v12H2zM2 7h14M7 7v8'],
  privilege: [18, 'M3.5 8h11v8h-11zM6 8V5.5a3 3 0 0 1 6 0V8'],
  units: [18, 'M7 2h4v4H7zM2 12h4v4H2zM12 12h4v4h-4zM9 6v3M4 12V9h10v3'],
  links: [18, 'M7.5 10.5l3-3M8 5l1.6-1.6a3.2 3.2 0 0 1 4.6 4.6L12.5 9.6M10 13l-1.6 1.6a3.2 3.2 0 0 1-4.6-4.6L5.5 8.4'],
  error: [18, `${ring}M6.3 6.3l5.4 5.4M11.7 6.3l-5.4 5.4`],
  warning: [18, 'M9 2.2l7.2 13H1.8zM9 7v4M9 13.1v.1'],
  information: [18, `${ring}M9 8.2v4.3M9 5.5v.1`],
  refresh: [18, 'M15 9a6 6 0 1 1-1.6-4.1L14.6 6M14.8 2.4V6.2H11'],
  arrow: [18, 'M3 9h12M10 4l5 5-5 5'],
  back: [16, 'M10 3L5 8l5 5'],
  forward: [16, 'M6 3.5l4.5 4.5L6 12.5'],
  down: [16, 'M4 6.2l4 4 4-4'],
  close: [16, 'M4 4l8 8M12 4l-8 8'],
  search: [16, `${circle(7, 7, 4.5)}M10.5 10.5L14 14`],
  export: [16, 'M8 1.5v8.5M4.5 6.8L8 10.3l3.5-3.5M2 11v3h12v-3'],
  options: [16, `M1 4.5h7M12 4.5h3M1 11.5h3M8 11.5h7${circle(10, 4.5, 2)}${circle(6, 11.5, 2)}`],
  language: [
    16,
    `${circle(8, 8, 6.3)}M1.7 8h12.6M8 1.7c2 1.8 2.9 3.9 2.9 6.3S10 12.5 8 14.3M8 1.7C6 3.5 5.1 5.6 5.1 8S6 12.5 8 14.3`,
  ],
  done: [16, 'M3 8.5l3.5 3.5L13 4.5'],
  current: [16, 'M5 3.5L10.5 8 5 12.5'],
  next: [16, 'M8 8h.01'],
} satisfies Record<NodeKind, [number, string]> & Record<string, [number, string]>;

export type IconName = keyof typeof ICONS;

interface Props {
  name: IconName;
  /** À donner quand l'icône dit quelque chose que le texte voisin ne dit pas. */
  label?: string;
  size?: number;
}

export function Icon({ name, label, size }: Props) {
  const [side, path] = ICONS[name];
  return (
    <svg
      class="icon"
      width={size ?? side}
      height={size ?? side}
      viewBox={`0 0 ${side} ${side}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' })}
    >
      <path d={path} />
    </svg>
  );
}

/** Tracé de l'icône d'une nature d'élément, pour un carré de 18 : Vega la dessine lui-même. */
export const KIND_PATHS: Record<NodeKind, string> = {
  user: ICONS.user[1],
  team: ICONS.team[1],
  role: ICONS.role[1],
  entity: ICONS.entity[1],
  privilege: ICONS.privilege[1],
};

/** La même icône en adresse `data:`, pour le graphe : la CSP de XrmToolBox n'admet aucune autre image. */
export function iconImage(name: IconName, color: string): string {
  const [side, path] = ICONS[name];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${side * 2}" height="${side * 2}" viewBox="0 0 ${side} ${side}">` +
    `<path d="${path}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
