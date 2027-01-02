import type cytoscape from 'cytoscape';
import { LabelError, labels } from '../labels';
import { DEPTH_COLORS, DEPTH_WIDTHS, DEPTHS, GROUND, INK, MARKS, type Mark } from './labels';

const MARGIN = 24;
const HEADER = 44;
const FOOTER = 36;
const FONT = '"Segoe UI", system-ui, sans-serif';
/** Limites d'un canevas dans Chromium, avec de la marge ; au-delà, l'image sortirait vide. */
const MAX_SIDE = 16000;
const MAX_AREA = 120e6;

/** Tout le graphe tel qu'affiché, avec titre et légende : sans eux, l'image seule ne se comprend pas. */
export async function graphImage(cy: cytoscape.Core, title: string, marks: readonly Mark[]): Promise<Blob> {
  const box = cy.elements().boundingBox();
  const width = Math.max(box.w, 760 + 200 * marks.length) + 2 * MARGIN;
  const height = box.h + HEADER + FOOTER + 2 * MARGIN;
  const scale = Math.min(2, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)));
  const drawing = await createImageBitmap(cy.png({ full: true, scale, bg: GROUND, output: 'blob' }));

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext('2d')!;
  context.scale(scale, scale);
  context.fillStyle = GROUND;
  context.fillRect(0, 0, width, height);
  context.drawImage(drawing, (width - box.w) / 2, MARGIN + HEADER, drawing.width / scale, drawing.height / scale);
  drawing.close();

  context.fillStyle = INK;
  context.textBaseline = 'middle';
  context.font = `600 18px ${FONT}`;
  context.fillText(title, MARGIN, MARGIN + 10, width - 2 * MARGIN);

  context.font = `13px ${FONT}`;
  const y = height - MARGIN;
  let x = MARGIN;
  const item = (label: string, color: string, thickness: number, dash: readonly number[] = [], outline = false) => {
    context.strokeStyle = color;
    context.lineWidth = thickness;
    context.setLineDash([...dash]);
    // Un tiret sans longueur ne se voit que par ses bouts.
    context.lineCap = dash[0] === 0 ? 'round' : 'butt';
    context.beginPath();
    if (outline) context.rect(x, y - 7, 28, 14);
    else {
      context.moveTo(x, y);
      context.lineTo(x + 28, y);
    }
    context.stroke();
    context.fillText(label, x + 36, y);
    x += 36 + context.measureText(label).width + 24;
  };
  for (const depth of DEPTHS) item(labels.depths[depth], DEPTH_COLORS[depth], DEPTH_WIDTHS[depth]);
  for (const mark of marks) {
    const { color, width: thickness, dash } = MARKS[mark];
    item(labels.marks[mark], color, thickness, dash, mark === 'rightsFrom');
  }

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new LabelError(() => labels.errors.image))), 'image/png'),
  );
}
