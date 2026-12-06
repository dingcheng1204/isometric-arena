// Puts players into rooms and drives every room's fixed-step loop, removing rooms once empty.
// Public play: the first public room with a free slot, else a new one (r1, r2, …).
// Private play (?room=name): the room with that name, opened on first use; nobody else lands there.

import { createArenaMap, type ArenaMap } from '@arena/shared';
import { Room, type ClientLink, type PlayerSlot } from './room';

export interface Placement {
  room: Room;
  slot: PlayerSlot;
}

/** A named room already has MAX_PLAYERS players. */
export class RoomFullError extends Error {
  constructor(readonly roomName: string) {
    super(`room ${roomName} is full`);
  }
}

export class RoomManager {
  private readonly publicRooms = new Map<string, Room>();
  private readonly namedRooms = new Map<string, Room>();
  private readonly map: ArenaMap = createArenaMap();
  private roomNumber = 1;

  constructor(private readonly newToken: () => string) {}

  /** Every room, public and private. */
  get rooms(): ReadonlyMap<string, Room> {
    return new Map([...this.publicRooms, ...[...this.namedRooms].map(([n, r]) => [`@${n}`, r] as const)]);
  }

  /** Joins a public room, or the private room `roomName`. Throws RoomFullError if that room is full. */
  join(name: string, link: ClientLink, roomName?: string): Placement {
    if (roomName !== undefined) {
      let room = this.namedRooms.get(roomName);
      if (!room) {
        room = this.newRoom(roomName);
        this.namedRooms.set(roomName, room);
      }
      if (room.isFull) throw new RoomFullError(roomName);
      return { room, slot: room.join(name, link) };
    }
    let room = [...this.publicRooms.values()].find((r) => !r.isFull);
    if (!room) {
      room = this.newRoom(`r${this.roomNumber++}`);
      this.publicRooms.set(room.id, room);
    }
    return { room, slot: room.join(name, link) };
  }

  resume(token: string, link: ClientLink): Placement | null {
    for (const room of this.allRooms()) {
      const slot = room.resume(token, link);
      if (slot) return { room, slot };
    }
    return null;
  }

  tick(dt: number, nowSec: number): void {
    for (const room of this.allRooms()) room.tick(dt, nowSec);
    for (const rooms of [this.publicRooms, this.namedRooms]) {
      for (const [id, room] of rooms) if (room.isEmpty) rooms.delete(id);
    }
  }

  get playerCount(): number {
    let n = 0;
    for (const r of this.allRooms()) n += r.playerCount;
    return n;
  }

  private allRooms(): Room[] {
    return [...this.publicRooms.values(), ...this.namedRooms.values()];
  }

  private newRoom(id: string): Room {
    return new Room(id, this.map, { withDummies: true, newToken: this.newToken });
  }
}
