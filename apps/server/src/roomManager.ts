// Puts players into rooms (the first room with a free slot, else a new one), drives every room's
// fixed-step loop and removes empty rooms.

import { createArenaMap, type ArenaMap } from '@arena/shared';
import { Room, type ClientLink, type PlayerSlot } from './room';

export interface Placement {
  room: Room;
  slot: PlayerSlot;
}

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private readonly map: ArenaMap = createArenaMap();
  private roomNumber = 1;

  constructor(private readonly newToken: () => string) {}

  join(name: string, link: ClientLink): Placement {
    let room = [...this.rooms.values()].find((r) => !r.isFull);
    if (!room) {
      room = new Room(`r${this.roomNumber++}`, this.map, { withDummies: true, newToken: this.newToken });
      this.rooms.set(room.id, room);
    }
    return { room, slot: room.join(name, link) };
  }

  resume(token: string, link: ClientLink): Placement | null {
    for (const room of this.rooms.values()) {
      const slot = room.resume(token, link);
      if (slot) return { room, slot };
    }
    return null;
  }

  tick(dt: number, nowSec: number): void {
    for (const room of this.rooms.values()) room.tick(dt, nowSec);
    for (const [id, room] of this.rooms) if (room.isEmpty) this.rooms.delete(id);
  }

  get playerCount(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.playerCount;
    return n;
  }
}
