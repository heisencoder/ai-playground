import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildChestBody,
  buildChestLid,
  CHEST_DEPTH,
  CHEST_WIDTH,
} from './chestmeshes';
import { Craft, CRAFT_BRASS, movedTo } from './craft';
import { buildDoorLock } from './doorlock';
import { createItemArt, ITEM_ART_SIZE } from './itemart';
import { buildItems } from './itemmeshes';
import { cross, dot, sub, type Vec3 } from './meshbuilder';

/** The corners of each triangle, and the normal at each of them. */
function trianglesOf(
  geometry: BufferGeometry,
): { at: Vec3[]; normals: Vec3[] }[] {
  const index = geometry.getIndex();
  const read = (name: string, vertex: number): Vec3 => {
    const values = geometry.getAttribute(name);
    return [values.getX(vertex), values.getY(vertex), values.getZ(vertex)];
  };
  return Array.from({ length: (index?.count ?? 0) / 3 }, (_, triangle) => {
    const corners = [0, 1, 2].map((i) => index?.getX(triangle * 3 + i) ?? 0);
    return {
      at: corners.map((corner) => read('position', corner)),
      normals: corners.map((corner) => read('normal', corner)),
    };
  });
}

const { map, compass, key } = buildItems();
const MESHES = {
  lock: buildDoorLock(),
  body: buildChestBody(),
  lid: buildChestLid(),
  map,
  compass,
  key,
};

describe('crafted meshes', () => {
  it.each(Object.entries(MESHES))(
    'gives the %s unit normals on the side it is seen from',
    (_, geometry) => {
      const triangles = trianglesOf(geometry);
      expect(triangles.length).toBeGreaterThan(0);
      const wrong = triangles.filter(({ at: [a, b, c], normals }) => {
        const front = cross(sub(b, a), sub(c, a));
        return normals.some(
          (normal) =>
            !(Math.abs(Math.hypot(...normal) - 1) < 1e-4) ||
            !(dot(normal, front) > 0),
        );
      });
      expect(wrong).toEqual([]);
    },
  );

  it('keeps a block within its corners', () => {
    const craft = new Craft();
    craft.use(CRAFT_BRASS);
    craft.block([0, 0, 0], [1, 2, 3], 0.1, 1, movedTo(5, 0, 0));
    const geometry = craft.build();
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.toArray()).toEqual([5, 0, 0]);
    expect(geometry.boundingBox?.max.toArray()).toEqual([6, 2, 3]);
  });

  it('fits the lid on the chest', () => {
    const { lid } = MESHES;
    lid.computeBoundingBox();
    const box = lid.boundingBox;
    expect(box?.max.x).toBeGreaterThanOrEqual(CHEST_WIDTH / 2);
    expect(box?.max.z).toBeGreaterThanOrEqual(CHEST_DEPTH);
    expect(box?.max.z).toBeLessThan(CHEST_DEPTH + 0.03);
  });
});

describe('createItemArt', () => {
  it('draws in dark and in red ink on the map and on the dial', () => {
    const layers = createItemArt();
    expect(layers).toHaveLength(4);
    for (const layer of layers) {
      expect(layer).toHaveLength(ITEM_ART_SIZE ** 2);
      const ink = layer.reduce((sum, value) => sum + value, 0) / layer.length;
      expect(ink).toBeGreaterThan(0.001);
      expect(ink).toBeLessThan(0.3);
    }
  });
});
