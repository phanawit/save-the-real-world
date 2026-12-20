import '@fontsource/noto-sans-thai/400.css';
import '@fontsource/noto-sans-thai/700.css';
import '@fontsource/noto-sans-thai/800.css';
import * as THREE from 'three';
import { Game } from './game';
import { Sfx } from './audio';
import { S } from './strings';
import { CameraController } from './view/camera';
import { City, loadCityModel } from './view/city';
import { Effects } from './view/effects';
import { UnitViews } from './view/units';
import { loadUnitModels } from './view/models';
import { IS_TOUCH, blockBrowserZoom } from './device';

declare global {
  interface Window { __game?: Game; __render?: () => void; __renderer?: THREE.WebGLRenderer }
}

async function main(): Promise<void> {
  const app = document.getElementById('app')!;
  blockBrowserZoom();

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  // มือถือจอละเอียดสูง: วาดละเอียดขึ้นนิดหน่อยให้คม แต่ไม่เต็มความละเอียดจอ (เครื่องจะร้อน/กระตุก)
  renderer.setPixelRatio(IS_TOUCH ? Math.min(window.devicePixelRatio || 1, 1.25) : 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  app.appendChild(renderer.domElement);

  const loading = document.createElement('div');
  loading.textContent = S.loading;
  loading.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
    'color:#fff;font:700 28px "Noto Sans Thai","Leelawadee UI",Tahoma,sans-serif;background:#07080c;z-index:50';
  document.body.appendChild(loading);
  const [, cityModel] = await Promise.all([loadUnitModels(), loadCityModel()]);
  loading.remove();

  const scene = new THREE.Scene();
  const cam = new CameraController(renderer.domElement);
  const city = new City(scene, renderer, cityModel);
  const fx = new Effects(scene);
  const units = new UnitViews(scene, fx);
  const sfx = new Sfx();
  const game = new Game({ scene, dom: renderer.domElement, cam, city, fx, units, sfx });

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    cam.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  const render = (): void => renderer.render(scene, cam.camera);
  window.__game = game;
  window.__render = render;
  window.__renderer = renderer;

  const clock = new THREE.Clock();
  const loop = (): void => {
    requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.1);
    if (game.renderPaused) return;   // คลิปเปิดตัวบอสปิดเต็มจอ: พักการวาด 3D ให้คลิปลื่น
    game.update(dt);
    render();
  };
  loop();
}

void main();
