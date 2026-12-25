import * as THREE from 'three';

/**
 * Car paint: one material per paint job, one shader for all of them.
 * The design's two textures hold everything but the colour:
 *   map          colour of the unpainted parts (glass, tyres, metal, lamps); black where there is paint
 *   roughnessMap R main paint, G second paint (both with the baked shading, square root), B roughness,
 *                upper half = metal; R and G together = a lamp
 * So four paint jobs of a car share its meshes and textures and cost the same to draw.
 */
export function carPaint(source, { main, accent }) {
  const map = source.map ?? null;
  const mask = source.roughnessMap ?? source.metalnessMap ?? null;
  const m = new THREE.MeshStandardMaterial({ map, roughnessMap: mask, roughness: 1, metalness: 1 });
  m.name = source.name;
  if (!map || !mask) { m.color.set(main); m.roughness = 0.4; m.metalness = 0.3; return m; }
  const uniforms = { carMain: { value: new THREE.Color(main) }, carAccent: { value: new THREE.Color(accent) } };
  m.userData.paint = uniforms;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 carMain, carAccent;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 carMask = texture2D( roughnessMap, vRoughnessMapUv ).rgb;
        float carLamp = min( carMask.r, carMask.g );
        vec2 carCoat = carMask.rg - carLamp;
        carCoat *= carCoat;
        diffuseColor.rgb += carMain * carCoat.r + carAccent * carCoat.g;`)
      .replace('#include <roughnessmap_fragment>', `float carMetal = step( 0.5, carMask.b );
        float roughnessFactor = clamp( ( carMask.b - mix( 0.02, 0.53, carMetal ) ) / 0.45, 0.04, 1.0 );`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = max( carMetal, 0.35 * min( ( carCoat.r + carCoat.g ) * 3.0, 1.0 ) );')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * carLamp;');
  };
  m.customProgramCacheKey = () => 'car-paint';
  return m;
}
