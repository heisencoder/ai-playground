import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { COBWEB_LAYERS, patternsOf } from './decals';
import { cobwebsOf, DECAL_FLIP, emptyDecor } from './decor';
import {
  DOOR_ARCH,
  DOOR_STYLES,
  EXIT_DOOR_STYLE,
  GRILLE_STYLES,
  openingShape,
  openingTop,
  PORTAL_RECESS,
  WINDOW_SQUARE,
} from './doorframe';
import { createGame } from './game';
import { East, North, West, type Maze, sideIndex } from './maze';
import {
  buildBrickGeometries,
  buildChandelierGeometry,
  CANDLES,
  buildCobwebGeometry,
  COBWEB_SHADOW_PLAYER,
  COBWEB_SHADOW_TORCH,
  barSpacing,
  buildBarGeometry,
  buildFlameGeometry,
  buildPortalGeometry,
  buildSlabGeometry,
  buildTorchBodyGeometry,
  buildWallGeometry,
  HANDLE_TOP,
  WALL_HEIGHT,
} from './mazegeometry';
import { CORE_INSET, layBricks } from './bricks';
import { roomCenter } from './rooms';
import { buildMaze, type Opening } from './testing';
import { wallTorchAnchor, wallTorchPosition } from './walltorch';
import {
  buildTileMap,
  cellCenter,
  CELL_SIZE,
  tileEnd,
  tileStart,
  WALL_THICKNESS,
} from './world';

const DECAL_MOSS_PATCH = patternsOf('moss')[0];

/** A corridor of three cells running north from the start. */
const CORRIDOR: Opening[] = [
  [0, 2, North],
  [0, 1, North],
];

function corridor(): Maze {
  return buildMaze(2, 3, CORRIDOR, { x: 0, y: 2 }, { x: 1, y: 0 });
}

interface Face {
  readonly corners: number[][];
  readonly normal: number[];
  readonly center: number[];
}

function values(geometry: BufferGeometry, name: string): number[][] {
  const attribute = geometry.getAttribute(name);
  const out: number[][] = [];
  for (let i = 0; i < attribute.count; i++) {
    const value: number[] = [];
    for (let k = 0; k < attribute.itemSize; k++) {
      value.push(attribute.getComponent(i, k));
    }
    out.push(value);
  }
  return out;
}

/** The quads of a geometry, four vertices each. */
function faces(geometry: BufferGeometry): Face[] {
  const positions = values(geometry, 'position');
  const normals = values(geometry, 'normal');
  const out: Face[] = [];
  for (let i = 0; i < positions.length; i += 4) {
    const corners = positions.slice(i, i + 4);
    out.push({
      corners,
      normal: normals[i],
      center: [0, 1, 2].map(
        (axis) => corners.reduce((sum, c) => sum + c[axis], 0) / 4,
      ),
    });
  }
  return out;
}

/** Checks that every triangle is wound to face the way its normal points. */
function expectOutwardWinding(geometry: BufferGeometry): void {
  const positions = values(geometry, 'position');
  const normals = values(geometry, 'normal');
  const index = geometry.getIndex();
  expect(index).not.toBeNull();
  const indices = Array.from(index?.array ?? []);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => positions[indices[i + k]]);
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const facing = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ];
    const normal = normals[indices[i]];
    const agreement =
      facing[0] * normal[0] + facing[1] * normal[1] + facing[2] * normal[2];
    expect(agreement).toBeGreaterThanOrEqual(0);
  }
}

