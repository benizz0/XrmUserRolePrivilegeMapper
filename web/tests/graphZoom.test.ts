import { describe, expect, it } from 'vitest';
import { lowestZoom, panTo } from '../src/ui/graphZoom';

describe('zoom minimal', () => {
  const frame = { w: 1800, h: 1000 };

  it('reste fixe tant que tout le graphe tient dans le cadre', () => {
    expect(lowestZoom({ w: 2000, h: 900 }, frame)).toBe(0.05);
  });

  it('descend pour un graphe trop large ou trop haut', () => {
    expect(lowestZoom({ w: 45000, h: 900 }, frame)).toBe(0.04);
    expect(lowestZoom({ w: 2000, h: 50000 }, frame)).toBe(0.02);
  });

  it('reste valable sans cadre ou sans graphe', () => {
    expect(lowestZoom({ w: 45000, h: 900 }, { w: -60, h: -60 })).toBe(0.05);
    expect(lowestZoom({ w: 0, h: 0 }, frame)).toBe(0.05);
  });
});

describe('panTo', () => {
  const graph = { x1: 0, y1: 0, x2: 2000, y2: 300 };
  const frame = { w: 1000, h: 500 };
  const pan = (x: number, zoom = 1) => panTo({ x, y: 0 }, graph, zoom, frame, 20);

  it('amène le point au milieu', () => {
    expect(pan(900).x).toBe(-400);
  });

  it('s’arrête au bord du graphe', () => {
    expect(pan(0).x).toBe(20);
    expect(pan(2000).x).toBe(-1020);
  });

  it('centre en entier ce qui tient dans le cadre', () => {
    expect(pan(0).y).toBe(100);
    expect(pan(2000, 0.4).x).toBe(100);
  });
});
