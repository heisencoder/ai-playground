import { DEGREES_PER_RADIAN } from './math';
import {
  LinearSRGBColorSpace,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { cameraFocus, type CameraPose } from './camera';
import { markSeenFrom, markSeenThroughStairs } from './chunks';
import { FLOOR_DROP, stairsInView, type Stairway } from './floors';
import {
  buildStairScene,
  EYE_HEIGHT,
  FloorScene,
  SharedArt,
  type Arrival,
  type ChestOpening,
} from './floorscene';
import { ResourcePool } from './gpu';
import type { Level } from './level';
import type { UnlockedDoor } from './lockeddoors';
import type { SampleRegion } from './lightmap';
import type { GemKind } from './torch';
import {
  mossPulse,
  torchFlicker,
  torchLightFor,
  torchSway,
  wallTorchFlicker,
} from './torchlight';
import { worldToCell } from './world';

/** What changes from one frame to the next. */
export interface Frame {
  readonly camera: CameraPose;
  /** The cell being entered for the first time, if any. */
  readonly arrival: Arrival | null;
  /** The chest that is being opened, if any. */
  readonly opening: ChestOpening | null;
  /** The floor the player is on. */
  readonly floor: number;
  /**
   * For each floor: cell indices of the gems still there and of the
   * rubies there were at the start, cells walked,
   * which secret doors the player has been through and which locked doors
   * they have opened.
   */
  readonly floors: readonly {
    readonly gems: ReadonlySet<number>;
    readonly rubies: ReadonlySet<number>;
    readonly visited: Uint8Array;
    readonly secrets: readonly { found: boolean }[];
    readonly unlocked: readonly UnlockedDoor[];
  }[];
  /** How far the player's torch reaches, in cells (may be fractional). */
  readonly torchRange: number;
  /** Seconds since the view started; drives flicker and animation. */
  readonly time: number;
}

/** Tangent of half the horizontal field of view; about 80 degrees across. */
export const VIEW_HALF_WIDTH = 0.85;
/** The widest and narrowest screen shapes the horizontal view is kept for. */
const MIN_ASPECT = 0.74;
const MAX_ASPECT = 2.67;
const NEAR = 0.02;
const FAR = 200;
const MAX_PIXEL_RATIO = 2;
const BLACK = 0x000000;
/** World height the camera rises per unit of head bob. */
const BOB_HEIGHT = 2;
/** The player's torch and the wall torches sway out of step. */
const PLAYER_SWAY_PHASE = 0;
const FLAME_SWAY_PHASE = 1.7;

/**
 * Vertical field of view, in degrees, for a screen shape. The horizontal
 * view is fixed, except on screens too narrow or too wide for that.
 */
export function verticalFov(aspect: number): number {
  const shape = Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, aspect));
  return 2 * Math.atan(VIEW_HALF_WIDTH / shape) * DEGREES_PER_RADIAN;
}

/** Draws the first-person view of a maze with WebGL. */
export class MazeView {
  private readonly renderer: WebGLRenderer;
  private readonly camera = new PerspectiveCamera(verticalFov(1), 1, NEAR, FAR);
  private readonly art = new SharedArt();
  /** The floors of the current maze, from the top down. */
  private floors: FloorScene[] = [];
  /** The stairways, drawn in the coordinates of the lowest floor. */
  private stairScene = new Scene();
  /** The time of the frame before, for what moves at a steady rate. */
  private lastTime = 0;
  private stairs: readonly Stairway[] = [];
  private readonly stairResources = new ResourcePool();