describe('buildWallGeometry', () => {
  const maze = corridor();
  const map = buildTileMap(maze);

  it('has a face on every wall around open floor, facing into it', () => {
    const geometry = buildWallGeometry(
      maze,
      map,
      emptyDecor(maze),
      layBricks(maze, map, emptyDecor(maze)),
    );
    expectOutwardWinding(geometry);
    // All but the mortar around the exit's frame.
    const exitTile = maze.exit.x * 2 + 1;
    const all = faces(geometry).filter(
      (face) =>
        face.center[2] > WALL_THICKNESS ||
        face.center[0] < tileStart(exitTile) ||
        face.center[0] > tileEnd(exitTile),
    );
    for (const face of all) {
      // Full height, upright, and with open floor just in front.
      const heights = face.corners.map((corner) => corner[1]).sort();
      expect(heights).toEqual([0, 0, WALL_HEIGHT, WALL_HEIGHT]);
      expect(face.normal[1]).toBe(0);
    }
    // The east wall of the start cell faces west, into the cell.
    const eastWall = all.filter(
      (face) =>
        Math.abs(face.center[0] - tileStart(2)) < CORE_INSET + 1e-6 &&
        Math.abs(face.center[2] - cellCenter(2)) < CORE_INSET,
    );
    expect(eastWall).toHaveLength(1);
    expect(eastWall[0].normal).toEqual([-1, 0, 0]);
    // The closed-off cell (1, 2) is walled on all four sides.
    const inRoom = all.filter(
      (face) =>
        Math.abs(face.center[0] - cellCenter(1)) <=
          CELL_SIZE / 2 + CORE_INSET + 1e-6 &&
        Math.abs(face.center[2] - cellCenter(2)) <=
          CELL_SIZE / 2 + CORE_INSET + 1e-6 &&
        Math.abs(
          (face.center[0] - cellCenter(1)) * face.normal[0] +
            (face.center[2] - cellCenter(2)) * face.normal[2] +
            CELL_SIZE / 2 +
            CORE_INSET,
        ) < 1e-6,
    );
    expect(inRoom).toHaveLength(4);
  });

  it('leaves the exit open for the portal', () => {
    const geometry = buildWallGeometry(
      maze,
      map,
      emptyDecor(maze),
      layBricks(maze, map, emptyDecor(maze)),
    );
    const exitX = cellCenter(maze.exit.x);
    const blocking = faces(geometry).filter(
      (face) =>
        Math.abs(face.center[0] - exitX) < 1e-6 &&
        Math.abs(face.center[2] - WALL_THICKNESS) < 1e-6,
    );
    expect(blocking).toHaveLength(0);
    const portal = faces(buildPortalGeometry(maze));
    expect(portal).toHaveLength(1);
    expect(portal[0].center[0]).toBeCloseTo(exitX);
    expect(portal[0].normal).toEqual([0, 0, 1]);
    // It stands inside the wall, and fills the opening of its frame.
    expect(portal[0].center[2]).toBeCloseTo(WALL_THICKNESS - PORTAL_RECESS);
    expect(portal[0].center[2]).toBeGreaterThan(0);
    const xs = portal[0].corners.map((corner) => corner[0]);
    const shape = openingShape(EXIT_DOOR_STYLE);
    const width = (shape.right - shape.left) * CELL_SIZE;
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(width);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(width + 0.1);
    const top = Math.max(...portal[0].corners.map((corner) => corner[1]));
    expect(top).toBeGreaterThan(openingTop(EXIT_DOOR_STYLE, 0.5));
  });

  it('marks only the face a decal is on', () => {
    const decor = emptyDecor(maze);
    decor.walls[sideIndex(maze, 0, 2, West)] = DECAL_MOSS_PATCH;
    decor.walls[sideIndex(maze, 0, 1, East)] = DECAL_MOSS_PATCH | DECAL_FLIP;
    const geometry = buildWallGeometry(
      maze,
      map,
      decor,
      layBricks(maze, map, decor),
    );
    const all = faces(geometry);
    const kinds = values(geometry, 'decal');
    const across = values(geometry, 'decalUv');
    const marked: number[] = [];
    all.forEach((_, index) => {
      if (kinds[index * 4][0] !== 0) {
        marked.push(index);
      }
    });
    expect(marked).toHaveLength(2);
    for (const index of marked) {
      expect(kinds[index * 4][0]).toBe(DECAL_MOSS_PATCH);
      const us = across.slice(index * 4, index * 4 + 4).map((uv) => uv[0]);
      // The mortar may run a little past the ends of the face.
      expect(Math.min(...us)).toBeCloseTo(0, 1);
      expect(Math.max(...us)).toBeCloseTo(1, 1);
    }
    const [west, east] = marked
      .map((index) => ({ face: all[index], index }))
      .sort((a, b) => a.face.center[0] - b.face.center[0]);
    // The west wall of cell (0, 2) faces east; the east wall of (0, 1), west.
    expect(west.face.normal).toEqual([1, 0, 0]);
    expect(west.face.center[2]).toBeCloseTo(cellCenter(2), 1);
    expect(east.face.normal).toEqual([-1, 0, 0]);
    expect(east.face.center[2]).toBeCloseTo(cellCenter(1), 1);
    // A flipped decal runs the other way along the wall.
    const southEnd = (index: number): number => {
      const { corners } = all[index];
      const furthest = Math.max(...corners.map((c) => c[2]));
      const corner = corners.findIndex((c) => c[2] === furthest);
      return across[index * 4 + corner][0];
    };
    expect(southEnd(west.index)).toBeCloseTo(1, 1);
    expect(southEnd(east.index)).toBeCloseTo(0, 1);
  });
});

