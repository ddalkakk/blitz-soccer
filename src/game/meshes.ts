import * as THREE from 'three';
import { FIELD, KitPalette, PlayerRole, TeamId } from './types';

export interface PlayerRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  torsoGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  stunGroup: THREE.Group;
  updateKit: (kit: KitPalette, num: number) => void;
}

export interface GoalNetRig {
  group: THREE.Group;
  backGeometry: THREE.PlaneGeometry;
  basePositions: Float32Array;
  velocities: Float32Array;
}

export interface StadiumEnv {
  group: THREE.Group;
  leftGoal: GoalNetRig;
  rightGoal: GoalNetRig;
  crowdMeshes: Array<{ mesh: THREE.Object3D; baseY: number; phase: number }>;
  flagMeshes: Array<{ mesh: THREE.Mesh; phase: number }>;
  cloudMeshes: Array<{ mesh: THREE.Object3D; baseX: number; speed: number }>;
  updateJumbotrons: (
    blueName: string,
    redName: string,
    blueScore: number,
    redScore: number,
    blueColor: string,
    redColor: string,
    flashText?: string
  ) => void;
}

/**
 * Generates an international-proportion 2048x1280 sunlit meadow pitch texture with turf micro-grain.
 */
function createPitchTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // 16 mowed alternating natural championship grass bands (authentic FIFA broadcast emerald)
  const stripes = 16;
  const sw = w / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#238646' : '#1d753c';
    ctx.fillRect(i * sw, 0, sw + 1, h);
  }

  // Cross-mow subtle horizontal sheen bands
  for (let r = 0; r < 10; r++) {
    ctx.fillStyle = r % 2 === 0 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.022)';
    ctx.fillRect(0, (h / 10) * r, w, h / 10);
  }

  // Dense organic turf blade grain (eliminates flat CG plastic look)
  ctx.fillStyle = 'rgba(220, 252, 231, 0.045)';
  for (let g = 0; g < 12000; g++) {
    const gx = (g * 7919) % w;
    const gy = (g * 6271) % h;
    ctx.fillRect(gx, gy, 2, 2);
  }
  ctx.fillStyle = 'rgba(6, 40, 20, 0.065)';
  for (let g = 0; g < 12000; g++) {
    const gx = (g * 5381 + 137) % w;
    const gy = (g * 4129 + 293) % h;
    ctx.fillRect(gx, gy, 2, 2);
  }

  // Subtle realistic goal-mouth & center-spot grass wear patina
  const addWear = (wx: number, wy: number, r: number, alpha: number) => {
    const g = ctx.createRadialGradient(wx, wy, 4, wx, wy, r);
    g.addColorStop(0, `rgba(120, 113, 80, ${alpha})`);
    g.addColorStop(1, 'rgba(120, 113, 80, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(wx - r, wy - r, r * 2, r * 2);
  };
  addWear(92, h / 2, 110, 0.16);
  addWear(w - 92, h / 2, 110, 0.16);
  addWear(w / 2, h / 2, 90, 0.08);

  // Floodlight stadium center glow & gentle vignette
  const sun = ctx.createRadialGradient(w / 2, h / 2, 140, w / 2, h / 2, w * 0.62);
  sun.addColorStop(0, 'rgba(255, 250, 230, 0.09)');
  sun.addColorStop(1, 'rgba(5, 25, 14, 0.18)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Crisp anti-aliased international pitch lines
  const padX = 48;
  const padY = 44;
  const pw = w - padX * 2;
  const ph = h - padY * 2;
  const cx = w / 2;
  const cy = h / 2;

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.90)';
  ctx.lineWidth = 8.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeRect(padX, padY, pw, ph);

  // Halfway line
  ctx.beginPath();
  ctx.moveTo(cx, padY);
  ctx.lineTo(cx, h - padY);
  ctx.stroke();

  // Center circle & spot (proportional to 64m x 40m pitch)
  ctx.beginPath();
  ctx.arc(cx, cy, 184, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fill();

  // International-ratio Penalty & Goal boxes
  const penW = 330;
  const penH = 660;
  const goalBoxW = 124;
  const goalBoxH = 368;

  ctx.strokeRect(padX, cy - penH / 2, penW, penH);
  ctx.strokeRect(padX, cy - goalBoxH / 2, goalBoxW, goalBoxH);
  ctx.beginPath();
  ctx.arc(padX + 230, cy, 146, -0.78, 0.78);
  ctx.stroke();

  ctx.strokeRect(w - padX - penW, cy - penH / 2, penW, penH);
  ctx.strokeRect(w - padX - goalBoxW, cy - goalBoxH / 2, goalBoxW, goalBoxH);
  ctx.beginPath();
  ctx.arc(w - padX - 230, cy, 146, Math.PI - 0.78, Math.PI + 0.78);
  ctx.stroke();

  // Penalty spots
  ctx.beginPath();
  ctx.arc(padX + 230, cy, 8.5, 0, Math.PI * 2);
  ctx.arc(w - padX - 230, cy, 8.5, 0, Math.PI * 2);
  ctx.fill();

  // Corner arcs
  const cr = 34;
  ctx.beginPath();
  ctx.arc(padX, padY, cr, 0, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w - padX, padY, cr, Math.PI / 2, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w - padX, h - padY, cr, Math.PI, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(padX, h - padY, cr, Math.PI * 1.5, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function createNetTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 4;
  const step = 32;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

function createBoardTexture(text: string, bg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, '#090f1e');
  grad.addColorStop(0.18, bg);
  grad.addColorStop(0.82, bg);
  grad.addColorStop(1, '#090f1e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 128);

  // Glowing top/bottom LED edge lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fillRect(0, 0, 1024, 6);
  ctx.fillRect(0, 122, 1024, 6);

  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.72)';
  ctx.shadowBlur = 12;
  ctx.font = '800 58px NexonFootballGothic, GmarketSans, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 66, 920);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createJerseyTexture(
  primary: string,
  secondary: string,
  trim: string,
  number: number,
  isLight: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 512, 256);

  // Authentic football club stripes
  ctx.fillStyle = secondary;
  for (let x = 0; x < 512; x += 64) {
    ctx.fillRect(x, 0, 24, 256);
  }

  // Collar & waist hem accent bands
  ctx.fillStyle = trim;
  ctx.fillRect(0, 0, 512, 20);
  ctx.fillRect(0, 232, 512, 24);

  // Solid back panel at x=256 (u=0.5, -Z back) for razor-sharp number legibility
  ctx.fillStyle = primary;
  ctx.fillRect(190, 48, 132, 160);

  // Club crest on left chest
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.arc(46, 76, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isLight ? '#0f172a' : '#facc15';
  ctx.beginPath();
  ctx.arc(46, 76, 9.5, 0, Math.PI * 2);
  ctx.fill();

  const numFill = isLight ? '#0f172a' : '#ffffff';
  const numStroke = isLight ? 'rgba(255, 255, 255, 0.7)' : 'rgba(15, 23, 42, 0.55)';

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = numFill;
  ctx.strokeStyle = numStroke;
  ctx.lineWidth = 9;

  // Bold BACK number at x=256 (-Z)
  ctx.font = '900 134px Barlow Condensed, sans-serif';
  ctx.strokeText(String(number), 256, 132);
  ctx.fillText(String(number), 256, 132);

  // Front chest number at seam x=0 / 512 (+Z)
  ctx.lineWidth = 6;
  ctx.font = '900 76px Barlow Condensed, sans-serif';
  ctx.strokeText(String(number), 0, 140);
  ctx.fillText(String(number), 0, 140);
  ctx.strokeText(String(number), 512, 140);
  ctx.fillText(String(number), 512, 140);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = '#0f172a';
  const patches = [
    [64, 64], [192, 64], [320, 64], [448, 64],
    [128, 128], [256, 128], [384, 128], [0, 128], [512, 128],
    [64, 192], [192, 192], [320, 192], [448, 192],
  ];
  for (const [px, py] of patches) {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      const rx = px + Math.cos(a) * 28;
      const ry = py + Math.sin(a) * 28;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildGoalRig(side: 'left' | 'right', netTex: THREE.CanvasTexture): GoalNetRig {
  const group = new THREE.Group();
  const dir = side === 'left' ? -1 : 1;
  const xLine = dir * FIELD.halfX;

  const postMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.34, metalness: 0.16 });
  const stanchionMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.35 });

  const postGeo = new THREE.CylinderGeometry(FIELD.postRadius * 0.92, FIELD.postRadius * 0.92, FIELD.goalHeight, 16);
  for (const zPos of [-FIELD.goalHalfZ, FIELD.goalHalfZ]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(xLine, FIELD.goalHeight / 2, zPos);
    post.castShadow = true;
    group.add(post);

    // Subtle ground sleeve ring (no bulky bright plastic block!)
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(FIELD.postRadius * 1.08, FIELD.postRadius * 1.15, 0.14, 16),
      stanchionMat
    );
    collar.position.set(xLine, 0.07, zPos);
    group.add(collar);
  }

  const crossGeo = new THREE.CylinderGeometry(
    FIELD.postRadius * 0.92,
    FIELD.postRadius * 0.92,
    FIELD.goalHalfZ * 2 + FIELD.postRadius * 1.85,
    16
  );
  crossGeo.rotateX(Math.PI / 2);
  const crossbar = new THREE.Mesh(crossGeo, postMat);
  crossbar.position.set(xLine, FIELD.goalHeight, 0);
  crossbar.castShadow = true;
  group.add(crossbar);

  const rearX = xLine + dir * FIELD.goalDepth;
  const rearPostGeo = new THREE.CylinderGeometry(0.065, 0.065, FIELD.goalHeight * 0.95, 10);
  for (const zPos of [-FIELD.goalHalfZ, FIELD.goalHalfZ]) {
    const rp = new THREE.Mesh(rearPostGeo, stanchionMat);
    rp.position.set(rearX, FIELD.goalHeight * 0.475, zPos);
    group.add(rp);

    const sideBarGeo = new THREE.CylinderGeometry(0.06, 0.06, FIELD.goalDepth, 10);
    sideBarGeo.rotateZ(Math.PI / 2);
    const sb = new THREE.Mesh(sideBarGeo, postMat);
    sb.position.set(xLine + dir * (FIELD.goalDepth / 2), FIELD.goalHeight * 0.96, zPos);
    group.add(sb);
  }

  const groundBarGeo = new THREE.CylinderGeometry(0.06, 0.06, FIELD.goalHalfZ * 2, 10);
  groundBarGeo.rotateX(Math.PI / 2);
  const gb = new THREE.Mesh(groundBarGeo, stanchionMat);
  gb.position.set(rearX, 0.06, 0);
  group.add(gb);

  const goalFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(FIELD.goalDepth, FIELD.goalHalfZ * 2),
    new THREE.MeshStandardMaterial({
      color: 0x195e33,
      roughness: 0.94,
    })
  );
  goalFloor.rotation.x = -Math.PI / 2;
  goalFloor.position.set(xLine + dir * (FIELD.goalDepth / 2), 0.02, 0);
  goalFloor.receiveShadow = true;
  group.add(goalFloor);

  const netMat = new THREE.MeshLambertMaterial({
    map: netTex,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const backGeometry = new THREE.PlaneGeometry(FIELD.goalHalfZ * 2, FIELD.goalHeight, 14, 7);
  const backNet = new THREE.Mesh(backGeometry, netMat);
  backNet.rotation.y = side === 'left' ? Math.PI / 2 : -Math.PI / 2;
  backNet.position.set(rearX, FIELD.goalHeight / 2, 0);
  group.add(backNet);

  const sideNetGeo = new THREE.PlaneGeometry(FIELD.goalDepth, FIELD.goalHeight);
  for (const zSign of [-1, 1]) {
    const sn = new THREE.Mesh(sideNetGeo, netMat);
    sn.position.set(xLine + dir * (FIELD.goalDepth / 2), FIELD.goalHeight / 2, zSign * FIELD.goalHalfZ);
    group.add(sn);
  }
  const topNet = new THREE.Mesh(new THREE.PlaneGeometry(FIELD.goalDepth, FIELD.goalHalfZ * 2), netMat);
  topNet.rotation.x = Math.PI / 2;
  topNet.position.set(xLine + dir * (FIELD.goalDepth / 2), FIELD.goalHeight, 0);
  group.add(topNet);

  const posAttr = backGeometry.attributes.position as THREE.BufferAttribute;
  const basePositions = new Float32Array(posAttr.array.length);
  basePositions.set(posAttr.array as Float32Array);
  const velocities = new Float32Array(posAttr.array.length);

  return { group, backGeometry, basePositions, velocities };
}

function createSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  // Dramatic UEFA Championship Twilight-Sunset Sky Dome
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#070d24');
  grad.addColorStop(0.32, '#132554');
  grad.addColorStop(0.55, '#1e3a78');
  grad.addColorStop(0.73, '#4f467a');
  grad.addColorStop(0.86, '#d97746');
  grad.addColorStop(0.95, '#f59e0b');
  grad.addColorStop(1.0, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the 1.5x expanded Floodlit Championship Twilight 3D Stadium (64m x 40m pitch).
 */
export function buildStadiumEnvironment(): StadiumEnv {
  const group = new THREE.Group();
  const crowdMeshes: StadiumEnv['crowdMeshes'] = [];
  const flagMeshes: StadiumEnv['flagMeshes'] = [];
  const cloudMeshes: StadiumEnv['cloudMeshes'] = [];

  // 0. Clean Championship Twilight Sky Dome (zero flat oval clouds!)
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(185, 28, 18),
    new THREE.MeshBasicMaterial({ map: createSkyTexture(), side: THREE.BackSide, fog: false })
  );
  group.add(skyDome);

  // 1. Dark Stadium Plaza Concourse + Cohesive Architectural Upper Stadium Bowl Ring (zero black skyscraper boxes!)
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 180),
    new THREE.MeshStandardMaterial({ color: 0x0b1222, roughness: 0.96, metalness: 0.04 })
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.set(0, -0.36, 4);
  outerGround.receiveShadow = true;
  group.add(outerGround);

  // Architectural Outer Stadium Upper Bowl Shell & Lit Roof Fascia Ring
  const bowlOuterMat = new THREE.MeshStandardMaterial({ color: 0x162036, roughness: 0.78, metalness: 0.18 });
  const bowlRimMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    emissive: 0x1e3a5f,
    emissiveIntensity: 0.38,
    roughness: 0.52,
    metalness: 0.35,
  });
  const upperBowl = new THREE.Mesh(
    new THREE.CylinderGeometry(64, 58, 12.5, 48, 1, true, Math.PI * 0.62, Math.PI * 0.76),
    bowlOuterMat
  );
  upperBowl.material.side = THREE.DoubleSide;
  upperBowl.position.set(0, 6.2, -10);
  group.add(upperBowl);

  const upperRim = new THREE.Mesh(
    new THREE.TorusGeometry(64, 0.55, 8, 48, Math.PI * 0.76),
    bowlRimMat
  );
  upperRim.rotation.x = Math.PI / 2;
  upperRim.rotation.z = Math.PI * 0.62 + Math.PI / 2;
  upperRim.position.set(0, 12.4, -10);
  group.add(upperRim);

  // Architectural Steel Ribs along the Curved Upper Bowl
  const ribGeo = new THREE.BoxGeometry(0.45, 12.8, 0.9);
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI * 0.62 + (i / 12) * Math.PI * 0.76;
    const rx = Math.sin(a) * 61.5;
    const rz = Math.cos(a) * 61.5 - 10;
    const rib = new THREE.Mesh(ribGeo, bowlRimMat);
    rib.position.set(rx, 6.2, rz);
    rib.lookAt(0, 6.2, -10);
    group.add(rib);
  }

  // 2. Architectural Steel-Slate & Concrete Championship Stadium Bowl
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82, metalness: 0.12 });
  const lightGrayMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.84, metalness: 0.14 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55, metalness: 0.22 });
  const slateTrimMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.38 });
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x13382e, roughness: 0.92, metalness: 0.0 });

  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(FIELD.width + 22, 0.36, FIELD.depth + 16.5),
    concreteMat
  );
  deck.position.set(0, -0.19, -3.2);
  deck.receiveShadow = true;
  group.add(deck);

  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(FIELD.width + 11, FIELD.depth + 7.4),
    apronMat
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.004;
  apron.receiveShadow = true;
  group.add(apron);

  // 3. Expanded 64m x 40m Floodlit Championship Pitch
  const pitchTex = createPitchTexture();
  const pitchMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(FIELD.width + 2.4, FIELD.depth + 2.0),
    new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 0.76, metalness: 0.04 })
  );
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0.005;
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);

  // 4. Grounded Illuminated LED Advertising Boards along North Touchline (flush on turf plinth)
  const boardPlinth = new THREE.Mesh(
    new THREE.BoxGeometry(FIELD.width + 3.2, 0.16, 0.56),
    slateTrimMat
  );
  boardPlinth.position.set(0, 0.08, -FIELD.halfZ - 2.2);
  boardPlinth.receiveShadow = true;
  group.add(boardPlinth);

  const slogans = [
    { text: '컴퓨터교육과', color: '#1d4ed8' },
    { text: '심재권 화이팅', color: '#be123c' },
    { text: '김규진 짱', color: '#047857' },
    { text: 'iM뱅크', color: '#b45309' },
  ];
  const boardW = (FIELD.width + 2.8) / 4;
  for (let i = 0; i < 4; i++) {
    const bx = -FIELD.halfX - 1.4 + boardW * (i + 0.5);
    const bTex = createBoardTexture(slogans[i].text, slogans[i].color);
    const ledFaceMat = new THREE.MeshBasicMaterial({ map: bTex });
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(boardW - 0.22, 1.22, 0.34),
      [slateTrimMat, slateTrimMat, slateTrimMat, slateTrimMat, ledFaceMat, slateTrimMat]
    );
    board.position.set(bx, 0.68, -FIELD.halfZ - 2.2);
    board.castShadow = true;
    board.receiveShadow = true;
    group.add(board);
  }

  // Clean Low South Curb
  const southCurb = new THREE.Mesh(
    new THREE.BoxGeometry(FIELD.width + 11.4, 0.48, 0.55),
    concreteMat
  );
  southCurb.position.set(0, 0.24, FIELD.halfZ + 3.6);
  southCurb.receiveShadow = true;
  group.add(southCurb);

  // High-Performance GPU-Instanced Supporter Crowd (2 draw calls total for ~500 seated fans!)
  const homePalette = [0x1d4ed8, 0x2563eb, 0x38bdf8, 0xe2e8f0, 0x1e3a8a];
  const awayPalette = [0xbe123c, 0xe11d48, 0xfb7185, 0xe2e8f0, 0x9f1239];
  const fanSeeds: Array<{ x: number; y: number; z: number; color: number; scaleY: number }> = [];

  const spawnFan = (x: number, y: number, z: number, side: 'home' | 'away') => {
    const pal = side === 'home' ? homePalette : awayPalette;
    fanSeeds.push({
      x,
      y,
      z,
      color: pal[Math.floor(Math.random() * pal.length)],
      scaleY: 0.9 + Math.random() * 0.22,
    });
  };

  // 5. North 3-Tier Championship Grandstand + Steel Canopy + Live Dynamic Roof Jumbotrons
  const benchColors = [0x1e3a8a, 0x1e293b, 0x334155];
  for (let tier = 0; tier < 3; tier++) {
    const standZ = -FIELD.halfZ - 4.0 - tier * 1.95;
    const standY = 0.5 + tier * 1.05;
    const stand = new THREE.Mesh(
      new THREE.BoxGeometry(FIELD.width + 14, 1.05, 2.05),
      tier % 2 === 0 ? concreteMat : lightGrayMat
    );
    stand.position.set(0, standY, standZ);
    stand.receiveShadow = true;
    group.add(stand);

    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(FIELD.width + 12.6, 0.18, 0.72),
      new THREE.MeshStandardMaterial({ color: benchColors[tier], roughness: 0.75 })
    );
    bench.position.set(0, standY + 0.58, standZ + 0.28);
    group.add(bench);

    for (let fx = -FIELD.halfX - 4.2; fx <= FIELD.halfX + 4.2; fx += 0.85) {
      if (Math.random() < 0.1) continue;
      spawnFan(fx + (Math.random() - 0.5) * 0.2, standY + 0.58, standZ + 0.08, fx < 0 ? 'home' : 'away');
    }
  }

  const northWall = new THREE.Mesh(
    new THREE.BoxGeometry(FIELD.width + 14.6, 5.2, 0.75),
    slateTrimMat
  );
  northWall.position.set(0, 2.6, -FIELD.halfZ - 9.8);
  group.add(northWall);

  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(FIELD.width + 15.6, 0.38, 4.8),
    whiteMat
  );
  canopy.position.set(0, 5.15, -FIELD.halfZ - 7.8);
  canopy.castShadow = true;
  group.add(canopy);

  // Glowing canopy LED accent strip
  const canopyLed = new THREE.Mesh(
    new THREE.BoxGeometry(FIELD.width + 15.2, 0.14, 0.18),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  canopyLed.position.set(0, 4.98, -FIELD.halfZ - 5.42);
  group.add(canopyLed);

  // Live Dynamic Twin Roof Jumbotrons (updates live score, club names & GOAL flashes!)
  const jumboCanvas = document.createElement('canvas');
  jumboCanvas.width = 1024;
  jumboCanvas.height = 192;
  const jumboCtx = jumboCanvas.getContext('2d')!;
  const jumboTex = new THREE.CanvasTexture(jumboCanvas);
  jumboTex.colorSpace = THREE.SRGBColorSpace;

  const updateJumbotrons: StadiumEnv['updateJumbotrons'] = (
    blueName,
    redName,
    blueScore,
    redScore,
    blueColor,
    redColor,
    flashText
  ) => {
    jumboCtx.fillStyle = '#070d1f';
    jumboCtx.fillRect(0, 0, 1024, 192);

    // Top & bottom stadium neon bars
    jumboCtx.fillStyle = flashText ? '#f59e0b' : '#38bdf8';
    jumboCtx.fillRect(0, 0, 1024, 10);
    jumboCtx.fillRect(0, 182, 1024, 10);

    if (flashText) {
      const grad = jumboCtx.createLinearGradient(0, 10, 1024, 182);
      grad.addColorStop(0, '#b45309');
      grad.addColorStop(0.5, '#f59e0b');
      grad.addColorStop(1, '#b45309');
      jumboCtx.fillStyle = grad;
      jumboCtx.fillRect(0, 10, 1024, 172);
      jumboCtx.fillStyle = '#ffffff';
      jumboCtx.font = '900 92px NexonFootballGothic, sans-serif';
      jumboCtx.textAlign = 'center';
      jumboCtx.textBaseline = 'middle';
      jumboCtx.fillText(flashText, 512, 100);
    } else {
      // Club color accents
      jumboCtx.fillStyle = blueColor;
      jumboCtx.fillRect(24, 34, 18, 124);
      jumboCtx.fillStyle = redColor;
      jumboCtx.fillRect(982, 34, 18, 124);

      jumboCtx.textBaseline = 'middle';
      jumboCtx.fillStyle = '#f8fafc';
      jumboCtx.font = '800 44px GmarketSans, sans-serif';
      jumboCtx.textAlign = 'left';
      jumboCtx.fillText(blueName.slice(0, 9), 58, 98);

      jumboCtx.textAlign = 'right';
      jumboCtx.fillText(redName.slice(0, 9), 966, 98);

      // Center score box
      jumboCtx.fillStyle = '#1e293b';
      jumboCtx.fillRect(408, 36, 208, 120);
      jumboCtx.fillStyle = '#fde047';
      jumboCtx.font = '900 84px Barlow Condensed, sans-serif';
      jumboCtx.textAlign = 'center';
      jumboCtx.fillText(`${blueScore} : ${redScore}`, 512, 100);
    }
    jumboTex.needsUpdate = true;
  };
  updateJumbotrons('토트넘', '맨시티', 0, 0, '#1e3a8a', '#0284c7');

  const strutGeo = new THREE.CylinderGeometry(0.12, 0.12, 1.0, 8);
  for (const jx of [-29, 29]) {
    const jumboGroup = new THREE.Group();
    const jumboFrame = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.2, 0.45), slateTrimMat);
    const jumboScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(10.0, 1.72),
      new THREE.MeshBasicMaterial({ map: jumboTex })
    );
    jumboScreen.position.z = 0.25;
    const strutL = new THREE.Mesh(strutGeo, whiteMat);
    strutL.position.set(-3.2, -1.4, 0);
    const strutR = new THREE.Mesh(strutGeo, whiteMat);
    strutR.position.set(3.2, -1.4, 0);
    jumboGroup.add(jumboFrame, jumboScreen, strutL, strutR);
    jumboGroup.position.set(jx, 6.2, -FIELD.halfZ - 8.8);
    group.add(jumboGroup);
  }

  // 6. West & East End-Zone Stands (Dense Supporter Ultras!)
  for (const xSign of [-1, 1]) {
    const endBoard = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 1.15, FIELD.depth + 7.0),
      new THREE.MeshBasicMaterial({ color: xSign < 0 ? 0x1d4ed8 : 0xe11d48 })
    );
    endBoard.position.set(xSign * (FIELD.halfX + 5.2), 0.58, 0);
    group.add(endBoard);

    for (let tier = 0; tier < 2; tier++) {
      const ex = xSign * (FIELD.halfX + 6.6 + tier * 1.9);
      const ey = 0.5 + tier * 0.95;
      const tierBox = new THREE.Mesh(
        new THREE.BoxGeometry(2.0, 0.95, FIELD.depth + 8.4),
        tier === 0 ? concreteMat : lightGrayMat
      );
      tierBox.position.set(ex, ey, 0);
      tierBox.receiveShadow = true;
      group.add(tierBox);

      for (let fz = -FIELD.halfZ - 2.4; fz <= FIELD.halfZ + 2.4; fz += 0.95) {
        if (Math.random() < 0.12) continue;
        spawnFan(ex, ey + 0.5, fz + (Math.random() - 0.5) * 0.2, xSign < 0 ? 'home' : 'away');
      }
    }

    const outerEndWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 3.2, FIELD.depth + 9.8),
      slateTrimMat
    );
    outerEndWall.position.set(xSign * (FIELD.halfX + 9.8), 1.6, 0);
    group.add(outerEndWall);

    // Corner Stadium Connector Cap seamlessly joining North & End-Zone stands
    const cornerCap = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 4.4, 6.2),
      concreteMat
    );
    cornerCap.position.set(xSign * (FIELD.halfX + 7.2), 2.2, -FIELD.halfZ - 6.8);
    group.add(cornerCap);
  }

  // Bake all ~500 spectators into 2 ultra-fast InstancedMeshes (shoulder torso + matte head)
  if (fanSeeds.length > 0) {
    const bodyGeo = new THREE.BoxGeometry(0.52, 0.52, 0.28);
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 });
    const headGeo = new THREE.SphereGeometry(0.17, 7, 6);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xe2b89b, roughness: 0.86, metalness: 0.0 });

    const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, fanSeeds.length);
    const headInst = new THREE.InstancedMesh(headGeo, headMat, fanSeeds.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    fanSeeds.forEach((f, idx) => {
      dummy.position.set(f.x, f.y + 0.25 * f.scaleY, f.z);
      dummy.scale.set(1, f.scaleY, 1);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(idx, dummy.matrix);
      col.setHex(f.color);
      bodyInst.setColorAt(idx, col);

      dummy.position.set(f.x, f.y + 0.62 * f.scaleY, f.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      headInst.setMatrixAt(idx, dummy.matrix);
    });
    bodyInst.instanceMatrix.needsUpdate = true;
    if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;

    const crowdGroup = new THREE.Group();
    crowdGroup.add(bodyInst, headInst);
    group.add(crowdGroup);
    crowdMeshes.push({ mesh: crowdGroup, baseY: 0, phase: 0 });
  }

  // 7. 4 Floodlight Towers with Soft Radial-Gradient Glow Sprites (zero harsh polygon cones!)
  const flareCanvas = document.createElement('canvas');
  flareCanvas.width = 128;
  flareCanvas.height = 128;
  const fCtx = flareCanvas.getContext('2d')!;
  const fGrad = fCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  fGrad.addColorStop(0.0, 'rgba(255, 252, 235, 0.95)');
  fGrad.addColorStop(0.28, 'rgba(254, 243, 199, 0.42)');
  fGrad.addColorStop(0.65, 'rgba(253, 224, 71, 0.10)');
  fGrad.addColorStop(1.0, 'rgba(253, 224, 71, 0.0)');
  fCtx.fillStyle = fGrad;
  fCtx.fillRect(0, 0, 128, 128);
  const flareTex = new THREE.CanvasTexture(flareCanvas);
  const flareMat = new THREE.SpriteMaterial({
    map: flareTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const pylonPos: Array<[number, number]> = [
    [-FIELD.halfX - 6.2, -FIELD.halfZ - 5.2],
    [FIELD.halfX + 6.2, -FIELD.halfZ - 5.2],
    [-FIELD.halfX - 6.2, FIELD.halfZ + 3.4],
    [FIELD.halfX + 6.2, FIELD.halfZ + 3.4],
  ];
  const mastGeo = new THREE.CylinderGeometry(0.24, 0.44, 13.5, 10);
  const lampHeadGeo = new THREE.BoxGeometry(3.2, 1.25, 0.6);
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xfefce8 });

  for (const [px, pz] of pylonPos) {
    const pylon = new THREE.Group();
    const mast = new THREE.Mesh(mastGeo, whiteMat);
    mast.position.y = 6.75;
    mast.castShadow = true;
    pylon.add(mast);

    const head = new THREE.Mesh(lampHeadGeo, slateTrimMat);
    head.position.set(0, 13.5, 0);
    head.lookAt(-px * 0.35, 0, -pz * 0.35);
    pylon.add(head);

    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.85, 0.95), lampGlowMat);
    glow.position.set(0, 0, 0.32);
    head.add(glow);

    const flare = new THREE.Sprite(flareMat);
    flare.scale.set(12, 12, 1);
    flare.position.set(0, 13.5, 0);
    pylon.add(flare);

    pylon.position.set(px, 0, pz);
    group.add(pylon);
  }

  // 8. Corner Flagpoles
  const poleGeo = new THREE.CylinderGeometry(0.055, 0.055, 2.0, 8);
  const flagGeo = new THREE.PlaneGeometry(0.75, 0.48);
  flagGeo.translate(0.37, 0, 0);
  const flagMatBlue = new THREE.MeshLambertMaterial({ color: 0x38bdf8, side: THREE.DoubleSide });
  const flagMatRed = new THREE.MeshLambertMaterial({ color: 0xfb7185, side: THREE.DoubleSide });

  const corners: Array<[number, number, boolean]> = [
    [-FIELD.halfX, -FIELD.halfZ, true],
    [-FIELD.halfX, FIELD.halfZ, true],
    [FIELD.halfX, -FIELD.halfZ, false],
    [FIELD.halfX, FIELD.halfZ, false],
  ];
  for (const [cx, cz, isBlueSide] of corners) {
    const pole = new THREE.Mesh(poleGeo, whiteMat);
    pole.position.set(cx, 1.0, cz);
    pole.castShadow = true;
    group.add(pole);

    const flag = new THREE.Mesh(flagGeo, isBlueSide ? flagMatBlue : flagMatRed);
    flag.position.set(cx, 1.74, cz);
    group.add(flag);
    flagMeshes.push({ mesh: flag, phase: Math.random() * Math.PI * 2 });
  }

  // 9. Left & Right 3D Deforming Goals
  const netTex = createNetTexture();
  const leftGoal = buildGoalRig('left', netTex);
  const rightGoal = buildGoalRig('right', netTex);
  group.add(leftGoal.group);
  group.add(rightGoal.group);

  return { group, leftGoal, rightGoal, crowdMeshes, flagMeshes, cloudMeshes, updateJumbotrons };
}

