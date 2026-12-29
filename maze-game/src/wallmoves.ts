import {
  closeWall,
  DX,
  DY,
  inBounds,
  isShaft,
  openWall,
  type Direction,
  type Maze,
} from './maze';
import type { Walks } from './walks';

/** A side of a place: the wall or the opening between it and another. */
export interface Side {
  readonly place: number;
  readonly dir: Direction;
}

/** A maze whose walls are moved after it has been carved. */
export class WallMover {
  /** `walks` are those of `mazes`; both are changed in place. */
  constructor(
    readonly mazes: readonly Maze[],
    readonly walks: Walks,
  ) {}

  isStairs(place: number): boolean {
    const { x, y } = this.walks.cellAt(place);
    return isShaft(this.mazes[this.walks.floorAt(place)], x, y);
  }

  /** The place on a side of another on its own floor, -1 off the board. */
  beside(place: number, dir: Direction): number {
    const { walks } = this;
    const floor = walks.floorAt(place);
    const cell = walks.cellAt(place);
    const x = cell.x + DX[dir];
    const y = cell.y + DY[dir];
    return inBounds(this.mazes[floor], x, y) ? walks.place(floor, x, y) : -1;
  }

  /** Puts up a wall, or takes it out. */
  setWall({ place, dir }: Side, isUp: boolean): void {
    const floor = this.walks.floorAt(place);
    const { x, y } = this.walks.cellAt(place);
    if (isUp) {
      closeWall(this.mazes[floor], x, y, dir);
      this.walks.close(floor, x, y, dir);
    } else {
      openWall(this.mazes[floor], x, y, dir);
      this.walks.open(floor, x, y, dir);
    }
  }
}