describe('buildBrickGeometries', () => {
  const maze = corridor();
  const map = buildTileMap(maze);
  const work = layBricks(maze, map, emptyDecor(maze));
  const all = buildBrickGeometries(map, work);
  // The bricks of plain walls, and those around the exit.
  const blocks = all.filter((block) => !block.whole);
  const around = all.filter((block) => block.whole);
  const geometries = blocks.map((block) => block.detailed);

  it('draws every brick once, as a copy of one unit brick', () => {
    let count = 0;
    for (const kind of [blocks, around]) {
      expect(kind.length).toBeGreaterThan(0);
      for (const { detailed } of kind) {
        count += detailed.instanceCount;
        for (const name of ['box', 'size', 'wall', 'tone']) {
          expect(detailed.getAttribute(name).count).toBe(
            detailed.instanceCount,
          );
        }
        // All of a kind share the unit brick.
        expect(detailed.getAttribute('position')).toBe(
          kind[0].detailed.getAttribute('position'),
        );
      }
    }
    expect(count).toBe(work.bricks.length);
  });

  it('gives the bricks around an opening a top, a bottom and a turn', () => {
    const whole = work.bricks.filter((brick) => brick.whole);
    expect(around.reduce((sum, b) => sum + b.detailed.instanceCount, 0)).toBe(
      whole.length,
    );
    const normals = values(around[0].detailed, 'normal');
    expect(normals.some((n) => n[1] === 1)).toBe(true);
    expect(normals.some((n) => n[1] === -1)).toBe(true);
    expect(around[0].plain.getIndex()?.count).toBe(6 * 6);
    expect(blocks[0].detailed.hasAttribute('stone')).toBe(false);
    const stones = around.flatMap((block) => values(block.detailed, 'stone'));
    expect(stones).toHaveLength(whole.length);
    for (const [cos, sin, material, taper] of stones) {
      expect(cos * cos + sin * sin).toBeCloseTo(1);
      expect([0, 1, 2]).toContain(material);
      expect(taper).toBeGreaterThanOrEqual(0);
    }
    // The stones of the exit's arch are turned.
    expect(stones.some(([, sin]) => Math.abs(sin) > 0.5)).toBe(true);
  });

  it('gives the unit brick four upright faces with slanted edges', () => {
    const geometry = geometries[0];
    const corners = values(geometry, 'position');
    const bevels = values(geometry, 'bevel');
    const normals = values(geometry, 'normal');
    const index = Array.from(geometry.getIndex()?.array ?? []);
    const flat = new Set<string>();
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const at = index[i + k];
        // The brick with sides of 2 and slanted edges of 0.1.
        return corners[at].map((v, axis) => v * (1 - 0.1 * bevels[at][axis]));
      });
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const facing = [
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ];
      const normal = normals[index[i]];
      const agreement =
        facing[0] * normal[0] + facing[1] * normal[1] + facing[2] * normal[2];
      // Wound to face outward; the normal is that of the surface.
      expect(agreement).toBeGreaterThanOrEqual(0);
      const size = Math.hypot(...facing);
      if (size > 1e-9) {
        expect(agreement / size).toBeCloseTo(1);
      }
      if (normal.filter((part) => Math.abs(part) > 0.5).length === 1) {
        flat.add(normal.join(','));
        expect(normal[1]).toBeCloseTo(0);
      }
    }
    expect(flat.size).toBe(4);
    for (const corner of corners) {
      expect(corner.map(Math.abs)).toEqual([1, 1, 1]);
    }
  });

  it('has a plain copy of every block, four faces to a brick', () => {
    for (const block of blocks) {
      expect(block.plain.instanceCount).toBe(block.detailed.instanceCount);
      expect(block.plain.getAttribute('box')).toBe(
        block.detailed.getAttribute('box'),
      );
      expect(block.plain.getIndex()?.count).toBe(4 * 6);
      for (const bevel of values(block.plain, 'bevel')) {
        expect(bevel).toEqual([0, 0, 0]);
      }
    }
  });

  it('bounds each block of bricks, so that those out of view are skipped', () => {
    for (const geometry of geometries) {
      const sphere = geometry.boundingSphere;
      expect(sphere).not.toBeNull();
      const boxes = values(geometry, 'box');
      const sizes = values(geometry, 'size');
      boxes.forEach((box, i) => {
        const reach = Math.hypot(
          box[0] - (sphere?.center.x ?? 0),
          box[1] - (sphere?.center.y ?? 0),
          box[2] - (sphere?.center.z ?? 0),
        );
        expect(reach + Math.hypot(...sizes[i])).toBeLessThanOrEqual(
          (sphere?.radius ?? 0) + Math.hypot(...sizes[i]) + 1e-6,
        );
        expect(reach).toBeLessThanOrEqual((sphere?.radius ?? 0) + 1e-6);
      });
    }
  });
});

