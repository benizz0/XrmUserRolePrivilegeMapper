import type cytoscape from 'cytoscape';
import { DEPTH_COLORS, DEPTH_LABELS, DEPTH_WIDTHS, DEPTHS } from './labels';

const MARGIN = 24;
const HEADER = 44;
const FOOTER = 36;
const FONT = 'system-ui, "Segoe UI", sans-serif';
/** Limites d'un canevas dans Chromium, avec de la marge ; au-delà, l'image sortirait vide. */
const MAX_SIDE = 16000;
const MAX_AREA = 120e6;

/** Tout le graphe tel qu'affiché, avec titre et légende : sans eux, l'image seule ne se comprend pas. */
export async function graphImage(cy: cytoscape.Core, title: string, hierarchy: boolean): Promise<Blob> {
  const box = cy.elements().boundingBox();
  const width = Math.max(box.w, 760) + 2 * MARGIN;
  const height = box.h + HEADER + FOOTER + 2 * MARGIN;
  const scale = Math.min(2, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)));
  const drawing = await createImageBitmap(cy.png({ full: true, scale, bg: '#ffffff', output: 'blob' }));

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext('2d')!;
  context.scale(scale, scale);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(drawing, (width - box.w) / 2, MARGIN + HEADER, drawing.width / scale, drawing.height / scale);
  drawing.close();

  context.fillStyle = '#191919';
  context.textBaseline = 'middle';
  context.font = `600 18px ${FONT}`;
  context.fillText(title, MARGIN, MARGIN + 10, width - 2 * MARGIN);

  context.font = `13px ${FONT}`;
  const y = height - MARGIN;
  let x = MARGIN;
  const item = (label: string, color: string, thickness: number, dash: number[] = []) => {
    context.strokeStyle = color;
    context.lineWidth = thickness;
    context.setLineDash(dash);
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 28, y);
    context.stroke();
    context.fillText(label, x + 36, y);
    x += 36 + context.measureText(label).width + 24;
  };
  for (const depth of DEPTHS) item(DEPTH_LABELS[depth], DEPTH_COLORS[depth], DEPTH_WIDTHS[depth]);
  if (hierarchy) item('Hiérarchie', '#666666', 1.25, [5, 4]);

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("L'image n'a pas pu être créée."))), 'image/png'),
  );
}
