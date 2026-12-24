import * as THREE from 'three';
import { createHaloTexture, createPadTexture } from './textures.js';

const GLOW = new THREE.Color(0xffb52e);
const _m = new THREE.Matrix4();
const _c = new THREE.Color();

/**
 * Boost pads: a dark plate with a glowing ring; the six big ones also carry a floating orb.
 * Taken pads go dark until they respawn. Drawn as a few instanced meshes instead of ~80 objects.
 */
export class BoostPadView {
  constructor(pads, parent) {
    this.group = new THREE.Group();
    this.group.name = 'boost-pads';
    this.kinds = [false, true].map((big) => this._buildKind(pads.filter((p) => p.big === big), big));

    this.halo = createHaloTexture();
    const orbGeo = new THREE.SphereGeometry(0.36, 20, 14);
    const orbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd36a).multiplyScalar(1.7) });
    const haloMat = new THREE.SpriteMaterial({ map: this.halo, color: GLOW, opacity: 0.75, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.orbs = pads.filter((p) => p.big).map((pad) => {
      const orb = new THREE.Group();
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(2.1);
      orb.add(new THREE.Mesh(orbGeo, orbMat), halo);
      orb.position.set(pad.x, 1.05, pad.z);
      this.group.add(orb);
      return { pad, orb };
    });
    parent.add(this.group);
  }

  _buildKind(pads, big) {
    const r = big ? 1.35 : 0.68;
    // Glowing rim, dark plate, glowing symbols: readable from across the field and from right above.
    const rim = new THREE.InstancedMesh(new THREE.CylinderGeometry(r * 0.96, r * 1.06, 0.09, big ? 36 : 24), new THREE.MeshBasicMaterial(), pads.length);
    const plate = new THREE.InstancedMesh(new THREE.CircleGeometry(r * 0.84, big ? 36 : 24).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x353d47 }), pads.length);
    plate.receiveShadow = true;
    const top = new THREE.InstancedMesh(
      new THREE.CircleGeometry(r * 0.84, big ? 36 : 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: createPadTexture(big), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      pads.length,
    );
    pads.forEach((pad, i) => {
      rim.setMatrixAt(i, _m.makeTranslation(pad.x, 0.045, pad.z));
      plate.setMatrixAt(i, _m.makeTranslation(pad.x, 0.1, pad.z));
      top.setMatrixAt(i, _m.makeTranslation(pad.x, 0.115, pad.z));
      rim.setColorAt(i, GLOW);
      top.setColorAt(i, GLOW);
    });
    for (const mesh of [rim, plate, top]) { mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; this.group.add(mesh); }
    top.renderOrder = 1;
    return { pads, rim, top };
  }

  update(time) {
    for (const { pads, rim, top } of this.kinds) {
      pads.forEach((pad, i) => {
        const k = pad.active ? 1.15 + 0.15 * Math.sin(time * 3 + pad.index) : 0.14;
        rim.setColorAt(i, _c.copy(GLOW).multiplyScalar(k));
        top.setColorAt(i, _c.multiplyScalar(1.2));
      });
      rim.instanceColor.needsUpdate = top.instanceColor.needsUpdate = true;
    }
    for (const { pad, orb } of this.orbs) {
      orb.visible = pad.active;
      orb.position.y = 1.05 + 0.1 * Math.sin(time * 2 + pad.index);
    }
  }
}