describe('buildSlabGeometry', () => {
  it('covers the maze, the floor facing up and the ceiling down', () => {
    const map = buildTileMap(corridor());
    const floor = buildSlabGeometry(map, 0, true);
    const ceiling = buildSlabGeometry(map, WALL_HEIGHT, false);
    expectOutwardWinding(floor);
    expectOutwardWinding(ceiling);
    expect(faces(floor)[0].normal).toEqual([0, 1, 0]);
    expect(faces(ceiling)[0].normal).toEqual([0, -1, 0]);
    floor.computeBoundingBox();
    expect(floor.boundingBox?.max.x).toBeCloseTo(tileStart(map.width));
    expect(floor.boundingBox?.max.z).toBeCloseTo(tileStart(map.height));
    expect(faces(ceiling)[0].center[1]).toBe(WALL_HEIGHT);
  });
});

describe('the mortar around an opening', () => {
  // Two cells side by side with a doorway, or a barred wall, between.
  const build = (style: number, barred: boolean): Face[] => {
    const maze = buildMaze(
      2,
      1,
      barred ? [] : [[0, 0, East]],
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    );
    const decor = emptyDecor(maze);
    const styles = barred ? decor.grilles : decor.doors;
    styles[sideIndex(maze, 0, 0, East)] = style;
    styles[sideIndex(maze, 1, 0, West)] = style;
    const map = buildTileMap(maze, decor.grilles);
    const geometry = buildWallGeometry(
      maze,
      map,
      decor,
      layBricks(maze, map, decor),
    );
    expectOutwardWinding(geometry);
    return faces(geometry).filter(
      (face) =>
        face.corners.every(
          (corner) =>
            corner[0] > tileStart(2) - 1e-9 && corner[0] < tileEnd(2) + 1e-9,
        ) &&
        face.center[2] > tileStart(1) &&
        face.center[2] < tileEnd(1),
    );
  };
  const u = (z: number): number => (z - tileStart(1)) / CELL_SIZE;

  it('stands behind both faces of the wall, clear of the open part', () => {
    const cases: [number, boolean][] = [
      ...DOOR_STYLES.map((style): [number, boolean] => [style, false]),
      ...GRILLE_STYLES.map((style): [number, boolean] => [style, true]),
    ];
    for (const [style, barred] of cases) {
      const found = build(style, barred);
      const shape = openingShape(style);
      for (const sign of [-1, 1]) {
        const plane =
          sign < 0 ? tileStart(2) + CORE_INSET : tileEnd(2) - CORE_INSET;
        const onFace = found.filter((face) =>
          face.corners.every((corner) => Math.abs(corner[0] - plane) < 1e-6),
        );
        expect(onFace.length).toBeGreaterThan(3);
        for (const face of onFace) {
          expect(face.normal).toEqual([sign, 0, 0]);
          // No part of it is inside the open part.
          const inside =
            u(face.center[2]) > shape.left &&
            u(face.center[2]) < shape.right &&
            face.center[1] > shape.sill &&
            face.center[1] < openingTop(style, u(face.center[2]));
          expect(inside).toBe(false);
        }
        // Below a window the wall is whole.
        const below = onFace.some(
          (face) =>
            Math.abs(u(face.center[2]) - 0.5) < 0.01 &&
            face.center[1] < shape.sill,
        );
        expect(below).toBe(shape.sill > 0);
      }
    }
  });

  it('lines the inside of the opening, facing into it', () => {
    const found = build(DOOR_ARCH, false);
    const shape = openingShape(DOOR_ARCH);
    const lining = found.filter((face) => Math.abs(face.normal[0]) < 1e-9);
    expect(lining.length).toBeGreaterThan(10);
    for (const face of lining) {
      // From one face of the wall's mortar to the other.
      const xs = face.corners.map((corner) => corner[0]);
      expect(Math.min(...xs)).toBeCloseTo(tileStart(2) + CORE_INSET);
      expect(Math.max(...xs)).toBeCloseTo(tileEnd(2) - CORE_INSET);
      // Just outside the open part, where the stones stand in front.
      const at = u(face.center[2]);
      expect(at).toBeGreaterThan(shape.left - CORE_INSET - 1e-6);
      expect(at).toBeLessThan(shape.right + CORE_INSET + 1e-6);
      const toMiddle =
        face.normal[2] * (0.5 - at) + face.normal[1] * (0.2 - face.center[1]);
      expect(toMiddle).toBeGreaterThan(0);
    }
    // A window has a bottom as well.
    const sill = build(WINDOW_SQUARE, true).filter(
      (face) => face.normal[1] === 1,
    );
    expect(sill).toHaveLength(1);
  });
});

