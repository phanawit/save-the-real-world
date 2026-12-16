import '@fontsource/noto-sans-thai/400.css';
import '@fontsource/noto-sans-thai/700.css';
import '@fontsource/noto-sans-thai/800.css';
import * as THREE from 'three';
import { UNIT_KINDS } from './config';
import { Game } from './game';
import { Sfx } from './audio';
import { S } from './strings';
import { CameraController } from './view/camera';
import { City, loadCityModel } from './view/city';
import { Effects } from './view/effects';
import { UnitViews } from './view/units';
import { loadUnitModels, renderThumbnails } from './view/models';

declare global {
  interface Window { __game?: Game; __render?: () => void; __renderer?: THREE.WebGLRenderer }
}

async function main(): Promise<void> {
  const app = document.getElementById('app')!;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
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
  const thumbs = renderThumbnails(UNIT_KINDS, renderer);
  const game = new Game({ scene, dom: renderer.domElement, cam, city, fx, units, sfx, thumbs });
  renderer.domElement.addEventListener('webglcontextrestored', () => game.hud.setThumbs(renderThumbnails(UNIT_KINDS, renderer)));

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
    game.update(Math.min(clock.getDelta(), 0.1));
    render();
  };
  loop();
}

void main();
