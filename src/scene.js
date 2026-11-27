import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { entityOf } from './sim/zones.js';

export const PRESETS = {
  overview:{target:[0,1.4,0],pos:[13.5,8.5,13]}, magasin:{target:[-8,1.2,0],pos:[-4.5,6,8]},
  atelier:{target:[1,1.2,0],pos:[7,6.5,9]}, bureau:{target:[9.5,1.2,0],pos:[13.5,5.5,7]},
  // close enough to read the sash position and the reed LED, which is the point of this preset
  window:{target:[2.4,1.55,-6.9],pos:[2.4,1.75,-3.2]}, outdoor:{target:[.75,1.5,-8.7],pos:[2.6,2.2,-12.2]},
  dashboard:{target:[9,3.3,-5.4],pos:[9,3.4,2.5]},
  // over the supervisor's shoulder: the desk laptop in front, the status wall behind it
  supervisor:{target:[8.8,1.25,-3.2],pos:[9.7,1.95,1.6]},
};
export async function loadScene(canvas) {
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2)); renderer.setSize(innerWidth,innerHeight);
  const scene=new THREE.Scene(); scene.background=new THREE.Color(0x8fb4e8); scene.fog=new THREE.Fog(0x8fb4e8,60,130);
  const camera=new THREE.PerspectiveCamera(50,innerWidth/innerHeight,.1,400); camera.position.set(...PRESETS.overview.pos);
  const controls=new OrbitControls(camera,canvas); controls.target.set(...PRESETS.overview.target); controls.enableDamping=true; controls.maxPolarAngle=Math.PI*.49; controls.minDistance=3; controls.maxDistance=55;
  const hemi=new THREE.HemisphereLight(0xbfd4ff,0x2a2f38,1.2), sun=new THREE.DirectionalLight(0xffffff,2); scene.add(hemi,sun);
  const mtl=await new MTLLoader().loadAsync('/assets/EnviroSense_Dust_AOTN_Phase2.mtl'); mtl.preload();
  const root=await new OBJLoader().setMaterials(mtl).loadAsync('/assets/EnviroSense_Dust_AOTN_Phase2.obj');
  const picks=[]; root.traverse(o=>{if(!o.isMesh)return; if(o.name.startsWith('Dash_'))o.visible=false; if(entityOf(o.name))picks.push(o);}); scene.add(root);
  const anchors=new Map(); for(const id of new Set(picks.map(o=>entityOf(o.name)))) { const m=root.getObjectByName(`${id}_marker`)||root.getObjectByName(`${id}_base`)||picks.find(o=>entityOf(o.name)===id); anchors.set(id,new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3())); }
  const ray=new THREE.Raycaster(), pointer=new THREE.Vector2();
  function pick(x,y){pointer.set(x/innerWidth*2-1,-y/innerHeight*2+1);ray.setFromCamera(pointer,camera);const hit=ray.intersectObjects(picks,false)[0];return hit?entityOf(hit.object.name):null;}
  let tween=null; function flyTo(name){const p=PRESETS[name]||anchors.has(name)&&{target:anchors.get(name).toArray(),pos:anchors.get(name).clone().add(new THREE.Vector3(3,2,4)).toArray()};if(!p)return;tween={t:0,from:camera.position.clone(),to:new THREE.Vector3(...p.pos),targetFrom:controls.target.clone(),targetTo:new THREE.Vector3(...p.target)};}
  function go(id){flyTo(id);}
  // One render loop for the whole app: main.js owns the RAF, we only advance the tween.
  function tick(dt){ if(tween){ tween.t=Math.min(1,tween.t+dt/0.8); const e=tween.t<.5?4*tween.t**3:1-(-2*tween.t+2)**3/2; camera.position.lerpVectors(tween.from,tween.to,e); controls.target.lerpVectors(tween.targetFrom,tween.targetTo,e); if(tween.t>=1)tween=null; } controls.update(); }
  addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
  return {renderer,scene,camera,controls,root,picks,anchors,sun,hemi,pick,flyTo,go,tick,PRESETS};
}