  /** Throws if the browser cannot provide a WebGL 2 context. */
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    // The shaders work directly in display colors, as the palettes do.
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearColor(BLACK);
    // Every floor is drawn into the same picture.
    this.renderer.autoClear = false;
  }

  /** Replaces the maze on show: its floors from the top down. */
  setLevel(levels: readonly Level[], stairs: readonly Stairway[]): void {
    for (const floor of this.floors) {
      floor.dispose();
    }
    this.stairScene.clear();
    this.stairResources.dispose();
    this.stairs = stairs;
    this.floors = levels.map(
      (level, index) =>
        new FloorScene(level, index, levels.length, stairs, this.art),
    );
    const lowest = this.floors.at(-1);
    if (lowest !== undefined) {
      this.stairScene = buildStairScene(stairs, lowest, this.stairResources);
    }
  }

  /**
   * Shows the light from one kind of gem of a floor again, after it has changed
   * within `region`.
   */
  refreshGemLight(floor: number, kind: GemKind, region: SampleRegion): void {
    this.floors.at(floor)?.refreshGemLight(kind, region);
  }

  /**
   * Shows doors that were opened before a run was resumed as open already,
   * instead of opening them again.
   */
  settle(floors: Frame['floors']): void {
    this.floors.forEach((floor, index) => {
      floor.syncSecrets(floors[index].secrets, Infinity);
      floor.syncUnlocked(floors[index].unlocked, Infinity);
    });
  }

  /** Sets the size of the drawing in CSS pixels. */
  resize(width: number, height: number, pixelRatio: number): void {
    this.renderer.setPixelRatio(Math.min(MAX_PIXEL_RATIO, pixelRatio));
    this.renderer.setSize(width, height, false);
    const aspect = width / Math.max(1, height);
    this.camera.aspect = aspect;
    this.camera.fov = verticalFov(aspect);
    this.camera.updateProjectionMatrix();
  }

  render(frame: Frame): void {
    const { camera: pose, time, arrival } = frame;
    const player = cameraFocus(pose);
    const torch = torchLightFor(frame.torchRange);
    const elapsed = Math.max(0, time - this.lastTime);
    this.lastTime = time;
    this.art.time.value = time;
    this.art.torchSway.value.set(...torchSway(time, PLAYER_SWAY_PHASE));
    this.art.flameSway.value.set(...torchSway(time, FLAME_SWAY_PHASE));
    this.renderer.clear();

    // The floor the player is on goes last, over what shows of the others
    // through a stairway; those are skipped where none can be in view.
    const stairs = stairsInView(this.stairs, player.x, player.y);
    const order = this.floors
      .map((_, index) => index)
      .filter((index) => index !== frame.floor && stairs.length > 0);
    order.push(frame.floor);
    for (const index of order) {
      const floor = this.floors.at(index);
      if (floor === undefined) {
        continue;
      }
      // The height of the eye above this floor.
      const height =
        EYE_HEIGHT + pose.bob * BOB_HEIGHT + pose.height + index * FLOOR_DROP;
      const level = Math.cos(pose.pitch);
      this.camera.position.set(pose.x, height, pose.y);
      this.camera.lookAt(
        pose.x + Math.cos(pose.angle) * level,
        height + Math.sin(pose.pitch),
        pose.y + Math.sin(pose.angle) * level,
      );
      const { lighting } = floor;
      lighting.uEye.value.copy(this.camera.position);
      lighting.uTorchPosition.value.set(player.x, height, player.y);
      lighting.uTorchIntensity.value = torch.intensity;
      lighting.uTorchFlicker.value = torchFlicker(time);
      lighting.uPulse.value.set(wallTorchFlicker(time), mossPulse(time));

      floor.seen.fill(0);
      if (index === frame.floor) {
        // The camera is in the player's cell or just behind it.
        for (const at of [pose, player]) {
          markSeenFrom(
            floor.seen,
            floor.sight,
            Math.floor(worldToCell(at.x)),
            Math.floor(worldToCell(at.y)),
          );
        }
      } else {
        markSeenThroughStairs(floor.seen, floor.sight, stairs);
      }
      floor.showChunks(this.camera.position);
      // A stairway is walked on both floors at once.
      const arriving =
        arrival !== null &&
        (arrival.floor === index || floor.isShaft(arrival.cell))
          ? arrival
          : null;
      floor.syncVisited(frame.floors[index].visited, arriving);
      floor.syncGems(frame.floors[index], time);
      floor.syncSecrets(frame.floors[index].secrets, elapsed);
      floor.syncUnlocked(frame.floors[index].unlocked, elapsed);
      floor.syncChests(frame.opening?.floor === index ? frame.opening : null);
      this.renderer.render(floor.scene, this.camera);
      if (index === this.floors.length - 1) {
        this.renderer.render(this.stairScene, this.camera);
      }
    }
  }
}
