import {
  type BufferGeometry,
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PLATE_COUNT } from './game';
import {
  cookieGeometry,
  frostingGeometry,
  plateGeometry,
  PLATE_TOP,
  swirlGeometry,
  tableTexture,
} from './models';
import type { Point } from './motion';

const PLATE_RADIUS = 1.5;
const PLATE_SPACING = 3.2;
const LARGEST_RADIUS = 1.12;
const SMALLEST_RADIUS = 0.3;
const SWIRL_HEIGHT = 0.5;
/** The height of a whole cake of 7 or more layers. */
const CAKE_HEIGHT = 2.7;
const THICKEST_LAYER = 0.38;
/** Looking down on the table by this much, in radians. */
const CAMERA_TILT = 0.5;
const TABLE_COLOR = '#3a302b';
/** Parts of the height of the screen left free at the top and bottom. */
const MARGIN_TOP = 0.03;
const MARGIN_BOTTOM = 0.05;

/** The table with its plates and the cake. */
export class CakeScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly fog = new Fog('#15100e');
  private readonly camera = new PerspectiveCamera(24, 1, 1, 100);
  /** Layer 1, the smallest, comes first. */
  private layers: Group[] = [];
  /** The shapes of those layers, to free along with them. */
  private shapes: BufferGeometry[] = [];

  private readonly cookie = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
  });
  private readonly frosting = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.5,
  });

  /** Throws if the browser has no WebGL 2. */
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;

    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(
      new RoomEnvironment(),
      0.03,
    ).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();
    this.scene.background = new Color('#15100e');
    this.scene.fog = this.fog;

    const light = new DirectionalLight('#ffe6c8', 2.6);
    light.position.set(-4, 9, 5);
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.radius = 4;
    light.shadow.bias = -0.0005;
    light.shadow.normalBias = 0.02;
    Object.assign(light.shadow.camera, {
      left: -7,
      right: 7,
      top: 6,
      bottom: -5,
      near: 1,
      far: 20,
    });
    this.scene.add(light);

    const grain = tableTexture();
    const table = new Mesh(
      new PlaneGeometry(70, 70),
      new MeshStandardMaterial({
        color: TABLE_COLOR,
        map: grain,
        bumpMap: grain,
        bumpScale: 1.5,
        roughness: 0.62,
      }),
    );
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.scene.add(table);

    const plateShape = plateGeometry(PLATE_RADIUS);
    const china = new MeshPhysicalMaterial({
      color: '#f4efe8',
      roughness: 0.35,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    for (let i = 0; i < PLATE_COUNT; i++) {
      const plate = new Mesh(plateShape, china);
      plate.position.x = plateX(i);
      plate.castShadow = true;
      plate.receiveShadow = true;
      this.scene.add(plate);
    }
  }

  /** Bakes a cake with this many layers. Place them before drawing. */
  setLayerCount(count: number): void {
    for (const layer of this.layers) {
      this.scene.remove(layer);
    }
    for (const shape of this.shapes) {
      shape.dispose();
    }
    this.shapes = [];
    const height = layerHeight(count);
    const step = (LARGEST_RADIUS - SMALLEST_RADIUS) / (count - 1);
    this.layers = Array.from({ length: count }, (_, i) => {
      const radius = SMALLEST_RADIUS + step * i;
      const cookie = new Mesh(
        cookieGeometry(radius, height, i + 1),
        this.cookie,
      );
      const frosting = new Mesh(
        frostingGeometry(radius, height, i + 1),
        this.frosting,
      );
      const parts = [cookie, frosting];
      if (i === 0) {
        const swirl = new Mesh(
          swirlGeometry(radius * 0.86, SWIRL_HEIGHT),
          this.frosting,
        );
        swirl.position.y = height * 0.85;
        parts.push(swirl);
      }
      for (const part of parts) {
        part.castShadow = true;
        part.receiveShadow = true;
        this.shapes.push(part.geometry);
      }
      const group = new Group();
      group.add(...parts);
      this.scene.add(group);
      return group;
    });
  }

  placeLayer(layer: number, { x, y }: Point, turn: number): void {
    const group = this.layers[layer - 1];
    group.position.set(x, y, 0);
    group.rotation.y = turn;
  }

  /**
   * Fits the plates, and the space a layer needs to pass over a whole cake,
   * into the canvas.
   */
  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;

    const side = plateX(PLATE_COUNT - 1) + PLATE_RADIUS;
    const top = hoverHeight(MAX_CAKE) + layerHeight(MAX_CAKE) + SWIRL_HEIGHT;
    const points = [
      new Vector3(-side, 0.1, 0),
      new Vector3(side, 0.1, 0),
      new Vector3(-side * 0.72, 0, PLATE_RADIUS),
      new Vector3(side * 0.72, 0, PLATE_RADIUS),
      new Vector3(0, 0, PLATE_RADIUS),
      new Vector3(0, top, 0),
      new Vector3(plateX(0), top, 0),
    ];
    let near = 5;
    let far = 90;
    for (let i = 0; i < 24; i++) {
      const distance = (near + far) / 2;
      const box = this.measure(points, distance);
      const fits =
        box.maxX <= 0.97 &&
        box.maxY - box.minY <= 2 * (1 - MARGIN_TOP - MARGIN_BOTTOM);
      if (fits) {
        far = distance;
      } else {
        near = distance;
      }
    }
    const { minY, maxY } = this.measure(points, far);
    // The table fades out behind the plates, however far away they are.
    this.fog.near = far + 2;
    this.fog.far = far + 22;
    // Slide the picture up or down so that the free space is even.
    const middle = MARGIN_BOTTOM - MARGIN_TOP;
    this.camera.projectionMatrix.elements[9] += (minY + maxY) / 2 - middle;
    this.camera.projectionMatrixInverse
      .copy(this.camera.projectionMatrix)
      .invert();
  }

  private measure(
    points: readonly Vector3[],
    distance: number,
  ): { maxX: number; minY: number; maxY: number } {
    const target = new Vector3(0, 1.2, 0);
    this.camera.position
      .set(0, Math.sin(CAMERA_TILT), Math.cos(CAMERA_TILT))
      .multiplyScalar(distance)
      .add(target);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const seen = points.map((p) => p.clone().project(this.camera));
    return {
      maxX: Math.max(...seen.map((p) => Math.abs(p.x))),
      minY: Math.min(...seen.map((p) => p.y)),
      maxY: Math.max(...seen.map((p) => p.y)),
    };
  }

  /** Where the middle between two plates is, in parts of the width. */
  plateBorder(left: number): number {
    const x = (plateX(left) + plateX(left + 1)) / 2;
    return (new Vector3(x, 0, 0).project(this.camera).x + 1) / 2;
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}

/** A number of layers that makes a cake of the full height. */
const MAX_CAKE = 10;

export function plateX(plate: number): number {
  return (plate - (PLATE_COUNT - 1) / 2) * PLATE_SPACING;
}

export function layerHeight(count: number): number {
  return Math.min(THICKEST_LAYER, CAKE_HEIGHT / count);
}

/** The height of the bottom of a layer with `below` layers under it. */
export function restHeight(below: number, count: number): number {
  return PLATE_TOP + below * layerHeight(count);
}

/** The height at which a lifted layer clears every cake. */
export function hoverHeight(count: number): number {
  return restHeight(count, count) + 0.15;
}