describe('buildBarGeometry', () => {
  const build = (style: number): BufferGeometry => {
    const maze = buildMaze(2, 1, [], { x: 0, y: 0 }, { x: 1, y: 0 });
    const decor = emptyDecor(maze);
    decor.grilles[sideIndex(maze, 0, 0, East)] = style;
    decor.grilles[sideIndex(maze, 1, 0, West)] = style;
    const map = buildTileMap(maze, decor.grilles);
    return buildBarGeometry(maze, map, decor);
  };

  it('builds nothing where no wall is barred', () => {
    const maze = corridor();
    const geometry = buildBarGeometry(
      maze,
      buildTileMap(maze),
      emptyDecor(maze),
    );
    expect(geometry.getAttribute('position').count).toBe(0);
  });

  it('leaves a gap in the middle, where the lock of a door goes', () => {
    for (const style of GRILLE_STYLES) {
      const { left, right } = openingShape(style);
      const gaps = (right - left) / barSpacing(style);
      expect(gaps).toBeCloseTo(Math.round(gaps));
      expect(Math.round(gaps) % 2).toBe(1);
    }
  });

  it('stands bars in the middle of the wall, across the open part', () => {
    for (const style of GRILLE_STYLES) {
      const geometry = build(style);
      expectOutwardWinding(geometry);
      const shape = openingShape(style);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox;
      const middle = tileStart(2) + WALL_THICKNESS / 2;
      expect(((box?.min.x ?? 0) + (box?.max.x ?? 0)) / 2).toBeCloseTo(middle);
      expect((box?.max.x ?? 0) - (box?.min.x ?? 0)).toBeLessThan(0.04);
      // They are seated a little way into the stones around them.
      const z0 = tileStart(1);
      expect(box?.min.z).toBeLessThan(z0 + shape.left);
      expect(box?.min.z).toBeGreaterThan(z0 + shape.left - 0.04);
      expect(box?.max.z).toBeGreaterThan(z0 + shape.right);
      expect(box?.max.z).toBeLessThan(z0 + shape.right + 0.04);
      expect(box?.min.y).toBeLessThanOrEqual(shape.sill);
      // The tallest bars are the two on either side of the middle.
      const top = openingTop(style, 0.5 + barSpacing(style) / 2);
      expect(box?.max.y).toBeGreaterThan(top);
      expect(box?.max.y).toBeLessThan(top + 0.04);
      // Several upright bars and at least one across.
      const upright = faces(geometry).filter(
        (face) =>
          Math.abs(face.normal[1]) < 1e-9 &&
          Math.max(...face.corners.map((c) => c[1])) -
            Math.min(...face.corners.map((c) => c[1])) >
            0.2,
      );
      expect(upright.length).toBeGreaterThanOrEqual(4 * 4);
      const across = faces(geometry).filter(
        (face) =>
          Math.max(...face.corners.map((c) => c[2])) -
            Math.min(...face.corners.map((c) => c[2])) >
          0.3,
      );
      expect(across.length).toBeGreaterThanOrEqual(4);
    }
  });
});