let cachedSoftShadowTex: THREE.CanvasTexture | null = null;
function getSoftShadowTexture(): THREE.CanvasTexture {
  if (cachedSoftShadowTex) return cachedSoftShadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(5, 12, 24, 0.52)');
  g.addColorStop(0.55, 'rgba(5, 12, 24, 0.22)');
  g.addColorStop(1, 'rgba(5, 12, 24, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  cachedSoftShadowTex = new THREE.CanvasTexture(c);
  return cachedSoftShadowTex;
}

/**
 * Builds a realistic ~7.4-head adult athletic 3D footballer (~2.15m tall)
 * with seamless spherical joint caps, matte athletic fabric PBR, and live club kit swapping!
 */
export function buildPlayerRig(
  team: TeamId,
  role: PlayerRole,
  kit: KitPalette,
  number: number
): PlayerRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Soft Gaussian AO grounded turf contact shadow beneath cleats
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55),
    new THREE.MeshBasicMaterial({
      map: getSoftShadowTexture(),
      transparent: true,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.024;
  root.add(contactShadow);

  const torsoGroup = new THREE.Group();
  bodyPivot.add(torsoGroup);

  const isBlue = team === 'blue';
  const isGk = role === 'gk';

  const resolveColors = (k: KitPalette) => {
    if (isGk) {
      return {
        primary: isBlue ? '#16a34a' : '#f59e0b',
        secondary: isBlue ? '#15803d' : '#d97706',
        trim: '#fef08a',
        shorts: '#0f172a',
        socks: '#0f172a',
        sockStripe: '#fef08a',
        bootAccent: isBlue ? '#4ade80' : '#fbbf24',
        isLight: false,
      };
    }
    return {
      primary: k.primary,
      secondary: k.secondary,
      trim: k.trim,
      shorts: k.shorts,
      socks: k.socks,
      sockStripe: k.sockStripe,
      bootAccent: k.badgeColor,
      isLight: k.isLight,
    };
  };

  const c0 = resolveColors(kit);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c29b, roughness: 0.80, metalness: 0.0 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: c0.shorts, roughness: 0.88, metalness: 0.01 });
  const sockMat = new THREE.MeshStandardMaterial({ color: c0.socks, roughness: 0.90, metalness: 0.0 });
  const sockStripeMat = new THREE.MeshStandardMaterial({ color: c0.sockStripe, roughness: 0.86, metalness: 0.0 });
  const cleatMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.48, metalness: 0.12 });
  const bootAccentMat = new THREE.MeshStandardMaterial({ color: c0.bootAccent, roughness: 0.44, metalness: 0.14 });
  const studMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.35 });
  const collarMat = new THREE.MeshStandardMaterial({ color: c0.trim, roughness: 0.85, metalness: 0.01 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: c0.primary, roughness: 0.86, metalness: 0.01 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65, metalness: 0.02 });
  const gloveStrapMat = new THREE.MeshStandardMaterial({ color: isBlue ? 0x22c55e : 0xf97316, roughness: 0.65 });

  let jerseyTex = createJerseyTexture(c0.primary, c0.secondary, c0.trim, number, c0.isLight);
  const jerseyMat = new THREE.MeshStandardMaterial({ map: jerseyTex, roughness: 0.86, metalness: 0.01 });

  // 1. Realistic Athletic Torso (y: 1.06 .. 1.68; broad shoulders, tapered athletic waist)
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.62, 16), jerseyMat);
  chest.position.y = 1.37;
  chest.scale.set(1.18, 1, 0.74);
  chest.castShadow = true;
  torsoGroup.add(chest);

  const shoulderGeo = new THREE.SphereGeometry(0.125, 10, 8);
  const shL = new THREE.Mesh(shoulderGeo, sleeveMat);
  shL.position.set(-0.32, 1.59, 0);
  shL.castShadow = true;
  const shR = new THREE.Mesh(shoulderGeo, sleeveMat);
  shR.position.set(0.32, 1.59, 0);
  shR.castShadow = true;
  torsoGroup.add(shL, shR);

  // V-Collar & Athletic Neck
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.032, 8, 16), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.68;
  torsoGroup.add(collar);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.095, 0.14, 10), skinMat);
  neck.position.y = 1.74;
  torsoGroup.add(neck);

  // 2. Tailored Shorts Waist (y: 0.90 .. 1.12)
  const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.25, 0.24, 14), shortsMat);
  shorts.position.y = 1.0;
  shorts.scale.set(1.12, 1, 0.78);
  shorts.castShadow = true;
  bodyPivot.add(shorts);

  // 3. Realistic ~7.4-Head Adult Head (slightly trimmer 0.164m for athletic silhouette)
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.94;
  torsoGroup.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.164, 16, 14), skinMat);
  head.scale.set(0.92, 1.07, 0.96);
  head.castShadow = true;
  headGroup.add(head);

  // Ears
  const earGeo = new THREE.SphereGeometry(0.032, 8, 6);
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(-0.15, 0.0, -0.01);
  const earR = new THREE.Mesh(earGeo, skinMat);
  earR.position.set(0.15, 0.0, -0.01);
  headGroup.add(earL, earR);

  // Eyes
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35 });
  const eyeGeo = new THREE.SphereGeometry(0.022, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.052, 0.014, 0.148);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.052, 0.014, 0.148);
  headGroup.add(eyeL, eyeR);

  // Sculpted Matte Athletic Hair (no flat plastic cap or boxy bangs)
  const hairColor = isGk
    ? 0x1e293b
    : role === 'forward'
      ? isBlue
        ? 0x1e293b
        : 0x713f12
      : isBlue
        ? 0x451a03
        : 0x27272a;
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.88, metalness: 0.0 });

  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.174, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hairCrown.scale.set(0.95, 1.05, 0.98);
  hairCrown.position.set(0, 0.02, -0.014);
  hairCrown.castShadow = true;
  headGroup.add(hairCrown);

  if (role === 'forward') {
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 8), hairMat);
    tuft.scale.set(1.25, 0.55, 0.85);
    tuft.position.set(0.01, 0.14, 0.085);
    headGroup.add(tuft);
  } else if (!isGk) {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.162, 0.015, 6, 16),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.72 })
    );
    band.rotation.x = Math.PI / 2 - 0.12;
    band.position.set(0, 0.06, 0);
    headGroup.add(band);
  }

  // 4. Realistic Adult Legs with Seamless Hip & Knee Joint Caps
  const hipCapGeo = new THREE.SphereGeometry(0.106, 10, 8);
  const kneeCapGeo = new THREE.SphereGeometry(0.078, 10, 8);
  const makeLeg = (xOff: number): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(xOff, 0.92, 0);

    const hipCap = new THREE.Mesh(hipCapGeo, shortsMat);
    hip.add(hipCap);

    // Shorts leg cuff
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.104, 0.22, 12), shortsMat);
    cuff.position.y = -0.1;
    cuff.castShadow = true;
    hip.add(cuff);

    // Muscular skin thigh & knee
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.078, 0.26, 12), skinMat);
    thigh.position.y = -0.32;
    thigh.castShadow = true;
    hip.add(thigh);

    // Seamless Knee Joint Cap
    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);

    const kneeCap = new THREE.Mesh(kneeCapGeo, skinMat);
    knee.add(kneeCap);

    // Knee-high striped football sock
    const sockTop = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.078, 0.065, 10), sockStripeMat);
    sockTop.position.y = -0.04;
    knee.add(sockTop);

    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.062, 0.32, 10), sockMat);
    sock.position.y = -0.22;
    sock.castShadow = true;
    knee.add(sock);

    // Sculpted Football Cleat + Accent Stripe + Studs
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.16, 4, 8), cleatMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.41, 0.07);
    boot.castShadow = true;
    knee.add(boot);

    const bootStripe = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.036, 0.13), bootAccentMat);
    bootStripe.position.set(0, -0.395, 0.07);
    knee.add(bootStripe);

    const studGeo = new THREE.CylinderGeometry(0.014, 0.011, 0.03, 5);
    for (const [sx, sz] of [[-0.032, 0.12], [0.032, 0.12], [-0.032, -0.01], [0.032, -0.01]]) {
      const stud = new THREE.Mesh(studGeo, studMat);
      stud.position.set(sx, -0.47, sz);
      knee.add(stud);
    }

    return { hip, knee };
  };

  const leftL = makeLeg(-0.135);
  const rightL = makeLeg(0.135);
  bodyPivot.add(leftL.hip, rightL.hip);

  // 5. Articulated 2-Joint Arms with Seamless Elbow Joint Caps
  const elbowCapGeo = new THREE.SphereGeometry(0.066, 8, 8);
  const makeArm = (xOff: number): { shoulder: THREE.Group; elbow: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(xOff, 1.56, 0);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.072, 0.26, 12), sleeveMat);
    sleeve.position.y = -0.13;
    sleeve.castShadow = true;
    shoulder.add(sleeve);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.26, 0);
    shoulder.add(elbow);

    const elbowCap = new THREE.Mesh(elbowCapGeo, isGk ? sleeveMat : skinMat);
    elbow.add(elbowCap);

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.066, 0.054, 0.28, 8),
      isGk ? sleeveMat : skinMat
    );
    forearm.position.y = -0.14;
    forearm.castShadow = true;
    elbow.add(forearm);

    if (isGk) {
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.055, 8), gloveStrapMat);
      strap.position.y = -0.28;
      elbow.add(strap);

      const glove = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.1), gloveMat);
      glove.position.set(0, -0.37, 0.02);
      glove.castShadow = true;
      elbow.add(glove);
    } else {
      const wristTape = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.058, 0.05, 8), collarMat);
      wristTape.position.y = -0.26;
      elbow.add(wristTape);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.064, 8, 8), skinMat);
      hand.position.y = -0.32;
      elbow.add(hand);
    }

    return { shoulder, elbow };
  };

  const leftA = makeArm(-0.36);
  const rightA = makeArm(0.36);
  torsoGroup.add(leftA.shoulder, rightA.shoulder);

  // 6. Stunned Orbiting Stars
  const stunGroup = new THREE.Group();
  stunGroup.position.y = 2.32;
  stunGroup.visible = false;
  const starMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const starGeo = new THREE.OctahedronGeometry(0.11, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.set(Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36);
    stunGroup.add(star);
  }
  root.add(stunGroup);

  const updateKit = (nextKit: KitPalette, nextNum: number) => {
    const c = resolveColors(nextKit);
    const nextTex = createJerseyTexture(c.primary, c.secondary, c.trim, nextNum, c.isLight);
    jerseyMat.map = nextTex;
    jerseyMat.needsUpdate = true;
    jerseyTex.dispose();
    jerseyTex = nextTex;

    sleeveMat.color.set(c.primary);
    collarMat.color.set(c.trim);
    shortsMat.color.set(c.shorts);
    sockMat.color.set(c.socks);
    sockStripeMat.color.set(c.sockStripe);
    bootAccentMat.color.set(c.bootAccent);
  };

  return {
    root,
    bodyPivot,
    torsoGroup,
    leftLeg: leftL.hip,
    rightLeg: rightL.hip,
    leftKnee: leftL.knee,
    rightKnee: rightL.knee,
    leftArm: leftA.shoulder,
    rightArm: rightA.shoulder,
    leftElbow: leftA.elbow,
    rightElbow: rightA.elbow,
    stunGroup,
    updateKit,
  };
}
