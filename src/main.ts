import '@fontsource/noto-sans-thai/400.css';
import '@fontsource/noto-sans-thai/700.css';
import '@fontsource/noto-sans-thai/800.css';
import * as THREE from 'three';
import { UNIT_KINDS } from './config';
import { Game } from './game';
import { Sfx } from './audio';
import { S } from './strings';
import { CameraController } from './view/camera';
import { City } from './view/city';
import { Effects } from './view/effects';
import { UnitViews } from './view/units';
import { preloadUnitAssets } from './view/assets';
import { renderThumbnails } from './view/models';

declare global {
  interface Window { __game?: Game; __render?: () => void; __renderer?: THREE.WebGLRenderer }
}

async function main(): Promise<void> {
  const app = document.getElementById('app')!;

  const sandbox = new URLSearchParams(location.search).get('sandbox');
  if (sandbox === 'world') { (await import('./sandbox/world')).start(app); return; }
  if (sandbox === 'units') { (await import('./sandbox/units')).start(app); return; }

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
  try { await preloadUnitAssets(); } catch { /* ใช้รูปทรงพื้นฐานแทน */ }
  loading.remove();

  const scene = new THREE.Scene();
  const cam = new CameraController(renderer.domElement);
  const city = new City(scene, renderer);
  const fx = new Effects(scene);
  const units = new UnitViews(scene, fx);
  const sfx = new Sfx();
  const thumbs = renderThumbnails(UNIT_KINDS);
  const game = new Game({ scene, dom: renderer.domElement, cam, city, fx, units, sfx, thumbs });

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