/** A web, and its shadow on two walls in two kinds of light. */
const WEB_VERTICES = 9 * 5;

describe('buildCobwebGeometry', () => {
  it('builds nothing without cobwebs', () => {
    const maze = corridor();
    const geometry = buildCobwebGeometry(maze, emptyDecor(maze));
    expect(geometry.getAttribute('position').count).toBe(0);
  });

  it('strings each web across its corner, clear of the walls in the middle', () => {
    const maze = corridor();
    const decor = emptyDecor(maze);
    // On the west wall of the dead end at the top, in its north corner.
    const kind = patternsOf('cobweb')[1];
    decor.walls[sideIndex(maze, 0, 0, West)] = kind;
    expect(cobwebsOf(maze, decor)).toEqual([
      { spot: { x: 0, y: 0, dir: West }, corner: North, variant: 1 },
    ]);
    const geometry = buildCobwebGeometry(maze, decor);
    const positions = values(geometry, 'position');
    const shadows = values(geometry, 'shadow');
    expect(positions).toHaveLength(WEB_VERTICES);
    for (const [layer] of values(geometry, 'layer')) {
      expect(layer).toBe(1);
      expect(layer).toBeLessThan(COBWEB_LAYERS);
    }
    for (const [u, v] of values(geometry, 'uv')) {
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    const westWall = tileStart(1);
    const northWall = tileStart(1);
    let onWest = 0;
    let onNorth = 0;
    let hanging = 0;
    positions.forEach(([x, y, z], index) => {
      // Everything is in the top north-west corner of the cell.
      expect(x).toBeGreaterThan(westWall);
      expect(x).toBeLessThan(westWall + CELL_SIZE / 2);
      expect(z).toBeGreaterThan(northWall);
      expect(z).toBeLessThan(northWall + CELL_SIZE / 2);
      expect(y).toBeGreaterThan(WALL_HEIGHT / 2);
      expect(y).toBeLessThan(WALL_HEIGHT);
      if (shadows[index][0] !== 0) {
        return;
      }
      const nearWest = x - westWall < 0.01;
      const nearNorth = z - northWall < 0.01;
      onWest += nearWest ? 1 : 0;
      onNorth += nearNorth ? 1 : 0;
      hanging += nearWest || nearNorth ? 0 : 1;
    });
    // The web is fixed to both walls, and its middle hangs clear of them.
    expect(onWest).toBeGreaterThan(0);
    expect(onNorth).toBeGreaterThan(0);
    expect(hanging).toBe(3);
  });

  it('follows each web with a copy for its shadow on each wall, in each light', () => {
    const maze = corridor();
    const decor = emptyDecor(maze);
    decor.walls[sideIndex(maze, 0, 0, West)] = patternsOf('cobweb')[0];
    const geometry = buildCobwebGeometry(maze, decor);
    const positions = values(geometry, 'position');
    const normals = values(geometry, 'normal');
    const shadows = values(geometry, 'shadow');
    const planes = values(geometry, 'plane');
    const anchors = values(geometry, 'anchor');
    const web = positions.slice(0, 9);
    const copies = new Set<string>();
    for (let start = 9; start < positions.length; start += 9) {
      // The same points as the web: the shader moves them onto the wall.
      expect(positions.slice(start, start + 9)).toEqual(web);
      const [source] = shadows[start];
      const normal = normals[start];
      expect([COBWEB_SHADOW_PLAYER, COBWEB_SHADOW_TORCH]).toContain(source);
      for (let i = start; i < start + 9; i++) {
        expect(shadows[i][0]).toBe(source);
        expect(normals[i]).toEqual(normal);
        expect(planes[i][0]).toBe(planes[start][0]);
        // The middle of the web, where its light is looked up.
        expect(anchors[i]).toEqual(web[2]);
        // The wall is behind every point of the web.
        const out = normal[0] * positions[i][0] + normal[2] * positions[i][2];
        expect(out - planes[i][0]).toBeGreaterThanOrEqual(-1e-6);
        expect(out - planes[i][0]).toBeLessThan(CELL_SIZE / 2);
      }
      copies.add(`${source}:${normal.join(',')}`);
    }
    // The west wall faces east and the north wall faces south.
    expect([...copies].sort()).toEqual(
      [
        `${COBWEB_SHADOW_PLAYER}:0,0,1`,
        `${COBWEB_SHADOW_PLAYER}:1,0,0`,
        `${COBWEB_SHADOW_TORCH}:0,0,1`,
        `${COBWEB_SHADOW_TORCH}:1,0,0`,
      ].sort(),
    );
  });

  it('builds a web for every cobweb of a generated maze', () => {
    const { maze, decor } = createGame({ width: 16, height: 16, seed: 'web' })
      .floors[0];
    const webs = cobwebsOf(maze, decor);
    expect(webs.length).toBeGreaterThan(0);
    const geometry = buildCobwebGeometry(maze, decor);
    expect(geometry.getAttribute('position').count).toBe(
      webs.length * WEB_VERTICES,
    );
  });
});

describe('wall torches', () => {
  const torch = { x: 0, y: 1, dir: West } as const;

  it('have a fixed body running from the wall up to the flame', () => {
    const geometry = buildTorchBodyGeometry([torch]);
    expectOutwardWinding(geometry);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const anchor = wallTorchAnchor(torch);
    const body = wallTorchPosition(torch);
    expect(box?.min.x).toBeCloseTo(anchor.x, 1);
    expect(box?.max.x).toBeGreaterThan(body.x);
    expect(box?.max.x).toBeLessThan(body.x + 0.05);
    expect(box?.max.y).toBeCloseTo(HANDLE_TOP);
    expect(box?.min.y).toBeGreaterThan(0.4);
    expect((box?.min.z ?? 0) + (box?.max.z ?? 0)).toBeCloseTo(2 * body.y);
    // Every vertex names the top of the handle, so the shader can hide the
    // whole torch at once when it is too close to the camera.
    for (const pivot of values(geometry, 'pivot')) {
      expect(pivot[0]).toBeCloseTo(body.x);
      expect(pivot[1]).toBeCloseTo(HANDLE_TOP);
      expect(pivot[2]).toBeCloseTo(body.y);
    }
  });

  it('have one flame quad each, anchored at the top of the handle', () => {
    const other = { x: 1, y: 2, dir: North } as const;
    const geometry = buildFlameGeometry([torch, other]);
    const positions = values(geometry, 'position');
    const corners = values(geometry, 'corner');
    const phases = values(geometry, 'phase');
    expect(positions).toHaveLength(8);
    const body = wallTorchPosition(torch);
    for (let i = 0; i < 4; i++) {
      expect(positions[i][0]).toBeCloseTo(body.x);
      expect(positions[i][1]).toBeCloseTo(HANDLE_TOP);
      expect(positions[i][2]).toBeCloseTo(body.y);
    }
    expect(new Set(corners.slice(0, 4).map(String)).size).toBe(4);
    // Each flame flickers to its own rhythm.
    expect(phases[0][0]).not.toBe(phases[4][0]);
  });
});

describe('chandeliers', () => {
  const room = { x: 1, y: 2, chandelier: true };
  const center = roomCenter(room);

  it('hang from the ceiling over the middle of the room, to the height of a doorway', () => {
    const geometry = buildChandelierGeometry([room]);
    expectOutwardWinding(geometry);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    expect(box?.max.y).toBeCloseTo(WALL_HEIGHT);
    const doorway = openingTop(DOOR_ARCH, 0.5);
    expect(box?.min.y).toBeGreaterThanOrEqual(doorway);
    expect(box?.min.y).toBeLessThan(doorway + 0.05);
    expect((box?.min.x ?? 0) + (box?.max.x ?? 0)).toBeCloseTo(2 * center.x);
    expect((box?.min.z ?? 0) + (box?.max.z ?? 0)).toBeCloseTo(2 * center.y);
  });

  it('have a small flame on every candle, each with its own rhythm', () => {
    const torch = { x: 0, y: 1, dir: West } as const;
    const geometry = buildFlameGeometry([torch], [room]);
    const sizes = values(geometry, 'size').map(([size]) => size);
    expect(sizes).toHaveLength(4 * (1 + CANDLES));
    expect(sizes[0]).toBe(1);
    // Together they cover as much as the flame of one torch.
    const area = sizes
      .filter((_, i) => i >= 4 && i % 4 === 0)
      .reduce((sum, size) => sum + size * size, 0);
    expect(area).toBeCloseTo(1);
    const phases = values(geometry, 'phase').map(([phase]) => phase);
    expect(new Set(phases).size).toBe(1 + CANDLES);
  });
});
