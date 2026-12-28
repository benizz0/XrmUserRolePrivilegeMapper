import { describe, expect, it } from 'vitest';
import { lowestZoom } from '../src/ui/graphZoom';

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
