import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { COBWEB_LAYERS, patternsOf } from './decals';
import { cobwebsOf, DECAL_FLIP, decorIndex, emptyDecor } from './decor';
import {
  DOOR_JAMB,
  DOOR_STYLES,
  doorClearance,
  doorOutline,
  EXIT_DOOR_STYLE,
} from './doorframe';
import { createGame } from './game';
import { East, North, South, West, type Maze } from './maze';
import {
  buildBrickGeometries,
  buildCobwebGeometry,
  COBWEB_SHADOW_PLAYER,
  COBWEB_SHADOW_TORCH,
  buildDoorGeometry,
  buildFlameGeometry,
  buildPortalGeometry,
  buildSlabGeometry,
  buildTorchBodyGeometry,
  buildWallGeometry,
  HANDLE_TOP,
  PORTAL_GLOW_NEAR,
  PORTAL_RECESS,
  WALL_HEIGHT,
} from './mazegeometry';
import { PALETTES } from './palette';
import { CORE_INSET, layBricks } from './bricks';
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
    const all = faces(geometry);
    expectOutwardWinding(geometry);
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
    // It stands inside the wall, between the posts of its door frame.
    expect(portal[0].center[2]).toBeCloseTo(WALL_THICKNESS - PORTAL_RECESS);
    expect(portal[0].center[2]).toBeGreaterThan(0);
    const xs = portal[0].corners.map((corner) => corner[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(
      (1 - 2 * DOOR_JAMB) * CELL_SIZE,
    );
  });

  it('marks only the face a decal is on', () => {
    const decor = emptyDecor(maze);
    decor.walls[decorIndex(maze, 0, 2, West)] = DECAL_MOSS_PATCH;
    decor.walls[decorIndex(maze, 0, 1, East)] = DECAL_MOSS_PATCH | DECAL_FLIP;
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
  const blocks = buildBrickGeometries(map, work);
  const geometries = blocks.map((block) => block.detailed);

  it('draws every brick once, as a copy of one unit brick', () => {
    let count = 0;
    for (const geometry of geometries) {
      count += geometry.instanceCount;
      for (const name of ['box', 'size', 'wall', 'tone']) {
        expect(geometry.getAttribute(name).count).toBe(geometry.instanceCount);
      }
      // All share the unit brick.
      expect(geometry.getAttribute('position')).toBe(
        geometries[0].getAttribute('position'),
      );
    }
    expect(count).toBe(work.bricks.length);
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

describe('buildDoorGeometry', () => {
  const maze = corridor();
  /** Vertices of the frame around the exit, which is built first. */
  const exitCount = buildDoorGeometry(
    maze,
    emptyDecor(maze),
    PALETTES[0].wall,
  ).getAttribute('position').count;
  /** An attribute of the doorways alone, without the exit's frame. */
  const ofDoors = (geometry: BufferGeometry, name: string): number[][] =>
    values(geometry, name).slice(exitCount);

  it('frames the exit, even when there are no doorways', () => {
    const geometry = buildDoorGeometry(
      maze,
      emptyDecor(maze),
      PALETTES[0].wall,
    );
    expectOutwardWinding(geometry);
    const x0 = tileStart(maze.exit.x * 2 + 1);
    const positions = values(geometry, 'position');
    expect(positions.length).toBeGreaterThan(0);
    for (const [x, y, z] of positions) {
      expect(x).toBeGreaterThanOrEqual(x0 - 1e-6);
      expect(x).toBeLessThanOrEqual(x0 + CELL_SIZE + 1e-6);
      // From the face of the wall back to where the portal stands.
      expect(z).toBeLessThanOrEqual(WALL_THICKNESS + 1e-6);
      expect(z).toBeGreaterThanOrEqual(WALL_THICKNESS - PORTAL_RECESS - 1e-6);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(WALL_HEIGHT);
    }
    // The frame, and the mortar behind it.
    const styles = values(geometry, 'frame').map(([style]) => style);
    expect(new Set(styles)).toEqual(new Set([0, EXIT_DOOR_STYLE]));
    // The wall around the opening faces into the maze.
    expect(faces(geometry).some((face) => face.normal[2] === 1)).toBe(true);
  });

  it('keeps the middle of every doorway open and stands a post each side', () => {
    for (const style of DOOR_STYLES) {
      const decor = emptyDecor(maze);
      decor.doors[decorIndex(maze, 0, 2, North)] = style;
      decor.doors[decorIndex(maze, 0, 1, South)] = style;
      const geometry = buildDoorGeometry(maze, decor, PALETTES[0].wall);
      expectOutwardWinding(geometry);
      const x0 = tileStart(1);
      const z0 = tileStart(4);
      const positions = ofDoors(geometry, 'position');
      expect(positions.length).toBeGreaterThan(0);
      let lowestInGap = Infinity;
      let lowestAtSide = Infinity;
      for (const [x, y, z] of positions) {
        expect(x).toBeGreaterThanOrEqual(x0 - 1e-6);
        expect(x).toBeLessThanOrEqual(x0 + CELL_SIZE + 1e-6);
        expect(z).toBeGreaterThanOrEqual(z0 - 1e-6);
        expect(z).toBeLessThanOrEqual(z0 + WALL_THICKNESS + 1e-6);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(WALL_HEIGHT);
        const u = (x - x0) / CELL_SIZE;
        if (u > DOOR_JAMB + 1e-3 && u < 1 - DOOR_JAMB - 1e-3) {
          // Between the posts nothing hangs below the clearance of the
          // style at that point, which is always above eye level.
          const across = (u - DOOR_JAMB) / (1 - 2 * DOOR_JAMB);
          expect(y).toBeGreaterThanOrEqual(doorClearance(style, across) - 2e-3);
          expect(y).toBeGreaterThan(0.5);
          lowestInGap = Math.min(lowestInGap, y);
        } else {
          lowestAtSide = Math.min(lowestAtSide, y);
        }
      }
      // The posts reach the floor.
      expect(lowestAtSide).toBe(0);
      expect(lowestInGap).toBeGreaterThan(0.5);
      // Faces look out of both ends of the passage, down from the top and
      // inward from each post.
      const normals = faces(geometry)
        .slice(exitCount / 4)
        .map((face) => face.normal);
      expect(normals.some((n) => n[2] === -1)).toBe(true);
      expect(normals.some((n) => n[2] === 1)).toBe(true);
      expect(normals.some((n) => n[1] < -0.3)).toBe(true);
      expect(normals.some((n) => n[0] === 1)).toBe(true);
      expect(normals.some((n) => n[0] === -1)).toBe(true);
      expect(normals.every((n) => n[1] <= 1e-6)).toBe(true);
    }
  });

  it('backs the frame on each face of the wall with mortar', () => {
    const decor = emptyDecor(maze);
    decor.doors[decorIndex(maze, 0, 1, South)] = DOOR_STYLES[0];
    const geometry = buildDoorGeometry(maze, decor, PALETTES[0].wall);
    const positions = ofDoors(geometry, 'position');
    const styles = ofDoors(geometry, 'frame');
    const frameUvs = ofDoors(geometry, 'frameUv');
    const depths = ofDoors(geometry, 'frameDepth');
    const checked = [0, 0];
    positions.forEach(([x, y, z], index) => {
      if (depths[index][0] >= 0) {
        // A surface inside the opening, not a face of the wall.
        return;
      }
      expect(frameUvs[index][0]).toBeCloseTo((x - tileStart(1)) / CELL_SIZE);
      expect(frameUvs[index][1]).toBeCloseTo(y);
      // The frame is on the face of the wall; the mortar is set back
      // behind the faces of the bricks.
      const framed = styles[index][0] !== 0;
      expect(framed ? DOOR_STYLES[0] : 0).toBe(styles[index][0]);
      const fromFace = Math.min(z - tileStart(4), tileEnd(4) - z);
      expect(fromFace).toBeCloseTo(framed ? 0 : CORE_INSET);
      checked[framed ? 0 : 1]++;
    });
    expect(checked[0]).toBeGreaterThan(0);
    expect(checked[1]).toBe(checked[0]);
  });

  it('lights the inside of the exit frame from the portal, and no other', () => {
    const decor = emptyDecor(maze);
    decor.doors[decorIndex(maze, 0, 1, South)] = EXIT_DOOR_STYLE;
    const geometry = buildDoorGeometry(maze, decor, PALETTES[0].wall);
    const glows = values(geometry, 'glow');
    const depths = values(geometry, 'frameDepth');
    let lit = 0;
    glows.forEach(([glow], index) => {
      const [depth] = depths[index];
      if (index >= exitCount || depth < 0) {
        // Doorways in the maze, and the face of the wall around the exit.
        expect(glow).toBe(0);
        return;
      }
      lit++;
      // Brightest at the portal, at the far end of the opening.
      expect(glow).toBeCloseTo(depth === 1 ? 1 : PORTAL_GLOW_NEAR);
    });
    expect(lit).toBeGreaterThan(0);
  });

  it('carries the frame through the wall inside the opening', () => {
    for (const style of DOOR_STYLES) {
      const decor = emptyDecor(maze);
      decor.doors[decorIndex(maze, 0, 1, South)] = style;
      const geometry = buildDoorGeometry(maze, decor, PALETTES[0].wall);
      const positions = ofDoors(geometry, 'position');
      const styles = ofDoors(geometry, 'frame');
      const frameUvs = ofDoors(geometry, 'frameUv');
      const depths = ofDoors(geometry, 'frameDepth');
      const outline = doorOutline(style).points;
      const z0 = tileStart(4);
      let inside = 0;
      positions.forEach(([x, y, z], index) => {
        const depth = depths[index][0];
        if (depth < 0) {
          return;
        }
        inside++;
        expect(styles[index][0]).toBe(style);
        // The depth runs from one face of the wall to the other.
        expect(depth).toBeCloseTo((z - z0) / WALL_THICKNESS);
        // The point is on the outline of the opening.
        const [u, height] = frameUvs[index];
        expect(u).toBeCloseTo((x - tileStart(1)) / CELL_SIZE);
        expect(height).toBeCloseTo(y);
        const onOutline = outline.some(
          ([pu, ph]) => Math.abs(pu - u) < 1e-5 && Math.abs(ph - height) < 1e-5,
        );
        expect(onOutline).toBe(true);
      });
      // One surface for every stretch of the outline.
      expect(inside).toBe((outline.length - 1) * 4);
    }
  });

  it('builds a frame once for an opening recorded from both sides', () => {
    const one = emptyDecor(maze);
    one.doors[decorIndex(maze, 0, 1, South)] = DOOR_STYLES[0];
    const both = emptyDecor(maze);
    both.doors[decorIndex(maze, 0, 1, South)] = DOOR_STYLES[0];
    both.doors[decorIndex(maze, 0, 2, North)] = DOOR_STYLES[0];
    const count = (decor: typeof one): number =>
      buildDoorGeometry(maze, decor, PALETTES[0].wall).getAttribute('position')
        .count;
    expect(count(both)).toBe(count(one));
    expect(count(one)).toBeGreaterThan(exitCount);
  });

  it('builds a frame for every doorway of a generated maze', () => {
    const { maze: big, decor } = createGame({
      width: 12,
      height: 12,
      seed: 'doors',
    });
    let doorways = 0;
    for (let y = 0; y < big.height; y++) {
      for (let x = 0; x < big.width; x++) {
        for (const dir of [East, South]) {
          if (decor.doors[decorIndex(big, x, y, dir)] !== 0) {
            doorways++;
          }
        }
      }
    }
    expect(doorways).toBeGreaterThan(0);
    const geometry = buildDoorGeometry(big, decor, PALETTES[0].wall);
    const perDoorway =
      (geometry.getAttribute('position').count - exitCount) / doorways;
    expect(Number.isInteger(perDoorway)).toBe(true);
    expect(perDoorway).toBeGreaterThan(0);
  });
});

/** Three triangles of web, and the same again for each of four shadows. */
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
    decor.walls[decorIndex(maze, 0, 0, West)] = kind;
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
    decor.walls[decorIndex(maze, 0, 0, West)] = patternsOf('cobweb')[0];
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
    const { maze, decor } = createGame({ width: 16, height: 16, seed: 'web' });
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
