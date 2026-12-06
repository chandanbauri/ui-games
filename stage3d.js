// Three.js ambient 3D backdrop, reactive particle bursts, and 3D tumbling die.
// Degrades gracefully if WebGL or Three.js CDN is unavailable.

const DIE_ROTATIONS = {
  1: [0, 0, 0],
  2: [Math.PI / 2, 0, 0],
  3: [0, -Math.PI / 2, 0],
  4: [0, Math.PI / 2, 0],
  5: [-Math.PI / 2, 0, 0],
  6: [0, Math.PI, 0],
};

const PIP_LAYOUTS = {
  1: [[0.5, 0.5]],
  2: [[0.28, 0.28], [0.72, 0.72]],
  3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
  4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
  6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
};

function makeDieFaceTexture(THREE, value) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#141419';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = value === 6 || value === 1 ? '#ff4d94' : '#3d3d4a';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  ctx.fillStyle = value === 6 ? '#ff4d94' : '#fafafa';
  for (const [px, py] of PIP_LAYOUTS[value]) {
    ctx.beginPath();
    ctx.arc(px * size, py * size, 11, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function createStage3D({ bgCanvas, diceCanvas, diceFallback }) {
  const noop = {
    ready: false,
    rollDie() {},
    burst() {},
    setAccent() {},
  };

  if (!bgCanvas || !diceCanvas) return noop;

  let THREE;
  try {
    THREE = await import('three');
  } catch {
    return noop;
  }

  let bgRenderer;
  let diceRenderer;
  try {
    bgRenderer = new THREE.WebGLRenderer({ canvas: bgCanvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    diceRenderer = new THREE.WebGLRenderer({ canvas: diceCanvas, alpha: true, antialias: true });
  } catch {
    return noop;
  }

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = motionQuery.matches;
  motionQuery.addEventListener('change', (e) => {
    reducedMotion = e.matches;
  });

  // ---- Background Ambient Scene ----
  const bgScene = new THREE.Scene();
  const bgCamera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 100);
  bgCamera.position.z = 16;

  bgRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  bgRenderer.setSize(window.innerWidth, window.innerHeight, false);

  const keyLight = new THREE.PointLight(0xff4d94, 28, 45);
  keyLight.position.set(6, 7, 10);
  const fillLight = new THREE.PointLight(0xfafafa, 14, 45);
  fillLight.position.set(-7, -5, 8);
  bgScene.add(keyLight, fillLight, new THREE.AmbientLight(0xffffff, 0.45));

  const floaters = [];
  const geos = [
    new THREE.OctahedronGeometry(0.45, 0),
    new THREE.TorusGeometry(0.42, 0.12, 10, 22),
    new THREE.BoxGeometry(0.55, 0.55, 0.55),
  ];
  const mats = [
    new THREE.MeshStandardMaterial({ color: 0xff4d94, roughness: 0.35, metalness: 0.2 }),
    new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.4, metalness: 0.15 }),
    new THREE.MeshStandardMaterial({ color: 0x343440, roughness: 0.6, metalness: 0.3 }),
  ];

  for (let i = 0; i < 22; i += 1) {
    const mesh = new THREE.Mesh(geos[i % geos.length], mats[i % mats.length]);
    const x = (Math.random() - 0.5) * 24;
    const y = (Math.random() - 0.5) * 14;
    const z = -2 - Math.random() * 10;
    mesh.position.set(x, y, z);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    bgScene.add(mesh);
    floaters.push({
      mesh,
      baseY: y,
      speed: 0.25 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
      spinX: (Math.random() - 0.5) * 0.6,
      spinY: (Math.random() - 0.5) * 0.6,
    });
  }

  // Starfield dust
  const dustCount = 90;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i += 1) {
    dustPos[i * 3] = (Math.random() - 0.5) * 26;
    dustPos[i * 3 + 1] = (Math.random() - 0.5) * 16;
    dustPos[i * 3 + 2] = -1 - Math.random() * 12;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xff85b3, size: 0.08, transparent: true, opacity: 0.55 });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  bgScene.add(dustPoints);

  // Reactive burst shards
  const bursts = [];
  const shardGeo = new THREE.TetrahedronGeometry(0.18, 0);

  function burst(kind = 'move', player = 1) {
    if (reducedMotion) return;
    const count = kind === 'win' ? 34 : kind === 'special' ? 18 : 8;
    const color = player === 1 ? 0xff4d94 : 0xfafafa;
    const speedScale = kind === 'win' ? 9.5 : 5.5;

    for (let i = 0; i < count; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: kind === 'win' && i % 2 === 1 ? 0xfafafa : color,
        transparent: true,
        opacity: 1,
      });
      const shard = new THREE.Mesh(shardGeo, mat);
      shard.position.set(0, 0, 4);
      const angle = Math.random() * Math.PI * 2;
      const pitch = (Math.random() - 0.5) * 1.4;
      const v = (0.45 + Math.random() * 0.75) * speedScale;
      bgScene.add(shard);
      bursts.push({
        mesh: shard,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v + pitch * 2,
        vz: (Math.random() - 0.3) * 3,
        life: 0,
        maxLife: kind === 'win' ? 1.15 : 0.65,
      });
    }
  }

  // ---- 3D Tumbling Die ----
  const diceScene = new THREE.Scene();
  const diceCam = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
  diceCam.position.set(0, 0, 3.25);

  diceRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  diceRenderer.setSize(52, 52, false);

  const dieKey = new THREE.DirectionalLight(0xffffff, 2.2);
  dieKey.position.set(2, 3, 4);
  const dieAccent = new THREE.PointLight(0xff4d94, 4, 10);
  dieAccent.position.set(-2, -1, 3);
  diceScene.add(dieKey, dieAccent, new THREE.AmbientLight(0xffffff, 0.85));

  const faceOrder = [3, 4, 2, 5, 1, 6];
  const dieMaterials = faceOrder.map((val) => new THREE.MeshStandardMaterial({
    map: makeDieFaceTexture(THREE, val),
    roughness: 0.3,
    metalness: 0.15,
  }));
  const dieMesh = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.18, 1.18), dieMaterials);
  dieMesh.rotation.set(0.45, -0.55, 0);
  diceScene.add(dieMesh);

  diceCanvas.hidden = false;
  if (diceFallback) diceFallback.classList.add('visually-hidden');

  let dieAnim = null;

  function rollDie(value, player = 1) {
    dieAccent.color.setHex(player === 1 ? 0xff4d94 : 0xfafafa);
    if (!value || value < 1 || value > 6) {
      dieAnim = null;
      dieMesh.rotation.set(0.45, -0.55, 0);
      return;
    }
    const [tx, ty, tz] = DIE_ROTATIONS[value];
    if (reducedMotion) {
      dieAnim = null;
      dieMesh.rotation.set(tx, ty, tz);
      return;
    }
    const sx = dieMesh.rotation.x % (Math.PI * 2);
    const sy = dieMesh.rotation.y % (Math.PI * 2);
    const sz = dieMesh.rotation.z % (Math.PI * 2);
    dieAnim = {
      t: 0,
      dur: 0.62,
      sx,
      sy,
      sz,
      ex: tx + Math.PI * 4,
      ey: ty + Math.PI * 4,
      ez: tz,
    };
  }

  function setAccent(player) {
    const hex = player === 2 ? 0xfafafa : 0xff4d94;
    keyLight.color.setHex(hex);
    dieAccent.color.setHex(hex);
  }

  let pointerX = 0;
  let pointerY = 0;
  window.addEventListener('pointermove', (e) => {
    pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 1.4;
    pointerY = -(e.clientY / Math.max(1, window.innerHeight) - 0.5) * 0.9;
  }, { passive: true });

  window.addEventListener('resize', () => {
    bgCamera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    bgCamera.updateProjectionMatrix();
    bgRenderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  let prevTime = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) {
      prevTime = now;
      return;
    }

    const dt = Math.min(0.05, (now - prevTime) / 1000);
    prevTime = now;

    if (!reducedMotion) {
      const elapsed = now * 0.001;
      for (const f of floaters) {
        f.mesh.position.y = f.baseY + Math.sin(elapsed * f.speed + f.phase) * 0.35;
        f.mesh.rotation.x += f.spinX * dt;
        f.mesh.rotation.y += f.spinY * dt;
      }
      dustPoints.rotation.y += 0.018 * dt;
      bgCamera.position.x += (pointerX - bgCamera.position.x) * Math.min(1, dt * 3);
      bgCamera.position.y += (pointerY - bgCamera.position.y) * Math.min(1, dt * 3);
      bgCamera.lookAt(0, 0, -4);
    }

    for (let i = bursts.length - 1; i >= 0; i -= 1) {
      const b = bursts[i];
      b.life += dt;
      const p = b.life / b.maxLife;
      if (p >= 1) {
        bgScene.remove(b.mesh);
        b.mesh.material.dispose();
        bursts.splice(i, 1);
        continue;
      }
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.position.z += b.vz * dt;
      b.vx *= 0.96;
      b.vy *= 0.96;
      b.mesh.rotation.x += 6 * dt;
      b.mesh.rotation.y += 5 * dt;
      b.mesh.scale.setScalar(1 - p);
      b.mesh.material.opacity = 1 - p;
    }

    if (dieAnim) {
      dieAnim.t = Math.min(1, dieAnim.t + dt / dieAnim.dur);
      const ease = 1 - Math.pow(1 - dieAnim.t, 4);
      dieMesh.rotation.x = dieAnim.sx + (dieAnim.ex - dieAnim.sx) * ease;
      dieMesh.rotation.y = dieAnim.sy + (dieAnim.ey - dieAnim.sy) * ease;
      dieMesh.rotation.z = dieAnim.sz + (dieAnim.ez - dieAnim.sz) * ease;
      const hop = Math.sin(dieAnim.t * Math.PI) * 0.25;
      dieMesh.scale.setScalar(1 + hop);
      if (dieAnim.t >= 1) {
        dieAnim = null;
        dieMesh.scale.setScalar(1);
      }
    }

    bgRenderer.render(bgScene, bgCamera);
    diceRenderer.render(diceScene, diceCam);
  }

  requestAnimationFrame(frame);

  return {
    ready: true,
    rollDie,
    burst,
    setAccent,
  };
}
