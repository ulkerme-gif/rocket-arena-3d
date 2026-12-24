import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { floorAt } from '../arena/surface.js';
import { getBallTexture } from './textures.js';

const UP = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _floor = {};

/** The ball plus the white ring on the ground right below it (shows where a high ball comes down). */
export class BallView {
  constructor(radius, parent, dims = null) {
    this.radius = radius;
    this.dims = dims;
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 48, 32),
      new THREE.MeshStandardMaterial({ map: getBallTexture(), roughness: 0.38, metalness: 0.02 }),
    );
    this.mesh.castShadow = true;
    this.mesh.name = 'ball';
    parent.add(this.mesh);

    const ring = [new THREE.RingGeometry(radius * 1.12, radius * 1.2, 64)];
    for (let i = 0; i < 4; i++) ring.push(new THREE.RingGeometry(radius * 0.88, radius * 0.95, 16, 1, i * (Math.PI / 2) + 0.18, Math.PI / 2 - 0.36));
    this.marker = new THREE.Mesh(
      mergeGeometries(ring).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    );
    this.marker.name = 'ball-marker';
    this.marker.renderOrder = 1;
    parent.add(this.marker);
  }

  update(pos, quat, visible) {
    this.mesh.position.copy(pos);
    this.mesh.quaternion.copy(quat);
    this.mesh.visible = visible;
    this.marker.visible = visible;
    if (!visible) return;
    const f = this.dims ? floorAt(this.dims, pos.x, pos.z, _floor) : { y: 0, nx: 0, ny: 1, nz: 0 };
    const height = Math.max(0, pos.y - this.radius - f.y);
    this.marker.position.set(pos.x, f.y, pos.z).addScaledVector(_n.set(f.nx, f.ny, f.nz), 0.03);
    this.marker.quaternion.setFromUnitVectors(UP, _n);
    this.marker.scale.setScalar(1 + Math.min(height, 14) * 0.03);
    this.marker.material.opacity = 0.45 + 0.5 * Math.min(1, height / 2.5);
  }
}
