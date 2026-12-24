// What a hit looks like (plan 3.2): the event `gore` says where and what came off, this does the rest.
import * as THREE from 'three';
import type { GameEvent, HitZone, Vec3 } from '../../../shared/protocol';
import { ANIM } from '../zombies/anim';
import { FLAG } from '../zombies/bodies';
import { type Kit, seeded } from '../zombies/context';
import type { Horde, Zed } from '../zombies/horde';
import { ROW } from '../zombies/skeleton';
import { Corpses } from './corpses';
import { Splatter } from './splatter';

const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);

export class Gore {
  readonly splat: Splatter; readonly corpses: Corpses; private row = new Float32Array(ROW); private rnd = seeded(23);
  constructor(private kit: Kit, private horde: Horde) {
    this.splat = new Splatter(kit); this.corpses = new Corpses(kit);
    horde.onDrag = z => this.splat.decal(z.p.x, z.p.z, 1.0, z.p.y, z.yaw);
  }
  hit(e: Extract<GameEvent, { kind: 'gore' }>) { this.wound(e.id, e.zone, e.p, e.dir, e.off, e.dead); }
  wound(id: number, zone: HitZone, p: Vec3, dir: Vec3, off: boolean, dead: boolean) {
    const z = this.horde.all.get(id), S = this.splat; _p.fromArray(p); _d.fromArray(dir).normalize(); const feet = z ? z.p.y : _p.y - 1.2;
    S.puff(_p, _d, dead ? 9 : 5, 1.6, 0.11);
    S.decal(_p.x + _d.x * (0.4 + this.rnd() * 1.1), _p.z + _d.z * (0.4 + this.rnd() * 1.1), dead ? 1.3 : 0.7, feet);
    if (off && zone === 'head') { S.puff(_p, UP, 12, 2.6, 0.17); S.chunk(_p, _d, 4); if (z) z.flags |= FLAG.headless; }
    if (off && zone === 'leg') { S.puff(_p, _d, 8, 2, 0.13); S.chunk(_p, _d, 2); S.decal(_p.x, _p.z, 0.9, feet); if (z && !(z.flags & (FLAG.legL | FLAG.legR))) z.flags |= id & 1 ? FLAG.legL : FLAG.legR; }
    if (!z) return;
    if (dead) this.die(z, _d);
    else if (!off) { z.hits++; this.horde.oneShot(z, zone === 'torso' && z.hits % 3 === 0 ? ANIM.tumble : ANIM.flinch); }
  }
  private die(z: Zed, dir: THREE.Vector3) {
    this.horde.poseOf(z, this.row); this.horde.matrixOf(z, _m); _n.set(dir.x, 0, dir.z); if (_n.lengthSq() < 0.01) _n.set(-Math.sin(z.yaw), 0, -Math.cos(z.yaw)); _n.normalize();
    this.corpses.fall(z.look, z.flags, _m, this.row, _n, this.kit.stage.phys); this.horde.kill(z);
  }
  clear(props = false) { this.splat.clear(); this.corpses.clear(props); this.rnd = seeded(23); }
  update(dt: number) { this.splat.update(dt); this.corpses.update(dt); }
  dispose() { this.splat.dispose(); this.corpses.dispose(); }
}
