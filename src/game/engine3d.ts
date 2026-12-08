import * as THREE from 'three';
import { SoundEngine } from './audio';
import { MultiplayerRole, NetSyncState, RemoteInputState } from '../services/multiplayer';
import {
  GoalNetRig,
  PlayerRig,
  StadiumEnv,
  buildPlayerRig,
  buildStadiumEnvironment,
  createBallTexture,
} from './meshes';
import {
  DIFFICULTY_CONFIGS,
  Difficulty,
  FIELD,
  GamePhase,
  GoalBannerInfo,
  HudSnapshot,
  MATCH_DURATION,
  MatchDurationOption,
  MatchStats,
  PlayerRole,
  RosterConfig,
  ScreenCallout,
  ShotKind,
  TacticalMentality,
  TeamId,
  buildRosterFromClubs,
  loadSavedRoster,
  resolveTeamKits,
  saveRoster,
} from './types';

const FIXED_DT = 1 / 60;
const BALL_SUBSTEPS = 4;
const GRAVITY = -31;
const MAGNUS_COEFF = 0.048;
const FIRE_CHARGE_THRESHOLD = 0.72;
const BALL_RADIUS = 0.33;
const PLAYER_RADIUS = 0.78;
const TRAIL_SAMPLES = 20;

interface Player3D {
  id: string;
  name: string;
  number: number;
  team: TeamId;
  role: PlayerRole;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facingX: number;
  facingZ: number;
  radius: number;
  stamina: number;
  slideTimer: number; // >0 during horizontal sliding tackle
  slideCooldown: number;
  skillTimer: number;
  skillCooldown: number;
  diveTimer: number; // >0 during GK horizontal diving save
  diveDir: number; // -1 or +1 along Z
  stunTimer: number;
  kickAnimTimer: number;
  stridePhase: number;
  bankAngle: number;
  prevYaw: number;
  aiActionCooldown: number;
  aiThinkTimer: number;
  aiTargetX: number;
  aiTargetZ: number;
  rig: PlayerRig;
}

interface Ball3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinY: number; // lateral Magnus spin (rad/s) for Finesse Curve Shots!
  radius: number;
  ownerId: string | null;
  lastKickerId: string | null;
  kickerGraceTimer: number; // 0.38s immunity preventing ball snap-back!
  lastTouchTeam: TeamId | null;
  lastTouchPlayerName: string;
  lastShotKind: ShotKind;
  pickupCooldown: number;
  fireTimer: number;
  curveTimer: number;
}

interface Particle3D {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rotVx: number;
  rotVy: number;
  gravity: number;
  life: number;
  maxLife: number;
  baseScale: number;
  sharedMat?: boolean;
}

const EMPTY_STATS = (): MatchStats => ({
  blueShots: 0,
  redShots: 0,
  blueOnTarget: 0,
  redOnTarget: 0,
  bluePowerShots: 0,
  redPowerShots: 0,
  blueTackles: 0,
  redTackles: 0,
  bluePossessionTime: 0,
  redPossessionTime: 0,
});

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function hypot2(dx: number, dz: number): number {
  return Math.sqrt(dx * dx + dz * dz);
}

export class Soccer3DEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private stadium: StadiumEnv;
  private sound = new SoundEngine();
  private onHudUpdate: (hud: HudSnapshot) => void;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private accumulator = 0;
  private hudEmitAccum = 0;
  private elapsedVisual = 0;
  private fpsSmoothed = 60;

  // Match state (default difficulty: 'pro' for engaging competitive play!)
  private phase: GamePhase = 'title';
  private difficulty: Difficulty = 'pro';
  private matchDuration: MatchDurationOption = MATCH_DURATION;
  private tactics: TacticalMentality = 'balanced';
  private roster: RosterConfig;
  private blueScore = 0;
  private redScore = 0;
  private timeRemaining: number = MATCH_DURATION;
  private isOvertime = false;
  private winner: TeamId | null = null;
  private goalScoredLock = false;

  private kickoffTimer = 0;
  private goalTimer = 0;
  private goalBanner: GoalBannerInfo | null = null;
  private hitstopTimer = 0;
  private timeScale = 1;
  private shakeTrauma = 0;
  private crowdCheerTimer = 0;
  private stats: MatchStats = EMPTY_STATS();

  private calloutIdSeq = 0;
  private calloutWorld = new THREE.Vector3();
  private calloutData: { id: number; text: string; color: string; life: number } | null = null;

  // Entities & 3D Meshes
  private players: Player3D[] = [];
  private activeBlueId = 'blue-fw';
  private activeRedId = 'red-fw';

  // Real-time Multiplayer (Authoritative Host + Smooth Interpolated Guest)
  private mpRole: MultiplayerRole = 'none';
  private remoteGuestInput: RemoteInputState | null = null;
  private guestChargeRatio = 0;
  private lastGuestSeq = { pass: 0, through: 0, lob: 0, skill: 0, sw: 0 };
  private guestInputSeq = { pass: 0, through: 0, lob: 0, skill: 0, sw: 0 };
  private guestShootReleaseFlag = false;
  private netSyncAccum = 0;
  private netTargetState: NetSyncState | null = null;
  private onHostEmitState?: (state: NetSyncState) => void;
  private onGuestEmitInput?: (input: RemoteInputState) => void;
  private ball: Ball3D;
  private ballMesh: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private ballFireAura: THREE.Mesh;
  private kickoffRing: THREE.Mesh;
  private magnetRing: THREE.Mesh;
  private magnetRingTimer = 0;

  // Diegetic 3D Floor UI
  private diegeticGroup: THREE.Group;
  private activeHaloMesh: THREE.Mesh;
  private staminaArcMesh: THREE.Mesh;
  private chargeArcMesh: THREE.Mesh;
  private aimArrowGroup: THREE.Group;
  private overheadMarker: THREE.Mesh;
  private lastStaminaBucket = -1;
  private lastChargeBucket = -1;

  // Smooth Continuous Tapered 3D Ribbon Ball Trail (zero per-frame mesh allocation!)
  private trailHistory: Array<{ x: number; y: number; z: number }> = [];
  private trailRibbonGeo: THREE.BufferGeometry;
  private trailRibbonMat: THREE.MeshBasicMaterial;
  private trailRibbonMesh: THREE.Mesh;
  private trailMeshes: Array<{ mesh: THREE.Mesh; alpha: number; color: number }> = [];
  private particles: Particle3D[] = [];
  private burstMatPool = new Map<number, THREE.MeshBasicMaterial>();
  private particleGeoBox = new THREE.BoxGeometry(0.26, 0.15, 0.04);
  private particleGeoSphere = new THREE.SphereGeometry(0.15, 6, 6);

  // Start on Hero Title Camera pose immediately (zero washed-out frame-0 lerp!)
  private camPos = new THREE.Vector3(0, 17.5, 52.0);
  private camLookAt = new THREE.Vector3(0, 4.2, -3.5);
  private tmpVec = new THREE.Vector3();

  // Input & Command Buffers
  private keys = new Set<string>();
  private isChargingShoot = false;
  private chargeShotKind: ShotKind = 'normal';
  private chargeRatio = 0;
  private shootBufferTimer = 0;
  private passBufferTimer = 0;
  private throughBufferTimer = 0;
  private lobBufferTimer = 0;
  private tackleBufferTimer = 0;
  private slideBufferTimer = 0;
  private skillBufferTimer = 0;
  private switchBufferTimer = 0;
  private manualSwitchLockTimer = 0;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundResize: () => void;
  private boundBlur: () => void;

  constructor(container: HTMLElement, onHudUpdate: (hud: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.roster = loadSavedRoster();

    // 1. WebGLRenderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 2. Scene (Floodlit Championship Twilight Arena)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f1f44);
    this.scene.fog = new THREE.Fog(0x13254a, 115, 250);

    // 3. Tele-Broadcast Camera (37° telephoto compression for true TV soccer scale!)
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(37, w / h, 0.5, 280);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);
    this.camera.updateMatrixWorld(true);

    // 4. Championship Floodlit Stadium Lighting (Balanced soft fill + natural grounded shadows!)
    const hemi = new THREE.HemisphereLight(0xbae6fd, 0x26593b, 1.16);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4e0, 1.48);
    sun.position.set(-22, 44, 28);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.radius = 4;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 115;
    sun.shadow.camera.left = -42;
    sun.shadow.camera.right = 42;
    sun.shadow.camera.top = 32;
    sun.shadow.camera.bottom = -32;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.035;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.72);
    rim.position.set(26, 20, -26);
    this.scene.add(rim);

    // 5. Build 1.5x Expanded Floodlit Championship 3D Stadium
    this.stadium = buildStadiumEnvironment();
    this.scene.add(this.stadium.group);
    this.syncJumbotrons();

    // 6. Build 3D Soccer Ball (Authentic Leather PBR) + Shadow + Fire Aura + Continuous Ribbon Trail
    this.ball = this.createBallState();
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 24, 18),
      new THREE.MeshStandardMaterial({ map: createBallTexture(), roughness: 0.54, metalness: 0.02 })
    );
    this.ballMesh.castShadow = true;
    this.scene.add(this.ballMesh);

    this.trailRibbonGeo = new THREE.BufferGeometry();
    const ribbonVerts = new Float32Array(TRAIL_SAMPLES * 2 * 3);
    const ribbonIndices: number[] = [];
    for (let i = 0; i < TRAIL_SAMPLES - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      ribbonIndices.push(a, b, c, b, d, c);
    }
    this.trailRibbonGeo.setAttribute('position', new THREE.BufferAttribute(ribbonVerts, 3));
    this.trailRibbonGeo.setIndex(ribbonIndices);
    this.trailRibbonMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.trailRibbonMesh = new THREE.Mesh(this.trailRibbonGeo, this.trailRibbonMat);
    this.trailRibbonMesh.frustumCulled = false;
    this.scene.add(this.trailRibbonMesh);

    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_RADIUS * 1.2, 20),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.32, depthWrite: false })
    );
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.y = 0.03;
    this.scene.add(this.ballShadow);

    this.ballFireAura = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS * 1.68, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0, depthWrite: false })
    );
    this.scene.add(this.ballFireAura);

    this.kickoffRing = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1.05, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
    );
    this.kickoffRing.rotation.x = -Math.PI / 2;
    this.kickoffRing.position.y = 0.05;
    this.scene.add(this.kickoffRing);

    this.magnetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.85, 28),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
    );
    this.magnetRing.rotation.x = -Math.PI / 2;
    this.magnetRing.position.y = 0.05;
    this.magnetRing.visible = false;
    this.scene.add(this.magnetRing);

    // 7. Diegetic 3D Floor UI
    this.diegeticGroup = new THREE.Group();
    this.scene.add(this.diegeticGroup);

    this.activeHaloMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.14, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false })
    );
    this.activeHaloMesh.rotation.x = -Math.PI / 2;
    this.activeHaloMesh.position.y = 0.04;
    this.diegeticGroup.add(this.activeHaloMesh);

    this.staminaArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.36, 32),
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false })
    );
    this.staminaArcMesh.rotation.x = -Math.PI / 2;
    this.staminaArcMesh.position.y = 0.045;
    this.diegeticGroup.add(this.staminaArcMesh);

    this.chargeArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.22, 1.56, 32),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false })
    );
    this.chargeArcMesh.rotation.x = -Math.PI / 2;
    this.chargeArcMesh.position.y = 0.055;
    this.chargeArcMesh.visible = false;
    this.diegeticGroup.add(this.chargeArcMesh);

    this.aimArrowGroup = new THREE.Group();
    this.aimArrowGroup.position.y = 0.06;
    const shaft = new THREE.Mesh(
      new THREE.PlaneGeometry(0.36, 2.2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
    );
    shaft.rotation.x = -Math.PI / 2;
    shaft.position.z = 2.35;
    const headShape = new THREE.Shape();
    headShape.moveTo(0, 0.82);
    headShape.lineTo(-0.55, 0);
    headShape.lineTo(0.55, 0);
    headShape.closePath();
    const arrowHead = new THREE.Mesh(
      new THREE.ShapeGeometry(headShape),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false })
    );
    arrowHead.rotation.x = Math.PI / 2;
    arrowHead.position.z = 3.45;
    this.aimArrowGroup.add(shaft, arrowHead);
    this.aimArrowGroup.visible = false;
    this.diegeticGroup.add(this.aimArrowGroup);

    this.overheadMarker = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.42, 4),
      new THREE.MeshLambertMaterial({ color: 0x38bdf8 })
    );
    this.overheadMarker.rotation.x = Math.PI;
    this.overheadMarker.position.y = 2.62;
    this.diegeticGroup.add(this.overheadMarker);

    // 8. Spawn 6 Realistic 7.2-Head 3D Footballers
    this.spawnPlayers();
    this.resetFormation('blue');

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundResize = this.handleResize.bind(this);
    this.boundBlur = () => {
      this.keys.clear();
      this.isChargingShoot = false;
      this.chargeRatio = 0;
    };

    window.addEventListener('keydown', this.boundKeyDown, { passive: false });
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('resize', this.boundResize);
    window.addEventListener('blur', this.boundBlur);
    this.handleResize();
    this.emitHud();
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    const tick = (now: number) => {
      const rawDt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
      this.lastFrameTime = now;
      if (rawDt > 0.001) {
        this.fpsSmoothed += (Math.min(120, 1 / rawDt) - this.fpsSmoothed) * 0.08;
      }

      if (this.phase !== 'paused') {
        this.elapsedVisual += rawDt;
        this.accumulator += rawDt;
        while (this.accumulator >= FIXED_DT) {
          this.fixedUpdate(FIXED_DT);
          this.accumulator -= FIXED_DT;
        }
      }

      this.syncVisuals(rawDt);
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('resize', this.boundResize);
    window.removeEventListener('blur', this.boundBlur);
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  public setDifficulty(diff: Difficulty): void {
    this.difficulty = diff;
    this.emitHud();
  }

  public setMatchDuration(duration: MatchDurationOption): void {
    this.matchDuration = duration;
    this.timeRemaining = duration;
    this.emitHud();
  }

  public setTactics(next: TacticalMentality): void {
    if (this.tactics === next) return;
    this.tactics = next;
    if (this.phase === 'playing' || this.phase === 'kickoff') {
      const label =
        next === 'attack' ? '전술: 총공격!' : next === 'defend' ? '전술: 수비 라인!' : '전술: 밸런스';
      const color = next === 'attack' ? '#f97316' : next === 'defend' ? '#38bdf8' : '#10b981';
      const active = this.players.find((p) => p.id === this.getLocalActiveId());
      if (active) this.triggerCallout(label, active.x, 4.6, active.z, color);
    }
    this.emitHud();
  }

  public setMultiplayerCallbacks(cbs: {
    onHostEmitState?: (state: NetSyncState) => void;
    onGuestEmitInput?: (input: RemoteInputState) => void;
  }): void {
    this.onHostEmitState = cbs.onHostEmitState;
    this.onGuestEmitInput = cbs.onGuestEmitInput;
  }

  public setMultiplayerRole(role: MultiplayerRole): void {
    this.mpRole = role;
    this.remoteGuestInput = null;
    this.netTargetState = null;
    this.guestChargeRatio = 0;
    this.netSyncAccum = 0;
    this.lastGuestSeq = { pass: 0, through: 0, lob: 0, skill: 0, sw: 0 };
    this.guestInputSeq = { pass: 0, through: 0, lob: 0, skill: 0, sw: 0 };
    this.emitHud();
  }

  public applyRemoteGuestInput(input: RemoteInputState): void {
    if (this.mpRole !== 'host') return;
    this.remoteGuestInput = input;
  }

  public applyRemoteHostState(state: NetSyncState): void {
    if (this.mpRole !== 'guest') return;
    const prevBlue = this.blueScore;
    const prevRed = this.redScore;
    const prevPhase = this.phase;

    this.netTargetState = state;
    this.phase = state.phase;
    this.blueScore = state.blueScore;
    this.redScore = state.redScore;
    this.timeRemaining = state.timeRemaining;
    this.isOvertime = state.isOvertime;
    this.winner = state.winner;
    this.activeBlueId = state.activeBlueId;
    this.activeRedId = state.activeRedId;
    this.goalBanner = state.goalBanner;
    this.stats = { ...state.stats };

    if (prevPhase !== 'goal' && state.phase === 'goal') {
      this.sound.playGoalCheer(state.redScore > prevRed);
      this.syncJumbotrons('골인! 득점!');
      const netRig = state.blueScore > prevBlue ? this.stadium.rightGoal : this.stadium.leftGoal;
      this.disturbGoalNet(netRig, state.ball.y, state.ball.z, 4.2);
      this.spawnConfetti3D(0, 7.5, -5, 45);
      this.shakeTrauma = 0.75;
    } else if (prevPhase !== state.phase && state.phase === 'kickoff') {
      this.syncJumbotrons();
      this.sound.playWhistle('kickoff');
    } else if (prevPhase !== 'finished' && state.phase === 'finished') {
      this.sound.stopCrowdBed();
      this.sound.playWhistle('fulltime');
    }
    this.emitHud();
  }

  private getLocalActiveId(): string {
    return this.mpRole === 'guest' ? this.activeRedId : this.activeBlueId;
  }

  public selectClub(team: TeamId, clubId: string): void {
    const nextBlue = team === 'blue' ? clubId : this.roster.blueClubId;
    const nextRed = team === 'red' ? clubId : this.roster.redClubId;
    const built = buildRosterFromClubs(nextBlue, nextRed);
    // Keep the other team's custom edits intact
    const merged: RosterConfig =
      team === 'blue'
        ? {
            ...this.roster,
            blueClubId: built.blueClubId,
            blueTeamName: built.blueTeamName,
            bluePlayers: built.bluePlayers,
          }
        : {
            ...this.roster,
            redClubId: built.redClubId,
            redTeamName: built.redTeamName,
            redPlayers: built.redPlayers,
          };
    this.setRoster(merged);
  }

  public setRoster(nextRoster: RosterConfig): void {
    this.roster = {
      blueClubId: nextRoster.blueClubId,
      redClubId: nextRoster.redClubId,
      blueTeamName: nextRoster.blueTeamName.trim() || '홈팀',
      redTeamName: nextRoster.redTeamName.trim() || '어웨이팀',
      bluePlayers: nextRoster.bluePlayers.map((p) => ({
        ...p,
        name: p.name.trim() || '선수',
        number: clamp(Math.floor(p.number) || 1, 1, 99),
      })),
      redPlayers: nextRoster.redPlayers.map((p) => ({
        ...p,
        name: p.name.trim() || '선수',
        number: clamp(Math.floor(p.number) || 1, 1, 99),
      })),
    };
    saveRoster(this.roster);

    const { blueKit, redKit } = resolveTeamKits(this.roster.blueClubId, this.roster.redClubId);
    const allEntries = [...this.roster.bluePlayers, ...this.roster.redPlayers];
    for (const p of this.players) {
      const entry = allEntries.find((e) => e.id === p.id);
      if (entry) {
        p.name = entry.name;
        p.number = entry.number;
        p.rig.updateKit(p.team === 'blue' ? blueKit : redKit, entry.number);
      }
    }
    this.syncJumbotrons();
    this.emitHud();
  }

  private syncJumbotrons(flashText?: string): void {
    if (!this.stadium) return;
    const { blueKit, redKit } = resolveTeamKits(this.roster.blueClubId, this.roster.redClubId);
    this.stadium.updateJumbotrons(
      this.roster.blueTeamName,
      this.roster.redTeamName,
      this.blueScore,
      this.redScore,
      blueKit.badgeColor,
      redKit.badgeColor,
      flashText
    );
  }

  public startMatch(difficulty?: Difficulty): void {
    this.sound.unlock();
    if (difficulty) this.difficulty = difficulty;
    this.blueScore = 0;
    this.redScore = 0;
    this.timeRemaining = this.matchDuration;
    this.isOvertime = false;
    this.winner = null;
    this.stats = EMPTY_STATS();
    this.goalBanner = null;
    this.calloutData = null;
    this.isChargingShoot = false;
    this.chargeRatio = 0;
    this.timeScale = 1;
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    this.crowdCheerTimer = 0;
    this.clearParticles();
    this.resetFormation('blue');

    // Snap Tele-Broadcast camera cleanly to midfield before kickoff projection
    this.camPos.set(0, 30.5, 44.5);
    this.camLookAt.set(0, 0.4, 0);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);
    this.camera.updateMatrixWorld(true);

    this.phase = 'kickoff';
    this.kickoffTimer = 0.85;
    this.sound.playWhistle('kickoff');
    this.sound.startCrowdBed();
    this.triggerCallout('경기 시작!', 0, 3.2, -2.0, '#16a34a');
    this.syncJumbotrons();
    this.emitHud();
  }

  public returnToTitle(): void {
    this.sound.stopCrowdBed();
    this.phase = 'title';
    this.goalBanner = null;
    this.calloutData = null;
    this.isChargingShoot = false;
    this.chargeRatio = 0;
    this.timeScale = 1;
    this.resetFormation('blue');
    this.emitHud();
  }

  public togglePause(): void {
    if (this.phase === 'playing' || this.phase === 'kickoff') {
      this.phase = 'paused';
      this.sound.stopCrowdBed();
      this.keys.clear();
      this.isChargingShoot = false;
      this.chargeRatio = 0;
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.phase = this.kickoffTimer > 0 ? 'kickoff' : 'playing';
      this.lastFrameTime = performance.now();
      this.emitHud();
    }
  }

  public toggleMute(): void {
    this.sound.unlock();
    this.sound.toggleMute();
    this.emitHud();
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }

    this.sound.unlock();
    const code = e.code;

    if (
      code === 'Space' ||
      code === 'Tab' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.phase === 'playing' || this.phase === 'kickoff' || this.phase === 'paused') {
        this.togglePause();
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.phase === 'title' && (code === 'Enter' || code === 'Space')) {
      this.startMatch();
      return;
    }

    if (this.phase === 'finished' && (code === 'Enter' || code === 'KeyR')) {
      this.startMatch();
      return;
    }

    if (this.phase !== 'playing' && this.phase !== 'kickoff') return;

    const wasDown = this.keys.has(code);
    this.keys.add(code);

    if (wasDown) return;

    // =========================================================================
    // NEXON FC ONLINE (FIFA) STANDARD KEYBOARD MAPPING (ZERO INPUT CONFLICT!)
    // Move: Arrows | Sprint: E | Short Pass/Switch: S | Through: W
    // Lob/Slide: A | Shoot/Standing Tackle: D | Finesse: Z+D | Chip: Q+D
    // Switch: S or Q | Skill Move: Shift | Tactics: 1/2/3
    // =========================================================================

    // 1. Shoot (Attack: D / Z+D Finesse / Q+D Chip) OR Standing Tackle (Defense: D)
    if (code === 'KeyD') {
      const active = this.players.find((p) => p.id === this.getLocalActiveId());
      const ownsBall = active !== undefined && this.ball.ownerId === active.id;
      const looseNear =
        active !== undefined &&
        this.ball.ownerId === null &&
        hypot2(this.ball.x - active.x, this.ball.z - active.z) <= 4.2;

      if (ownsBall || looseNear || this.mpRole === 'guest') {
        this.isChargingShoot = true;
        this.chargeRatio = 0.12;
        if (this.keys.has('KeyQ')) this.chargeShotKind = 'chip';
        else if (this.keys.has('KeyZ')) this.chargeShotKind = 'finesse';
        else this.chargeShotKind = 'normal';
      } else {
        this.tackleBufferTimer = 0.16;
      }
    }

    // 2. Short Pass (Attack) OR Player Switch (Defense): S
    if (code === 'KeyS') {
      this.passBufferTimer = 0.16;
      this.guestInputSeq.pass += 1;
    }

    // 3. Through Pass (Attack): W
    if (code === 'KeyW') {
      this.throughBufferTimer = 0.16;
      this.guestInputSeq.through += 1;
    }

    // 4. Lob Cross (Attack) OR Sliding Tackle (Defense): A
    if (code === 'KeyA') {
      this.lobBufferTimer = 0.16;
      this.slideBufferTimer = 0.16;
      this.guestInputSeq.lob += 1;
    }

    // 5. Player Switch (Defense: Q) — on offense, holding Q acts as modifier for Q+D Chip Shot!
    if (code === 'KeyQ') {
      const active = this.players.find((p) => p.id === this.getLocalActiveId());
      const ownsBall = active !== undefined && this.ball.ownerId === active.id;
      if (!ownsBall) {
        this.switchBufferTimer = 0.16;
        this.guestInputSeq.sw += 1;
      }
    }

    // 6. Skill Move / Phantom Dribble (FC Online Shift): ShiftLeft / ShiftRight
    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      this.skillBufferTimer = 0.16;
      this.guestInputSeq.skill += 1;
    }

    // 7. Quick Tactical Mentality: 1 (수비) / 2 (밸런스) / 3 (총공격)
    if (code === 'Digit1') this.setTactics('defend');
    if (code === 'Digit2') this.setTactics('balanced');
    if (code === 'Digit3') this.setTactics('attack');
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    this.keys.delete(code);
    if (code === 'KeyD' && this.isChargingShoot) {
      this.isChargingShoot = false;
      this.shootBufferTimer = 0.16;
      this.guestShootReleaseFlag = true;
    }
  }

  private createBallState(): Ball3D {
    return {
      x: 0,
      y: BALL_RADIUS,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinY: 0,
      radius: BALL_RADIUS,
      ownerId: null,
      lastKickerId: null,
      kickerGraceTimer: 0,
      lastTouchTeam: null,
      lastTouchPlayerName: '',
      lastShotKind: 'normal',
      pickupCooldown: 0,
      fireTimer: 0,
      curveTimer: 0,
    };
  }

  private spawnPlayers(): void {
    const { blueKit, redKit } = resolveTeamKits(this.roster.blueClubId, this.roster.redClubId);
    const specs: Array<{
      id: string;
      name: string;
      num: number;
      team: TeamId;
      role: PlayerRole;
    }> = [
      ...this.roster.bluePlayers.map((p) => ({
        id: p.id,
        name: p.name,
        num: p.number,
        team: 'blue' as TeamId,
        role: p.role,
      })),
      ...this.roster.redPlayers.map((p) => ({
        id: p.id,
        name: p.name,
        num: p.number,
        team: 'red' as TeamId,
        role: p.role,
      })),
    ];

    this.players = specs.map((s) => {
      const kit = s.team === 'blue' ? blueKit : redKit;
      const rig = buildPlayerRig(s.team, s.role, kit, s.num);
      this.scene.add(rig.root);
      const initYaw = s.team === 'blue' ? Math.PI / 2 : -Math.PI / 2;
      return {
        id: s.id,
        name: s.name,
        number: s.num,
        team: s.team,
        role: s.role,
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        facingX: s.team === 'blue' ? 1 : -1,
        facingZ: 0,
        radius: PLAYER_RADIUS,
        stamina: 100,
        slideTimer: 0,
        slideCooldown: 0,
        skillTimer: 0,
        skillCooldown: 0,
        diveTimer: 0,
        diveDir: 0,
        stunTimer: 0,
        kickAnimTimer: 0,
        stridePhase: Math.random() * Math.PI * 2,
        bankAngle: 0,
        prevYaw: initYaw,
        aiActionCooldown: 0.45,
        aiThinkTimer: 0,
        aiTargetX: 0,
        aiTargetZ: 0,
        rig,
      };
    });
  }

  private resetFormation(kickoffTeam: TeamId): void {
    this.goalScoredLock = false;
    const bx = kickoffTeam === 'blue' ? -2.2 : -8.5;
    const rx = kickoffTeam === 'red' ? 2.2 : 8.5;

    const coords: Record<string, [number, number, number]> = {
      'blue-gk': [-FIELD.halfX + 2.0, 0, 1],
      'blue-fw': [bx, -1.0, 1],
      'blue-mid': [-11.5, 7.8, 1],
      'red-gk': [FIELD.halfX - 2.0, 0, -1],
      'red-fw': [rx, 1.2, -1],
      'red-mid': [12.0, -7.8, -1],
    };

    for (const p of this.players) {
      const [px, pz, fx] = coords[p.id];
      p.x = px;
      p.z = pz;
      p.vx = 0;
      p.vz = 0;
      p.facingX = fx;
      p.facingZ = 0;
      p.stamina = 100;
      p.slideTimer = 0;
      p.slideCooldown = 0;
      p.skillTimer = 0;
      p.skillCooldown = 0;
      p.diveTimer = 0;
      p.stunTimer = 0;
      p.kickAnimTimer = 0;
      p.aiTargetX = px;
      p.aiTargetZ = pz;
    }

    this.activeBlueId = 'blue-fw';
    this.ball = this.createBallState();
    this.isChargingShoot = false;
    this.chargeRatio = 0;
  }

  // =========================================================================
  // FIXED 60FPS PHYSICS & TACTICAL AI
  // =========================================================================

  private fixedUpdate(dt: number): void {
    // Guest Client Mode: Stream local inputs to Host & smoothly interpolate authoritative Host state!
    if (this.mpRole === 'guest' && this.phase !== 'title') {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.8);
      this.updateParticles(dt);
      this.updateGoalNet(this.stadium.leftGoal, dt);
      this.updateGoalNet(this.stadium.rightGoal, dt);
      this.stepGuestClient(dt);
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.updateParticles(dt * 0.35);
      return;
    }

    const targetScale = this.phase === 'goal' && this.goalTimer > 1.35 ? 0.26 : 1.0;
    this.timeScale += (targetScale - this.timeScale) * Math.min(1, dt * 6);
    const simDt = dt * this.timeScale;

    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.8);
    this.crowdCheerTimer = Math.max(0, this.crowdCheerTimer - dt);

    if (this.calloutData) {
      this.calloutData.life -= dt;
      this.calloutWorld.y += dt * 1.1;
      if (this.calloutData.life <= 0) {
        this.calloutData = null;
        this.emitHud();
      }
    }

    if (this.phase === 'kickoff') {
      this.kickoffTimer -= dt;
      this.updateParticles(dt);
      this.updateGoalNet(this.stadium.leftGoal, dt);
      this.updateGoalNet(this.stadium.rightGoal, dt);
      if (this.kickoffTimer <= 0) {
        this.kickoffTimer = 0;
        this.phase = 'playing';
        this.emitHud();
      }
      return;
    }

    if (this.phase === 'goal') {
      this.goalTimer -= dt;
      this.updateBallPhysics(simDt, false);
      this.updateGoalNet(this.stadium.leftGoal, simDt);
      this.updateGoalNet(this.stadium.rightGoal, simDt);
      this.updateParticles(dt);

      for (const p of this.players) {
        p.x += p.vx * simDt * 0.35;
        p.z += p.vz * simDt * 0.35;
        p.vx *= 0.93;
        p.vz *= 0.93;
      }

      if (this.goalTimer <= 0) {
        this.goalBanner = null;
        if (this.isOvertime) {
          this.finishMatch();
        } else {
          const conceded: TeamId = this.ball.x > 0 ? 'red' : 'blue';
          this.resetFormation(conceded);
          this.phase = 'kickoff';
          this.kickoffTimer = 0.72;
          this.timeScale = 1;
          this.sound.playWhistle('kickoff');
          this.syncJumbotrons();
          this.emitHud();
        }
      }
      return;
    }

    if (this.phase === 'finished') {
      this.updateParticles(dt);
      this.updateGoalNet(this.stadium.leftGoal, dt);
      this.updateGoalNet(this.stadium.rightGoal, dt);
      return;
    }

    const isDemo = this.phase === 'title';

    if (!isDemo && !this.isOvertime) {
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
      if (this.timeRemaining <= 0) {
        if (this.blueScore === this.redScore) {
          this.isOvertime = true;
          this.sound.playWhistle('overtime');
          this.triggerCallout('골든골 연장!', 0, 3.0, 0, '#d97706');
          this.emitHud();
        } else {
          this.finishMatch();
          return;
        }
      }
    }

    // Shoot charge progression
    if (!isDemo) {
      const active = this.players.find((p) => p.id === this.activeBlueId);
      const canCharge =
        active &&
        active.stunTimer <= 0 &&
        (this.ball.ownerId === active.id ||
          hypot2(this.ball.x - active.x, this.ball.z - active.z) <= 4.2);

      if (this.isChargingShoot && canCharge) {
        this.chargeRatio = Math.min(1, this.chargeRatio + dt / 0.65);
      } else if (!this.isChargingShoot && this.shootBufferTimer <= 0) {
        this.chargeRatio = 0;
      } else if (this.isChargingShoot && !canCharge) {
        this.chargeRatio = Math.max(0, this.chargeRatio - dt * 3);
      }
    }

    this.shootBufferTimer = Math.max(0, this.shootBufferTimer - dt);
    this.passBufferTimer = Math.max(0, this.passBufferTimer - dt);
    this.throughBufferTimer = Math.max(0, this.throughBufferTimer - dt);
    this.lobBufferTimer = Math.max(0, this.lobBufferTimer - dt);
    this.tackleBufferTimer = Math.max(0, this.tackleBufferTimer - dt);
    this.slideBufferTimer = Math.max(0, this.slideBufferTimer - dt);
    this.skillBufferTimer = Math.max(0, this.skillBufferTimer - dt);
    this.switchBufferTimer = Math.max(0, this.switchBufferTimer - dt);
    this.manualSwitchLockTimer = Math.max(0, this.manualSwitchLockTimer - dt);

    if (!isDemo) {
      this.updateAutoSwitch();
    }

    for (const p of this.players) {
      p.slideTimer = Math.max(0, p.slideTimer - simDt);
      p.slideCooldown = Math.max(0, p.slideCooldown - simDt);
      p.skillTimer = Math.max(0, p.skillTimer - simDt);
      p.skillCooldown = Math.max(0, p.skillCooldown - simDt);
      p.diveTimer = Math.max(0, p.diveTimer - simDt);
      p.stunTimer = Math.max(0, p.stunTimer - simDt);
      p.kickAnimTimer = Math.max(0, p.kickAnimTimer - simDt);
      p.aiActionCooldown = Math.max(0, p.aiActionCooldown - simDt);
      p.aiThinkTimer = Math.max(0, p.aiThinkTimer - simDt);

      const spd = hypot2(p.vx, p.vz);
      if (spd > 0.7 && p.slideTimer <= 0 && p.diveTimer <= 0) {
        p.stridePhase += spd * simDt * 1.55;
      }

      if (!isDemo && p.id === this.activeBlueId) {
        this.updateHumanPlayer(p, simDt);
      } else if (!isDemo && this.mpRole === 'host' && p.id === this.activeRedId) {
        this.updateRemoteGuestPlayer(p, simDt);
      } else {
        this.updateAiPlayer(p, simDt, isDemo);
      }
    }

    this.resolvePlayerCollisions();
    this.updateBallPhysics(simDt, !isDemo);
    this.updateGoalNet(this.stadium.leftGoal, simDt);
    this.updateGoalNet(this.stadium.rightGoal, simDt);
    this.updateParticles(dt);

    if (!isDemo) {
      if (this.ball.ownerId) {
        if (this.ball.ownerId.startsWith('blue-')) this.stats.bluePossessionTime += dt;
        else this.stats.redPossessionTime += dt;
      } else if (this.ball.lastTouchTeam === 'blue') {
        this.stats.bluePossessionTime += dt;
      } else if (this.ball.lastTouchTeam === 'red') {
        this.stats.redPossessionTime += dt;
      }
    }

    if (!isDemo) {
      const boxExcitement = clamp((Math.abs(this.ball.x) - 12) / 18, 0, 1);
      this.sound.setCrowdExcitement(boxExcitement);

      if (this.mpRole === 'host') {
        this.netSyncAccum += dt;
        if (this.netSyncAccum >= 0.04) {
          this.netSyncAccum = 0;
          this.broadcastHostState();
        }
      }
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.08) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private updateAutoSwitch(): void {
    if (this.ball.ownerId && this.ball.ownerId.startsWith('blue-')) {
      const owner = this.players.find((p) => p.id === this.ball.ownerId);
      if (owner && owner.role !== 'gk') {
        this.activeBlueId = owner.id;
        return;
      }
    }
    if (this.manualSwitchLockTimer > 0) return;

    const fieldBlues = this.players.filter((p) => p.team === 'blue' && p.role !== 'gk');
    const current = fieldBlues.find((p) => p.id === this.activeBlueId);
    if (!current) return;

    let closest = current;
    let closestDist = hypot2(this.ball.x - current.x, this.ball.z - current.z);
    for (const p of fieldBlues) {
      const d = hypot2(this.ball.x - p.x, this.ball.z - p.z);
      if (d + 2.8 < closestDist) {
        closest = p;
        closestDist = d;
      }
    }
    this.activeBlueId = closest.id;
  }

  private switchBluePlayer(currentId: string): void {
    const other = this.players.find(
      (o) => o.team === 'blue' && o.role !== 'gk' && o.id !== currentId
    );
    if (other) {
      this.manualSwitchLockTimer = 2.0;
      this.chargeRatio = 0;
      this.activeBlueId = other.id;
    }
  }

  private updateHumanPlayer(p: Player3D, dt: number): void {
    // FC Online Standard Movement: Arrow Keys (8-way diagonal normalized)
    let ix = 0;
    let iz = 0;
    if (this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('ArrowDown')) iz += 1;
    if (this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('ArrowRight')) ix += 1;

    const len = hypot2(ix, iz);
    if (len > 0) {
      ix /= len;
      iz /= len;
      p.facingX = ix;
      p.facingZ = iz;
    }

    const ownsBall = this.ball.ownerId === p.id;
    // FC Online Standard Sprint: E
    const isSprinting =
      this.keys.has('KeyE') &&
      len > 0 &&
      p.stamina > 8 &&
      p.slideTimer <= 0 &&
      p.stunTimer <= 0;

    // Manual Player Switch (Defense: Q)
    if (this.switchBufferTimer > 0) {
      this.switchBufferTimer = 0;
      if (!ownsBall) this.switchBluePlayer(p.id);
    }

    // Short Pass (Attack: S) OR Player Switch (Defense: S)
    if (this.passBufferTimer > 0) {
      this.passBufferTimer = 0;
      if (ownsBall) {
        this.performPass(p, 'ground');
      } else {
        this.switchBluePlayer(p.id);
      }
    }

    // Standing Tackle / Press (Defense: D)
    if (this.tackleBufferTimer > 0) {
      this.tackleBufferTimer = 0;
      if (!ownsBall && p.stunTimer <= 0) {
        this.performStandingTackle(p);
      }
    }

    // Through Pass (Attack: W)
    if (this.throughBufferTimer > 0) {
      this.throughBufferTimer = 0;
      if (ownsBall) {
        this.performPass(p, 'through');
      }
    }

    // Lob Cross (Attack: A) OR Sliding Tackle (Defense: A)
    if (this.lobBufferTimer > 0 || this.slideBufferTimer > 0) {
      this.lobBufferTimer = 0;
      this.slideBufferTimer = 0;
      if (ownsBall) {
        this.performPass(p, 'lob');
      } else if (p.slideCooldown <= 0 && p.stamina >= 14 && p.stunTimer <= 0) {
        this.performSlidingTackle(p, len > 0 ? ix : p.facingX, len > 0 ? iz : p.facingZ);
      }
    }

    // Skill Move / Body Feint Roulette Burst: F
    if (this.skillBufferTimer > 0) {
      this.skillBufferTimer = 0;
      if (p.skillCooldown <= 0 && p.stunTimer <= 0 && p.slideTimer <= 0) {
        const dx = len > 0 ? ix : p.facingX;
        const dz = len > 0 ? iz : p.facingZ;
        p.skillTimer = 0.28;
        p.skillCooldown = 2.2;
        p.stamina = Math.max(0, p.stamina - 14);
        p.vx = dx * 18.8;
        p.vz = dz * 18.8;
        this.sound.playDash();
        this.spawnBurst3D(p.x, 0.35, p.z, 0x38bdf8, 12, 6.5);
        this.spawnBurst3D(p.x, 0.35, p.z, 0xfacc15, 8, 5.5);

        // Ankle-breaker check on nearby opposing defender!
        let brokeAnkles = false;
        for (const opp of this.players) {
          if (opp.team !== p.team && opp.role !== 'gk') {
            if (hypot2(opp.x - p.x, opp.z - p.z) < 3.8) {
              opp.stunTimer = Math.max(opp.stunTimer, 0.65);
              brokeAnkles = true;
            }
          }
        }
        this.triggerCallout(
          brokeAnkles ? '앵클 브레이커!' : '팬텀 드리블!',
          p.x,
          4.5,
          p.z,
          brokeAnkles ? '#f59e0b' : '#38bdf8'
        );
      }
    }

    // Shoot (Timed Finishing / Power / Finesse / Chip): Space / K / L / Q
    if (this.shootBufferTimer > 0) {
      const dist = hypot2(this.ball.x - p.x, this.ball.z - p.z);
      const canKick =
        ownsBall ||
        (dist <= p.radius + this.ball.radius + 1.5 && this.ball.y < 2.0);
      if (canKick && p.stunTimer <= 0) {
        this.shootBufferTimer = 0;
        const isTimedSweetSpot =
          this.chargeShotKind === 'normal' &&
          this.chargeRatio >= 0.72 &&
          this.chargeRatio <= 0.92;
        const kind: ShotKind =
          this.chargeShotKind === 'chip'
            ? 'chip'
            : this.chargeShotKind === 'finesse'
              ? 'finesse'
              : isTimedSweetSpot
                ? 'timed'
                : this.chargeRatio >= FIRE_CHARGE_THRESHOLD
                  ? 'power'
                  : 'normal';
        this.performShot(p, Math.max(0.32, this.chargeRatio), kind, true);
        this.chargeRatio = 0;
      } else if (this.shootBufferTimer <= 0.02) {
        this.chargeRatio = 0;
      }
    }

    // Movement Integration (Skill Burst / Sprint / Slide / Normal)
    if (p.stunTimer > 0) {
      p.vx *= Math.pow(0.88, dt * 60);
      p.vz *= Math.pow(0.88, dt * 60);
    } else if (p.skillTimer > 0) {
      p.vx *= Math.pow(0.95, dt * 60);
      p.vz *= Math.pow(0.95, dt * 60);
    } else if (p.slideTimer > 0) {
      p.vx *= Math.pow(0.94, dt * 60);
      p.vz *= Math.pow(0.94, dt * 60);
      // Grass blade spray while sliding!
      if (Math.random() < 0.45) {
        this.spawnBurst3D(p.x, 0.12, p.z, 0x22c55e, 1, 3.2);
      }
    } else {
      const baseSpeed = ownsBall ? 9.6 : 10.4;
      const sprintMult = isSprinting ? 1.32 : 1.0;
      const chargeSlow = this.isChargingShoot && ownsBall ? 0.88 : 1.0;
      const tvx = ix * baseSpeed * sprintMult * chargeSlow;
      const tvz = iz * baseSpeed * sprintMult * chargeSlow;
      const accel = len > 0 ? 12 : 9.5;
      p.vx += (tvx - p.vx) * Math.min(1, dt * accel);
      p.vz += (tvz - p.vz) * Math.min(1, dt * accel);

      if (isSprinting) {
        p.stamina = Math.max(0, p.stamina - dt * 24);
        if (hypot2(p.vx, p.vz) > 11.2 && Math.random() < 0.28) {
          this.spawnBurst3D(p.x - p.facingX * 0.4, 0.1, p.z - p.facingZ * 0.4, 0xdcfce7, 1, 2.2);
        }
      } else {
        p.stamina = Math.min(100, p.stamina + dt * 20);
      }
    }

    this.integratePlayer(p, dt);
  }

  private performStandingTackle(p: Player3D): void {
    const carrier = this.ball.ownerId ? this.players.find((o) => o.id === this.ball.ownerId) : null;
    if (carrier && carrier.team !== p.team) {
      const dx = carrier.x - p.x;
      const dz = carrier.z - p.z;
      const dist = hypot2(dx, dz);
      if (dist <= 2.9) {
        const l = dist || 1;
        p.kickAnimTimer = 0.22;
        this.stealBall(p, carrier, dx / l, dz / l, false);
        return;
      }
    }
    // Brief lunge step even if slightly out of range
    p.vx += p.facingX * 4.5;
    p.vz += p.facingZ * 4.5;
    p.kickAnimTimer = 0.2;
    this.sound.playDash();
  }

  private performSlidingTackle(p: Player3D, dx: number, dz: number): void {
    p.stamina = Math.max(0, p.stamina - 14);
    p.slideTimer = 0.44;
    p.slideCooldown = 0.78;
    p.facingX = dx;
    p.facingZ = dz;
    p.vx = dx * 18.0;
    p.vz = dz * 18.0;
    this.sound.playDash();
    this.spawnBurst3D(p.x, 0.15, p.z, 0x22c55e, 12, 5.6);
  }

  // =========================================================================
  // UPGRADED COMPETITIVE TACTICAL AI (PRESSING, THROUGH BALLS, DIVING GK!)
  // =========================================================================

  private updateAiPlayer(p: Player3D, dt: number, isDemo: boolean): void {
    const cfg = DIFFICULTY_CONFIGS[this.difficulty];
    const isRed = p.team === 'red';
    const speedScale = isRed ? cfg.aiSpeedScale : 0.94;
    const attackDir = isRed ? -1 : 1;
    const enemyGoalX = isRed ? -FIELD.halfX : FIELD.halfX;
    const ownGoalX = isRed ? FIELD.halfX : -FIELD.halfX;

    if (p.stunTimer > 0) {
      p.vx *= Math.pow(0.88, dt * 60);
      p.vz *= Math.pow(0.88, dt * 60);
      this.integratePlayer(p, dt);
      return;
    }

    if (p.diveTimer > 0) {
      p.vx *= Math.pow(0.92, dt * 60);
      p.vz *= Math.pow(0.95, dt * 60);
      this.integratePlayer(p, dt);
      return;
    }

    if (p.slideTimer > 0) {
      p.vx *= Math.pow(0.94, dt * 60);
      p.vz *= Math.pow(0.94, dt * 60);
      this.integratePlayer(p, dt);
      return;
    }

    p.stamina = Math.min(100, p.stamina + dt * 20);

    // 1. Predictive Diving Goalkeeper AI!
    if (p.role === 'gk') {
      const guardX = isRed ? FIELD.halfX - 1.8 : -FIELD.halfX + 1.8;
      const distToBall = hypot2(this.ball.x - p.x, this.ball.z - p.z);
      const gkScale = isRed ? cfg.gkSpeedScale : 0.9;

      // Predict incoming fast shot & trigger athletic 3D lateral dive!
      const incoming =
        this.ball.ownerId === null &&
        ((isRed && this.ball.vx > 11 && this.ball.x > 6) ||
          (!isRed && this.ball.vx < -11 && this.ball.x < -6));

      if (incoming && p.diveTimer <= 0 && Math.abs(this.ball.x - guardX) < 16) {
        const timeToLine = Math.abs((guardX - this.ball.x) / this.ball.vx);
        if (timeToLine > 0.04 && timeToLine < 0.72) {
          const predZ = clamp(
            this.ball.z + this.ball.vz * timeToLine,
            -FIELD.goalHalfZ + 0.6,
            FIELD.goalHalfZ - 0.6
          );
          const zDiff = predZ - p.z;
          const diveTriggerRange =
            isRed && this.difficulty === 'amateur' ? cfg.gkDiveReach + 0.85 : cfg.gkDiveReach + 2.1;
          if (Math.abs(zDiff) > 0.95 && Math.abs(zDiff) < diveTriggerRange) {
            p.diveTimer = isRed && this.difficulty === 'amateur' ? 0.38 : 0.5;
            p.diveDir = Math.sign(zDiff);
            p.vz = p.diveDir * 11.8 * gkScale;
            p.vx = 0;
            this.integratePlayer(p, dt);
            return;
          }
        }
      }

      if (p.aiThinkTimer <= 0) {
        p.aiThinkTimer = isRed ? cfg.aiThinkInterval * 0.7 : 0.1;
        const predZ = this.ball.z + this.ball.vz * 0.12;
        p.aiTargetX = guardX;
        p.aiTargetZ = clamp(predZ, -FIELD.goalHalfZ + 0.75, FIELD.goalHalfZ - 0.75);
      }

      if (this.ball.ownerId === p.id) {
        p.facingX = attackDir;
        p.facingZ = -p.z * 0.05;
        if (p.aiActionCooldown <= 0) {
          this.performPass(p, 'through');
          p.aiActionCooldown = 0.6;
        }
      } else if (
        distToBall < 4.5 &&
        Math.abs(this.ball.x - ownGoalX) < 6.5 &&
        this.ball.ownerId === null &&
        this.ball.y < 1.9
      ) {
        this.steerTowards(p, this.ball.x, this.ball.z, 9.6 * gkScale, dt);
      } else {
        this.steerTowards(p, p.aiTargetX, p.aiTargetZ, 10.2 * gkScale, dt);
      }

      this.integratePlayer(p, dt);
      return;
    }

    // 2. Tactical Field Player AI (Pressing + Overlapping Runs + Through-Balls + Finesse Shots!)
    const hasBall = this.ball.ownerId === p.id;
    const teamHasBall =
      this.ball.ownerId !== null && this.ball.ownerId.startsWith(p.team);
    const distToBall = hypot2(this.ball.x - p.x, this.ball.z - p.z);
    const mate = this.players.find(
      (m) => m.team === p.team && m.role !== 'gk' && m.id !== p.id
    );

    if (hasBall) {
      const targetZ = Math.sin(this.elapsedVisual * 1.8 + p.number) * 4.5;
      const distGoal = hypot2(enemyGoalX - p.x, targetZ - p.z);
      this.steerTowards(p, enemyGoalX - attackDir * 6.5, targetZ, 10.6 * speedScale, dt);

      // Look for open teammate making a forward run -> thread a Through Pass!
      if (
        mate &&
        distGoal > 16 &&
        (mate.x - p.x) * attackDir > 4.2 &&
        p.aiActionCooldown <= 0 &&
        Math.random() < 0.032
      ) {
        this.performPass(p, 'through');
        p.aiActionCooldown = 0.75;
      } else if (distGoal < 21 && p.aiActionCooldown <= 0) {
        // Aim for an open corner & choose Power or Finesse Curve Shot!
        const cornerBias = p.z >= 0 ? -3.1 : 3.1;
        const noise = (1 - cfg.aiShootAccuracy) * 4.2 * (Math.random() - 0.5);
        const ax = enemyGoalX - p.x;
        const az = cornerBias + noise - p.z;
        const al = hypot2(ax, az) || 1;
        p.facingX = ax / al;
        p.facingZ = az / al;

        const useFinesse = isRed && Math.random() < cfg.aiFinesseChance * 0.65;
        const power = useFinesse ? 0.68 : 0.52 + Math.random() * 0.30;
        const kind: ShotKind = useFinesse
          ? 'finesse'
          : power >= FIRE_CHARGE_THRESHOLD
            ? 'power'
            : 'normal';
        this.performShot(p, power, kind, !isDemo);
        p.aiActionCooldown = isRed ? cfg.aiShotCooldown : 0.85;
      }
    } else if (teamHasBall) {
      // Intelligent overlapping attacking run shaped by Tactical Mentality!
      if (p.aiThinkTimer <= 0) {
        p.aiThinkTimer = isRed ? cfg.aiThinkInterval : 0.1;
        const tacOffset =
          !isRed && this.tactics === 'attack'
            ? 15.5
            : !isRed && this.tactics === 'defend'
              ? 4.5
              : 12.0;
        const wingZ = !isRed && this.ball.x > 4 ? (this.ball.z > 0 ? -6.2 : 6.2) : this.ball.z > 0 ? -9.0 : 9.0;
        p.aiTargetX = clamp(this.ball.x + attackDir * tacOffset, -FIELD.halfX + 6, FIELD.halfX - 5.5);
        p.aiTargetZ = wingZ;
      }
      const runSpd = !isRed && this.tactics === 'attack' ? 12.4 : 11.4;
      this.steerTowards(p, p.aiTargetX, p.aiTargetZ, runSpd * speedScale, dt);
    } else {
      // Organized Pressing + Passing-Lane Coverage (shaped by Tactical Mentality for Blue!)
      const mateDist = mate ? hypot2(this.ball.x - mate.x, this.ball.z - mate.z) : 9999;

      if (p.aiThinkTimer <= 0) {
        p.aiThinkTimer = isRed ? cfg.aiThinkInterval : 0.12;
        const isPrimary =
          distToBall < mateDist - 0.6 || (Math.abs(distToBall - mateDist) <= 0.6 && p.role === 'forward');
        if (isPrimary && (isRed || this.tactics !== 'defend' || this.ball.x < 4)) {
          p.aiTargetX = this.ball.x + this.ball.vx * 0.1;
          p.aiTargetZ = this.ball.z + this.ball.vz * 0.1;
        } else {
          // Cut off passing lane between ball and own goal
          const depthRatio = !isRed && this.tactics === 'defend' ? 0.36 : !isRed && this.tactics === 'attack' ? 0.68 : 0.54;
          p.aiTargetX = clamp(ownGoalX + (this.ball.x - ownGoalX) * depthRatio, -FIELD.halfX + 6.5, FIELD.halfX - 6.5);
          p.aiTargetZ = clamp(this.ball.z > 0 ? -7.0 : 7.0, -FIELD.halfZ + 3.5, FIELD.halfZ - 3.5);
        }
      }

      const chaseSpeed = distToBall <= mateDist + 0.4 ? 11.4 : 10.2;
      this.steerTowards(p, p.aiTargetX, p.aiTargetZ, chaseSpeed * speedScale, dt);

      // Tactical AI Sliding Tackle when closing in on opposing carrier
      if (
        isRed &&
        this.ball.ownerId &&
        this.ball.ownerId.startsWith('blue-') &&
        distToBall < 4.6 &&
        distToBall > 1.8 &&
        p.slideCooldown <= 0 &&
        p.stamina >= 35 &&
        Math.random() < cfg.aiTackleChance
      ) {
        const dx = this.ball.x - p.x;
        const dz = this.ball.z - p.z;
        const l = hypot2(dx, dz) || 1;
        this.performSlidingTackle(p, dx / l, dz / l);
      }
    }

    this.integratePlayer(p, dt);
  }

  private steerTowards(p: Player3D, tx: number, tz: number, maxSpeed: number, dt: number): void {
    const dx = tx - p.x;
    const dz = tz - p.z;
    const dist = hypot2(dx, dz);
    if (dist < 0.3) {
      p.vx *= 0.86;
      p.vz *= 0.86;
      return;
    }
    const nx = dx / dist;
    const nz = dz / dist;
    const spd = Math.min(maxSpeed, dist * 4.5);
    p.vx += (nx * spd - p.vx) * Math.min(1, dt * 9.5);
    p.vz += (nz * spd - p.vz) * Math.min(1, dt * 9.5);
    p.facingX = nx;
    p.facingZ = nz;
  }

  private integratePlayer(p: Player3D, dt: number): void {
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    const minX = p.role === 'gk' ? -FIELD.halfX + 0.35 : -FIELD.halfX + 0.55;
    const maxX = p.role === 'gk' ? FIELD.halfX - 0.35 : FIELD.halfX - 0.55;
    p.x = clamp(p.x, minX, maxX);
    p.z = clamp(p.z, -FIELD.halfZ + p.radius, FIELD.halfZ - p.radius);
  }

  private resolvePlayerCollisions(): void {
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i];
        const b = this.players[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = hypot2(dx, dz);
        const minDist = a.radius + b.radius + (a.slideTimer > 0 || b.slideTimer > 0 ? 0.45 : 0);
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = (minDist - dist) * 0.5;
          a.x = clamp(a.x - nx * overlap, -FIELD.halfX + 0.55, FIELD.halfX - 0.55);
          a.z = clamp(a.z - nz * overlap, -FIELD.halfZ + a.radius, FIELD.halfZ - a.radius);
          b.x = clamp(b.x + nx * overlap, -FIELD.halfX + 0.55, FIELD.halfX - 0.55);
          b.z = clamp(b.z + nz * overlap, -FIELD.halfZ + b.radius, FIELD.halfZ - b.radius);

          if (a.team !== b.team) {
            if (a.slideTimer > 0 && this.ball.ownerId === b.id) {
              this.stealBall(a, b, nx, nz, true);
            } else if (b.slideTimer > 0 && this.ball.ownerId === a.id) {
              this.stealBall(b, a, -nx, -nz, true);
            }
          }
        }
      }
    }
  }

  private stealBall(
    tackler: Player3D,
    victim: Player3D,
    nx: number,
    nz: number,
    isSlide: boolean
  ): void {
    // Smooth momentum transfer on tackle (no abrupt snap!)
    this.ball.ownerId = null;
    this.ball.lastKickerId = victim.id;
    this.ball.kickerGraceTimer = 0.42;
    this.ball.pickupCooldown = 0.14;
    this.ball.vx = tackler.facingX * (isSlide ? 8.5 : 5.5);
    this.ball.vz = tackler.facingZ * (isSlide ? 8.5 : 5.5);
    this.ball.vy = isSlide ? 1.8 : 0.8;
    this.ball.lastTouchTeam = tackler.team;
    this.ball.lastTouchPlayerName = tackler.name;

    victim.stunTimer = isSlide ? 0.58 : 0.4;
    victim.vx = nx * (isSlide ? 9.5 : 6.5);
    victim.vz = nz * (isSlide ? 9.5 : 6.5);

    this.shakeTrauma = Math.min(1, this.shakeTrauma + (isSlide ? 0.32 : 0.2));
    this.sound.playTackle();
    this.spawnBurst3D(this.ball.x, 0.35, this.ball.z, 0x22c55e, 10, 6.2);
    this.spawnBurst3D(this.ball.x, 0.5, this.ball.z, 0xfacc15, 6, 5.0);

    if (this.phase === 'playing') {
      if (tackler.team === 'blue') {
        this.stats.blueTackles += 1;
        this.triggerCallout(
          isSlide ? '슬라이딩 태클!' : '나이스 태클!',
          tackler.x,
          2.6,
          tackler.z,
          '#2563eb'
        );
      } else {
        this.stats.redTackles += 1;
      }
    }
  }

  // =========================================================================
  // PASSING (GROUND / THROUGH / LOB CROSS) & SHOOTING (POWER / FINESSE / CHIP)
  // =========================================================================

  private performPass(passer: Player3D, mode: 'ground' | 'through' | 'lob'): void {
    const teammates = this.players.filter((m) => m.team === passer.team && m.id !== passer.id);
    if (teammates.length === 0) return;

    const target = teammates.find((m) => m.role !== 'gk') ?? teammates[0];
    const attackDir = passer.team === 'blue' ? 1 : -1;

    let aimX = target.x + target.vx * 0.28;
    let aimZ = target.z + target.vz * 0.28;

    if (mode === 'through') {
      // Lead ball into open attacking space ahead of the teammate (never backward if player aims forward!)
      const forwardFloor =
        passer.facingX * attackDir > 0.25 ? passer.x + attackDir * 8.5 : target.x + attackDir * 6.5;
      const bestX =
        attackDir > 0
          ? Math.max(target.x + target.vx * 0.5 + 6.5, forwardFloor)
          : Math.min(target.x + target.vx * 0.5 - 6.5, forwardFloor);
      aimX = clamp(bestX, -FIELD.halfX + 4, FIELD.halfX - 4);
      aimZ = clamp(target.z * 0.65 + passer.z * 0.35 + passer.facingZ * 3.5, -FIELD.halfZ + 3, FIELD.halfZ - 3);
    } else if (mode === 'lob') {
      aimX = clamp(target.x + target.vx * 0.45 + attackDir * 5.0, -FIELD.halfX + 4, FIELD.halfX - 4);
    }

    const dx = aimX - passer.x;
    const dz = aimZ - passer.z;
    const dist = hypot2(dx, dz) || 1;
    const nx = dx / dist;
    const nz = dz / dist;

    const speed =
      mode === 'lob'
        ? clamp(dist * 1.15, 14.5, 22.0)
        : mode === 'through'
          ? clamp(dist * 1.48, 17.5, 25.5)
          : clamp(dist * 1.4, 15.5, 23.0);

    // Push ball slightly out ahead of kicker + set strict Kick Grace Period (0.38s)!
    this.ball.ownerId = null;
    this.ball.lastKickerId = passer.id;
    this.ball.kickerGraceTimer = 0.38;
    this.ball.pickupCooldown = 0.2;
    this.ball.x = passer.x + nx * (passer.radius + BALL_RADIUS + 0.35);
    this.ball.z = passer.z + nz * (passer.radius + BALL_RADIUS + 0.35);
    this.ball.vx = nx * speed;
    this.ball.vz = nz * speed;
    this.ball.vy = mode === 'lob' ? 11.2 : mode === 'through' ? 2.4 : 1.6;
    this.ball.spinY = 0;
    this.ball.fireTimer = 0;
    this.ball.curveTimer = 0;
    this.ball.lastTouchTeam = passer.team;
    this.ball.lastTouchPlayerName = passer.name;
    this.ball.lastShotKind = 'normal';

    passer.kickAnimTimer = 0.24;
    passer.facingX = nx;
    passer.facingZ = nz;

    if (passer.team === 'blue' && target.role !== 'gk' && this.phase === 'playing') {
      this.activeBlueId = target.id;
      if (mode === 'through') {
        this.triggerCallout('스루 패스!', passer.x, 4.5, passer.z, '#0ea5e9');
      } else if (mode === 'lob') {
        this.triggerCallout('로빙 크로스!', passer.x, 4.5, passer.z, '#10b981');
      }
    }

    this.sound.playPass();
    this.spawnBurst3D(this.ball.x, 0.4, this.ball.z, 0xffffff, 7, 4.2);
  }

  private computeAssistedShotDir(shooter: Player3D): { dx: number; dz: number; assisted: boolean } {
    let dx = shooter.facingX;
    let dz = shooter.facingZ;
    const goalX = shooter.team === 'blue' ? FIELD.halfX : -FIELD.halfX;
    const toCenterX = goalX - shooter.x;
    const toCenterZ = 0 - shooter.z;
    const toCenterLen = hypot2(toCenterX, toCenterZ) || 1;
    const toCenterNx = toCenterX / toCenterLen;
    const toCenterNz = toCenterZ / toCenterLen;

    const dot = clamp(dx * toCenterNx + dz * toCenterNz, -1, 1);
    const angleDiff = Math.acos(dot);
    const maxAssistAngle = (32 * Math.PI) / 180;

    if (shooter.team === 'blue' && angleDiff <= maxAssistAngle) {
      const enemyGk = this.players.find((p) => p.team === 'red' && p.role === 'gk');
      const gkZ = enemyGk ? enemyGk.z : 0;
      const safeCorner = FIELD.goalHalfZ - 1.0;

      const rawProjectedZ = shooter.z + (dz / Math.max(0.25, dx)) * (goalX - shooter.x);
      let targetZ = clamp(rawProjectedZ, -safeCorner, safeCorner);
      if (Math.abs(targetZ - gkZ) < 1.55) {
        targetZ = gkZ >= 0 ? -safeCorner * 0.8 : safeCorner * 0.8;
      }

      const aimX = goalX - shooter.x;
      const aimZ = targetZ - shooter.z;
      const aimLen = hypot2(aimX, aimZ) || 1;
      const assistWeight = 0.72 * (1 - (angleDiff / maxAssistAngle) * 0.45);
      dx = dx * (1 - assistWeight) + (aimX / aimLen) * assistWeight;
      dz = dz * (1 - assistWeight) + (aimZ / aimLen) * assistWeight;
      const norm = hypot2(dx, dz) || 1;
      return { dx: dx / norm, dz: dz / norm, assisted: true };
    }

    return { dx, dz, assisted: false };
  }

  private performShot(
    shooter: Player3D,
    power: number,
    kind: ShotKind,
    countStats: boolean
  ): void {
    const { dx: rawDx, dz: rawDz } = this.computeAssistedShotDir(shooter);
    let dx = rawDx;
    let dz = rawDz;

    const isTimed = kind === 'timed';
    const isFire = kind === 'power' || isTimed;
    const isFinesse = kind === 'finesse';
    const isChip = kind === 'chip';

    let speed = isTimed ? 37.8 : isFire ? 34.5 : isFinesse ? 27.5 : isChip ? 19.0 : 21.5 + power * 9.5;
    let vy = isChip ? 13.8 : isTimed ? 5.6 : isFire ? 5.2 : isFinesse ? 5.6 : 4.2 + power * 3.8;
    let spinY = 0;

    // Finesse / Curve Shot: distance-calibrated Magnus curl so both close & long-range curls bend cleanly on target!
    if (isFinesse) {
      const goalX = shooter.team === 'blue' ? FIELD.halfX : -FIELD.halfX;
      const distToGoal = hypot2(goalX - shooter.x, 0 - shooter.z);
      const rangeScale = clamp(1 - (distToGoal - 18) / 38, 0.48, 1.0);
      const curveSign = shooter.z >= 0 ? -1 : 1;
      const preAngle = -curveSign * 0.19 * rangeScale * (shooter.team === 'blue' ? 1 : -1);
      const cosA = Math.cos(preAngle);
      const sinA = Math.sin(preAngle);
      dx = rawDx * cosA - rawDz * sinA;
      dz = rawDx * sinA + rawDz * cosA;
      spinY = curveSign * 12.2 * rangeScale * (shooter.team === 'blue' ? 1 : -1);
    }

    // Strict Kick Grace Period (0.38s) + initial ball clearance so ball NEVER snaps back!
    this.ball.ownerId = null;
    this.ball.lastKickerId = shooter.id;
    this.ball.kickerGraceTimer = 0.38;
    this.ball.pickupCooldown = 0.22;
    this.ball.x = shooter.x + dx * (shooter.radius + BALL_RADIUS + 0.42);
    this.ball.z = shooter.z + dz * (shooter.radius + BALL_RADIUS + 0.42);
    this.ball.vx = dx * speed;
    this.ball.vz = dz * speed;
    this.ball.vy = vy;
    this.ball.spinY = spinY;
    this.ball.lastTouchTeam = shooter.team;
    this.ball.lastTouchPlayerName = shooter.name;
    this.ball.lastShotKind = kind;
    shooter.kickAnimTimer = 0.28;

    if (isTimed) {
      this.ball.fireTimer = 1.4;
      this.ball.curveTimer = 0;
      this.hitstopTimer = 0.068;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.55);
      this.spawnBurst3D(this.ball.x, this.ball.y + 0.2, this.ball.z, 0x10b981, 16, 10.5);
      this.spawnBurst3D(this.ball.x, this.ball.y + 0.2, this.ball.z, 0xfacc15, 18, 11.5);
      this.triggerCallout('퍼펙트 슛!', shooter.x, 4.7, shooter.z, '#10b981');
    } else if (isFire) {
      this.ball.fireTimer = 1.25;
      this.ball.curveTimer = 0;
      this.hitstopTimer = 0.055;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.46);
      this.spawnBurst3D(this.ball.x, this.ball.y + 0.2, this.ball.z, 0xf97316, 22, 10.5);
      this.spawnBurst3D(this.ball.x, this.ball.y + 0.2, this.ball.z, 0xfacc15, 10, 7.5);
      this.triggerCallout('파이어 슛!', shooter.x, 4.6, shooter.z, '#ea580c');
    } else if (isFinesse) {
      this.ball.fireTimer = 0;
      this.ball.curveTimer = 1.35;
      this.hitstopTimer = 0.032;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.26);
      this.spawnBurst3D(this.ball.x, this.ball.y + 0.2, this.ball.z, 0x38bdf8, 16, 7.8);
      this.triggerCallout('감아차기!', shooter.x, 4.6, shooter.z, '#0284c7');
    } else if (isChip) {
      this.ball.fireTimer = 0;
      this.ball.curveTimer = 0;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.16);
      this.spawnBurst3D(this.ball.x, this.ball.y + 0.2, this.ball.z, 0xa855f7, 14, 6.2);
      this.triggerCallout('칩 슛!', shooter.x, 4.6, shooter.z, '#7c3aed');
    } else {
      this.ball.fireTimer = 0;
      this.ball.curveTimer = 0;
      this.spawnBurst3D(this.ball.x, this.ball.y, this.ball.z, 0xffffff, 8, 5.5);
    }

    if (countStats && this.phase === 'playing') {
      const onTarget = this.isShotOnTarget(this.ball.x, this.ball.z, rawDx, rawDz, shooter.team);
      if (shooter.team === 'blue') {
        this.stats.blueShots += 1;
        if (onTarget) this.stats.blueOnTarget += 1;
        if (isFire || isFinesse) this.stats.bluePowerShots += 1;
      } else {
        this.stats.redShots += 1;
        if (onTarget) this.stats.redOnTarget += 1;
        if (isFire || isFinesse) this.stats.redPowerShots += 1;
      }
    }

    this.sound.playKick(power, isFire);
    if (isTimed) this.sound.playTimedFinish();
  }

  private isShotOnTarget(bx: number, bz: number, dx: number, dz: number, team: TeamId): boolean {
    const goalX = team === 'blue' ? FIELD.halfX : -FIELD.halfX;
    if ((team === 'blue' && dx <= 0.1) || (team === 'red' && dx >= -0.1)) return false;
    const t = (goalX - bx) / dx;
    const projZ = bz + dz * t;
    return Math.abs(projZ) <= FIELD.goalHalfZ + 0.7;
  }

  // =========================================================================
  // UNIFIED CCD GOAL DETECTION + BUG-FREE BALL MAGNETISM & MAGNUS PHYSICS
  // =========================================================================

  private checkGoalScored(
    prevX: number,
    prevY: number,
    prevZ: number,
    currX: number,
    currY: number,
    currZ: number,
    allowScoring: boolean
  ): boolean {
    if (this.goalScoredLock) return false;

    const validZ = FIELD.goalHalfZ - FIELD.postRadius * 0.35;
    const validY = FIELD.goalHeight - FIELD.postRadius * 0.35;

    const crossedLine = (goalLineX: number, dirSign: 1 | -1): boolean => {
      if (
        dirSign * currX >= Math.abs(goalLineX) + 0.04 &&
        Math.abs(currZ) <= validZ &&
        currY <= validY
      ) {
        return true;
      }
      if (dirSign * prevX <= Math.abs(goalLineX) && dirSign * currX > Math.abs(goalLineX)) {
        const denom = currX - prevX;
        if (Math.abs(denom) > 1e-5) {
          const t = (goalLineX - prevX) / denom;
          if (t >= 0 && t <= 1) {
            const crossY = prevY + (currY - prevY) * t;
            const crossZ = prevZ + (currZ - prevZ) * t;
            if (Math.abs(crossZ) <= validZ && crossY <= validY) {
              return true;
            }
          }
        }
      }
      return false;
    };

    const blueScored = crossedLine(FIELD.halfX, 1);
    const redScored = crossedLine(-FIELD.halfX, -1);

    if (!blueScored && !redScored) return false;

    if (allowScoring && this.phase === 'playing') {
      if (this.ball.ownerId) {
        this.ball.ownerId = null;
        this.ball.vx = blueScored ? Math.max(6.5, this.ball.vx) : Math.min(-6.5, this.ball.vx);
      }
      this.triggerGoal(blueScored ? 'blue' : 'red');
      return true;
    } else if (!allowScoring && this.phase === 'title') {
      this.resetFormation(Math.random() < 0.5 ? 'blue' : 'red');
      return true;
    }

    return false;
  }

  private updateBallPhysics(dt: number, allowScoring: boolean): void {
    this.ball.pickupCooldown = Math.max(0, this.ball.pickupCooldown - dt);
    this.ball.kickerGraceTimer = Math.max(0, this.ball.kickerGraceTimer - dt);
    this.ball.fireTimer = Math.max(0, this.ball.fireTimer - dt);
    this.ball.curveTimer = Math.max(0, this.ball.curveTimer - dt);

    // Owned Dribble + Unified Goal Check
    if (this.ball.ownerId) {
      const owner = this.players.find((p) => p.id === this.ball.ownerId);
      if (owner && owner.stunTimer <= 0 && owner.slideTimer <= 0) {
        const prevX = this.ball.x;
        const prevY = this.ball.y;
        const prevZ = this.ball.z;
        const off = owner.radius + this.ball.radius + 0.14;
        const tx = owner.x + owner.facingX * off;
        const tz = owner.z + owner.facingZ * off;
        const smoothFactor = 1 - Math.exp(-(owner.id === this.activeBlueId ? 18 : 14) * dt);
        this.ball.x += (tx - this.ball.x) * smoothFactor;
        this.ball.z += (tz - this.ball.z) * smoothFactor;
        this.ball.y += (BALL_RADIUS - this.ball.y) * (1 - Math.exp(-16 * dt));
        this.ball.vx = owner.vx;
        this.ball.vy = 0;
        this.ball.vz = owner.vz;
        this.ball.spinY = 0;

        this.checkGoalScored(prevX, prevY, prevZ, this.ball.x, this.ball.y, this.ball.z, allowScoring);
        return;
      } else {
        this.ball.ownerId = null;
      }
    }

    // Bug-Free Ball Magnetism: STRICT Kick Grace Period + Away-Velocity Guard (ZERO snap-back!)
    if (this.phase === 'playing' && this.ball.pickupCooldown <= 0 && this.ball.y < 1.55) {
      const active = this.players.find((p) => p.id === this.activeBlueId);
      const isImmuneKicker =
        active && active.id === this.ball.lastKickerId && this.ball.kickerGraceTimer > 0;

      if (active && !isImmuneKicker && active.stunTimer <= 0 && active.slideTimer <= 0) {
        const relX = this.ball.x - active.x;
        const relZ = this.ball.z - active.z;
        const spd = hypot2(this.ball.vx, this.ball.vz);
        // Away-velocity check: NEVER pull a ball flying away from the player!
        const awayDot = relX * this.ball.vx + relZ * this.ball.vz;
        const isMovingAway = awayDot > 0.25 && spd > 4.5;

        if (!isMovingAway) {
          const footX = active.x + active.facingX * 0.75;
          const footZ = active.z + active.facingZ * 0.75;
          const dx = footX - this.ball.x;
          const dz = footZ - this.ball.z;
          const dist = hypot2(dx, dz);
          const captureRadius = active.radius + this.ball.radius + 0.9;

          if (dist <= captureRadius && spd < 20.5) {
            this.ball.ownerId = active.id;
            this.ball.fireTimer = 0;
            this.ball.curveTimer = 0;
            this.ball.spinY = 0;
            this.ball.lastTouchTeam = 'blue';
            this.ball.lastTouchPlayerName = active.name;
            this.magnetRingTimer = 0.28;
            this.magnetRing.position.set(active.x, 0.05, active.z);
            return;
          } else if (dist < captureRadius + 1.1 && dist > 0.05 && spd < 16.0) {
            this.ball.vx += (dx / dist) * 14.5 * dt;
            this.ball.vz += (dz / dist) * 14.5 * dt;
          }
        }
      }
    }

    // Free 3D Flight + Magnus Curve Force + Bounce + CCD Goal Detection
    const subDt = dt / BALL_SUBSTEPS;
    for (let step = 0; step < BALL_SUBSTEPS; step++) {
      const prevX = this.ball.x;
      const prevY = this.ball.y;
      const prevZ = this.ball.z;

      // Magnus lateral curve force: F_magnus = spinY x vel
      if (Math.abs(this.ball.spinY) > 0.2) {
        const axMagnus = this.ball.spinY * this.ball.vz * MAGNUS_COEFF;
        const azMagnus = -this.ball.spinY * this.ball.vx * MAGNUS_COEFF;
        this.ball.vx += axMagnus * subDt;
        this.ball.vz += azMagnus * subDt;
        this.ball.spinY *= Math.pow(0.988, subDt * 60);
      }

      this.ball.vy += GRAVITY * subDt;
      this.ball.x += this.ball.vx * subDt;
      this.ball.y += this.ball.vy * subDt;
      this.ball.z += this.ball.vz * subDt;

      // Ground bounce & friction
      if (this.ball.y <= BALL_RADIUS) {
        this.ball.y = BALL_RADIUS;
        if (this.ball.vy < -2.4) {
          this.ball.vy = -this.ball.vy * 0.56;
          this.spawnBurst3D(this.ball.x, 0.08, this.ball.z, 0xe2f5e9, 4, 2.6);
        } else {
          this.ball.vy = 0;
        }
        const friction = Math.pow(0.981, subDt * 60);
        this.ball.vx *= friction;
        this.ball.vz *= friction;
      } else {
        const airDrag = Math.pow(0.994, subDt * 60);
        this.ball.vx *= airDrag;
        this.ball.vz *= airDrag;
      }

      if (hypot2(this.ball.vx, this.ball.vz) < 0.15 && this.ball.y <= BALL_RADIUS + 0.02) {
        this.ball.vx = 0;
        this.ball.vz = 0;
        this.ball.spinY = 0;
      }

      // 3D Vertical Goalposts & Crossbars
      if (this.ball.y <= FIELD.goalHeight + BALL_RADIUS) {
        this.collideVerticalPost(-FIELD.halfX, -FIELD.goalHalfZ);
        this.collideVerticalPost(-FIELD.halfX, FIELD.goalHalfZ);
        this.collideVerticalPost(FIELD.halfX, -FIELD.goalHalfZ);
        this.collideVerticalPost(FIELD.halfX, FIELD.goalHalfZ);
      }
      if (Math.abs(this.ball.z) <= FIELD.goalHalfZ + BALL_RADIUS) {
        this.collideCrossbar(-FIELD.halfX);
        this.collideCrossbar(FIELD.halfX);
      }

      // Unified CCD Goal Check BEFORE net/endline bounce!
      if (
        this.checkGoalScored(prevX, prevY, prevZ, this.ball.x, this.ball.y, this.ball.z, allowScoring)
      ) {
        return;
      }

      // Sidelines
      if (this.ball.z - BALL_RADIUS < -FIELD.halfZ) {
        this.ball.z = -FIELD.halfZ + BALL_RADIUS;
        this.ball.vz = Math.abs(this.ball.vz) * 0.74;
      } else if (this.ball.z + BALL_RADIUS > FIELD.halfZ) {
        this.ball.z = FIELD.halfZ - BALL_RADIUS;
        this.ball.vz = -Math.abs(this.ball.vz) * 0.74;
      }

      const inGoalMouth =
        Math.abs(this.ball.z) < FIELD.goalHalfZ - FIELD.postRadius * 0.2 &&
        this.ball.y < FIELD.goalHeight - FIELD.postRadius * 0.2;

      if (!inGoalMouth) {
        if (this.ball.x - BALL_RADIUS < -FIELD.halfX) {
          this.ball.x = -FIELD.halfX + BALL_RADIUS;
          this.ball.vx = Math.abs(this.ball.vx) * 0.74;
        } else if (this.ball.x + BALL_RADIUS > FIELD.halfX) {
          this.ball.x = FIELD.halfX - BALL_RADIUS;
          this.ball.vx = -Math.abs(this.ball.vx) * 0.74;
        }
      } else {
        const leftBack = -FIELD.halfX - FIELD.goalDepth + BALL_RADIUS;
        const rightBack = FIELD.halfX + FIELD.goalDepth - BALL_RADIUS;

        if (this.ball.x < leftBack) {
          this.ball.x = leftBack;
          this.disturbGoalNet(this.stadium.leftGoal, this.ball.y, this.ball.z, Math.abs(this.ball.vx) * 0.14);
          this.ball.vx = Math.abs(this.ball.vx) * 0.2;
          this.ball.vz *= 0.6;
        } else if (this.ball.x > rightBack) {
          this.ball.x = rightBack;
          this.disturbGoalNet(this.stadium.rightGoal, this.ball.y, this.ball.z, Math.abs(this.ball.vx) * 0.14);
          this.ball.vx = -Math.abs(this.ball.vx) * 0.2;
          this.ball.vz *= 0.6;
        }

        if (Math.abs(this.ball.x) > FIELD.halfX) {
          if (this.ball.z - BALL_RADIUS < -FIELD.goalHalfZ) {
            this.ball.z = -FIELD.goalHalfZ + BALL_RADIUS;
            this.ball.vz = Math.abs(this.ball.vz) * 0.35;
          } else if (this.ball.z + BALL_RADIUS > FIELD.goalHalfZ) {
            this.ball.z = FIELD.goalHalfZ - BALL_RADIUS;
            this.ball.vz = -Math.abs(this.ball.vz) * 0.35;
          }
          if (this.ball.y + BALL_RADIUS > FIELD.goalHeight) {
            this.ball.y = FIELD.goalHeight - BALL_RADIUS;
            this.ball.vy = -Math.abs(this.ball.vy) * 0.35;
          }
        }
      }

      this.applyCornerBevels();

      if (this.phase === 'playing' || this.phase === 'title') {
        this.collideBallWithPlayers();
      }
    }

    if (this.ball.fireTimer > 0 && hypot2(this.ball.vx, this.ball.vz) > 10 && Math.random() < 0.45) {
      this.spawnEmber3D(this.ball.x, this.ball.y, this.ball.z, 0xf97316);
    } else if (this.ball.curveTimer > 0 && hypot2(this.ball.vx, this.ball.vz) > 10 && Math.random() < 0.4) {
      this.spawnEmber3D(this.ball.x, this.ball.y, this.ball.z, 0x38bdf8);
    }
  }

  private collideVerticalPost(px: number, pz: number): void {
    const dx = this.ball.x - px;
    const dz = this.ball.z - pz;
    const dist = hypot2(dx, dz);
    const minDist = BALL_RADIUS + FIELD.postRadius;
    if (dist > 0 && dist < minDist) {
      const nx = dx / dist;
      const nz = dz / dist;
      this.ball.x = px + nx * minDist;
      this.ball.z = pz + nz * minDist;
      const vn = this.ball.vx * nx + this.ball.vz * nz;
      if (vn < 0) {
        this.ball.vx -= 1.86 * vn * nx;
        this.ball.vz -= 1.86 * vn * nz;
        const impact = Math.abs(vn);
        if (impact > 6) {
          this.sound.playPostHit(impact / 24);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.32);
          this.spawnBurst3D(px, this.ball.y, pz, 0xfacc15, 14, 7.5);
          if (this.phase === 'playing') {
            this.triggerCallout('골대 강타!', px, this.ball.y + 1.6, pz, '#d97706');
          }
        }
      }
    }
  }

  private collideCrossbar(px: number): void {
    const dx = this.ball.x - px;
    const dy = this.ball.y - FIELD.goalHeight;
    const dist = hypot2(dx, dy);
    const minDist = BALL_RADIUS + FIELD.postRadius;
    if (dist > 0 && dist < minDist) {
      const nx = dx / dist;
      const ny = dy / dist;
      this.ball.x = px + nx * minDist;
      this.ball.y = FIELD.goalHeight + ny * minDist;
      const vn = this.ball.vx * nx + this.ball.vy * ny;
      if (vn < 0) {
        this.ball.vx -= 1.85 * vn * nx;
        this.ball.vy -= 1.85 * vn * ny;
        if (Math.abs(vn) > 5) {
          this.sound.playPostHit(Math.abs(vn) / 22);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.32);
          this.spawnBurst3D(px, FIELD.goalHeight, this.ball.z, 0xfacc15, 14, 7.5);
          if (this.phase === 'playing') {
            this.triggerCallout('크로스바 강타!', px, FIELD.goalHeight + 1.2, this.ball.z, '#d97706');
          }
        }
      }
    }
  }

  private applyCornerBevels(): void {
    const b = FIELD.cornerBevel;
    const corners: Array<[number, number, number, number]> = [
      [-FIELD.halfX, -FIELD.halfZ, 1, 1],
      [FIELD.halfX, -FIELD.halfZ, -1, 1],
      [-FIELD.halfX, FIELD.halfZ, 1, -1],
      [FIELD.halfX, FIELD.halfZ, -1, -1],
    ];
    for (const [cx, cz, sx, sz] of corners) {
      const dx = (this.ball.x - cx) * sx;
      const dz = (this.ball.z - cz) * sz;
      if (dx >= 0 && dz >= 0 && dx + dz < b + BALL_RADIUS) {
        const push = b + BALL_RADIUS - (dx + dz);
        this.ball.x += sx * push * 0.55;
        this.ball.z += sz * push * 0.55;
        const spd = hypot2(this.ball.vx, this.ball.vz);
        this.ball.vx += sx * Math.max(1.8, spd * 0.25);
        this.ball.vz += sz * Math.max(1.8, spd * 0.25);
      }
    }
  }

  private collideBallWithPlayers(): void {
    if (this.ball.y > 2.35) return; // Chip shot / lob cross flies cleanly over heads!
    for (const p of this.players) {
      if (p.stunTimer > 0) continue;
      // Strict Kick Grace Period: kicker cannot re-capture their own shot/pass!
      if (p.id === this.ball.lastKickerId && this.ball.kickerGraceTimer > 0) continue;

      const dx = this.ball.x - p.x;
      const dz = this.ball.z - p.z;
      const dist = hypot2(dx, dz);
      // Diving goalkeeper gets extended lateral save reach (scaled by difficulty for opponent GK)
      const cfg = DIFFICULTY_CONFIGS[this.difficulty];
      const diveReachBonus =
        p.role === 'gk' && p.diveTimer > 0
          ? p.team === 'red'
            ? 0.45 + cfg.gkSpeedScale * 0.65
            : 1.05
          : 0;
      const slideBonus = p.slideTimer > 0 ? 0.55 : 0;
      const minDist = p.radius + BALL_RADIUS + diveReachBonus + slideBonus;

      if (dist < minDist) {
        const ballSpd = hypot2(this.ball.vx, this.ball.vz);
        // Goalkeeper Diving / Reflex Save!
        if (p.role === 'gk' && ballSpd > 13.5 && this.ball.lastTouchTeam !== p.team) {
          const nx = dist > 0 ? dx / dist : p.team === 'blue' ? 1 : -1;
          const nz = dist > 0 ? dz / dist : 0;
          this.ball.vx = nx * 14.5 + (Math.random() - 0.5) * 5.0;
          this.ball.vz = nz * 14.5 + (Math.random() - 0.5) * 6.0;
          this.ball.vy = 4.6;
          this.ball.spinY = 0;
          this.ball.fireTimer = 0;
          this.ball.curveTimer = 0;
          this.ball.lastKickerId = p.id;
          this.ball.kickerGraceTimer = 0.35;
          this.ball.pickupCooldown = 0.22;
          this.ball.lastTouchTeam = p.team;
          this.ball.lastTouchPlayerName = p.name;
          this.sound.playKick(0.6, false);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.28);
          this.spawnBurst3D(this.ball.x, this.ball.y, this.ball.z, 0x38bdf8, 14, 7.0);
          if (this.phase === 'playing') {
            this.triggerCallout(
              p.diveTimer > 0 ? '다이빙 선방!' : '슈퍼 세이브!',
              p.x,
              2.9,
              p.z,
              '#0284c7'
            );
          }
          return;
        }

        // Clean tackle deflection if sliding into loose ball
        if (p.slideTimer > 0) {
          this.ball.vx = p.facingX * 14;
          this.ball.vz = p.facingZ * 14;
          this.ball.vy = 2.0;
          this.ball.lastKickerId = p.id;
          this.ball.kickerGraceTimer = 0.35;
          this.ball.lastTouchTeam = p.team;
          this.ball.lastTouchPlayerName = p.name;
          this.sound.playTackle();
          return;
        }

        if (this.ball.pickupCooldown <= 0) {
          this.ball.ownerId = p.id;
          this.ball.fireTimer = 0;
          this.ball.curveTimer = 0;
          this.ball.spinY = 0;
          this.ball.lastTouchTeam = p.team;
          this.ball.lastTouchPlayerName = p.name;
          if (p.team === 'blue' && p.role !== 'gk' && this.phase === 'playing') {
            this.activeBlueId = p.id;
          }
          return;
        }
      }
    }
  }

  private triggerGoal(scoringTeam: TeamId): void {
    if (this.goalScoredLock) return;
    this.goalScoredLock = true;

    if (scoringTeam === 'blue') this.blueScore += 1;
    else this.redScore += 1;

    const scorerPlayer =
      this.players.find(
        (p) => p.team === scoringTeam && p.name === this.ball.lastTouchPlayerName
      ) ?? this.players.find((p) => p.team === scoringTeam && p.role === 'forward');

    this.phase = 'goal';
    this.goalTimer = 2.45;
    this.timeScale = 0.26;
    this.shakeTrauma = 0.85;
    this.crowdCheerTimer = 2.6;
    this.calloutData = null;

    this.goalBanner = {
      team: scoringTeam,
      teamName: scoringTeam === 'blue' ? this.roster.blueTeamName : this.roster.redTeamName,
      scorerName: scorerPlayer ? scorerPlayer.name : scoringTeam === 'blue' ? '손흥민' : '홀란드',
      scorerNumber: scorerPlayer ? scorerPlayer.number : 9,
      shotKind: this.ball.lastShotKind,
      isGoldenGoal: this.isOvertime,
    };

    const netRig = scoringTeam === 'blue' ? this.stadium.rightGoal : this.stadium.leftGoal;
    this.disturbGoalNet(netRig, this.ball.y, this.ball.z, 4.6);
    this.hitstopTimer = 0.095;
    this.shakeTrauma = 0.85;

    const gx = scoringTeam === 'blue' ? FIELD.halfX - 3.4 : -FIELD.halfX + 3.4;
    this.spawnBurst3D(gx, Math.max(1.8, this.ball.y + 0.6), this.ball.z, scoringTeam === 'blue' ? 0x38bdf8 : 0xf97316, 12, 10.5);
    this.spawnConfetti3D(gx, 4.6, this.ball.z, 48);
    this.spawnConfetti3D(0, 7.5, -4, 38);
    this.sound.playGoalCheer(scoringTeam === 'blue');
    this.syncJumbotrons('골인! 득점!');
    this.emitHud();
  }

  private finishMatch(): void {
    this.sound.stopCrowdBed();
    this.phase = 'finished';
    this.timeScale = 1;
    this.winner = this.blueScore >= this.redScore ? 'blue' : 'red';
    this.sound.playWhistle('fulltime');
    if (this.winner === 'blue') {
      this.crowdCheerTimer = 4.0;
      this.spawnConfetti3D(0, 7.5, 0, 80);
    }
    this.emitHud();
  }

  // =========================================================================
  // 3D NET DEFORMATION & PARTICLES
  // =========================================================================

  private disturbGoalNet(net: GoalNetRig, hitY: number, hitZ: number, impulse: number): void {
    const pos = net.backGeometry.attributes.position as THREE.BufferAttribute;
    const localY = hitY - FIELD.goalHeight / 2;
    for (let i = 0; i < pos.count; i++) {
      const vx = net.basePositions[i * 3];
      const vy = net.basePositions[i * 3 + 1];
      if (Math.abs(vx) >= FIELD.goalHalfZ - 0.1 || Math.abs(vy) >= FIELD.goalHeight / 2 - 0.1) {
        continue;
      }
      const d = hypot2(Math.abs(vx) - Math.abs(hitZ), vy - localY);
      const influence = Math.max(0, 1 - d / 4.8);
      net.velocities[i * 3 + 2] -= impulse * influence * 7.8;
    }
  }

  private updateGoalNet(net: GoalNetRig, dt: number): void {
    const pos = net.backGeometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    let dirty = false;
    for (let i = 0; i < pos.count; i++) {
      const idx = i * 3 + 2;
      const disp = arr[idx] - net.basePositions[idx];
      const vel = net.velocities[idx];
      if (Math.abs(disp) > 0.001 || Math.abs(vel) > 0.001) {
        const accel = -disp * 135;
        net.velocities[idx] = (vel + accel * dt) * Math.pow(0.86, dt * 60);
        arr[idx] += net.velocities[idx] * dt;
        dirty = true;
      }
    }
    if (dirty) pos.needsUpdate = true;
  }

  private spawnBurst3D(x: number, y: number, z: number, color: number, count: number, maxSpd: number): void {
    const capped = Math.min(count, 12);
    let sharedMat = this.burstMatPool.get(color);
    if (!sharedMat) {
      sharedMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
      this.burstMatPool.set(color, sharedMat);
    }
    for (let i = 0; i < capped; i++) {
      const mesh = new THREE.Mesh(this.particleGeoSphere, sharedMat);
      mesh.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * maxSpd;
      const sc = 0.85 + Math.random() * 0.95;
      mesh.scale.setScalar(sc);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 1.5 + Math.random() * 4.5,
        vz: Math.sin(a) * spd,
        rotVx: 0,
        rotVy: 0,
        gravity: -16,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.22,
        baseScale: sc,
        sharedMat: true,
      });
    }
  }

  private spawnEmber3D(x: number, y: number, z: number, tint: number): void {
    if (this.particles.length >= 85) return;
    const color = Math.random() < 0.5 ? tint : 0xfacc15;
    const mesh = new THREE.Mesh(
      this.particleGeoSphere,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
    );
    mesh.position.set(x + (Math.random() - 0.5) * 0.35, y, z + (Math.random() - 0.5) * 0.35);
    const sc = 0.85 + Math.random() * 0.7;
    mesh.scale.setScalar(sc);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vx: -this.ball.vx * 0.08 + (Math.random() - 0.5) * 2,
      vy: 1.4 + Math.random() * 2.4,
      vz: -this.ball.vz * 0.08 + (Math.random() - 0.5) * 2,
      rotVx: 0,
      rotVy: 0,
      gravity: 1.5,
      life: 0,
      maxLife: 0.26 + Math.random() * 0.14,
      baseScale: sc,
    });
  }

  private spawnConfetti3D(x: number, y: number, z: number, count: number): void {
    const palette = [0x2563eb, 0xf43f5e, 0xfacc15, 0x22c55e, 0x38bdf8, 0xa855f7];
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(
        this.particleGeoBox,
        new THREE.MeshBasicMaterial({
          color: palette[i % palette.length],
          transparent: true,
          opacity: 1,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(x + (Math.random() - 0.5) * 2.5, y, z + (Math.random() - 0.5) * 2.5);
      const a = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 10.5;
      const sc = 1.05 + Math.random() * 0.8;
      mesh.scale.setScalar(sc);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 5.0 + Math.random() * 8.0,
        vz: Math.sin(a) * spd,
        rotVx: (Math.random() - 0.5) * 14,
        rotVy: (Math.random() - 0.5) * 14,
        gravity: -11,
        life: 0,
        maxLife: 1.35 + Math.random() * 0.9,
        baseScale: sc,
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.scene.remove(pt.mesh);
        if (!pt.sharedMat) (pt.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy += pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += pt.rotVx * dt;
      pt.mesh.rotation.y += pt.rotVy * dt;
      const ratio = 1 - pt.life / pt.maxLife;
      if (!pt.sharedMat) {
        (pt.mesh.material as THREE.MeshBasicMaterial).opacity = ratio;
        pt.mesh.scale.setScalar(pt.baseScale * (0.4 + 0.6 * ratio));
      } else {
        pt.mesh.scale.setScalar(Math.max(0.05, pt.baseScale * ratio));
      }
    }
  }

  private clearParticles(): void {
    for (const pt of this.particles) {
      this.scene.remove(pt.mesh);
      if (!pt.sharedMat) (pt.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];
    this.trailHistory = [];
    this.trailRibbonMat.opacity = 0;
    for (const tr of this.trailMeshes) {
      this.scene.remove(tr.mesh);
      (tr.mesh.material as THREE.Material).dispose();
    }
    this.trailMeshes = [];
  }

  private triggerCallout(text: string, wx: number, wy: number, wz: number, color: string): void {
    this.calloutIdSeq += 1;
    this.calloutWorld.set(wx, wy, wz);
    this.calloutData = { id: this.calloutIdSeq, text, color, life: 0.95 };
    this.emitHud();
  }

  // =========================================================================
  // 3D VISUAL SYNC (7.2-HEAD LIMB KINEMATICS, SLIDE, GK DIVE & TELE CAMERA)
  // =========================================================================

  private syncVisuals(dt: number): void {
    for (const p of this.players) {
      p.rig.root.position.set(p.x, 0, p.z);

      const isCelebrating =
        this.phase === 'goal' && this.goalBanner !== null && p.team === this.goalBanner.team;

      const targetYaw = isCelebrating
        ? Math.atan2(this.camera.position.x - p.x, this.camera.position.z - p.z)
        : Math.atan2(p.facingX, p.facingZ);
      let diff = targetYaw - p.rig.bodyPivot.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.rig.bodyPivot.rotation.y += diff * Math.min(1, dt * 14);

      if (isCelebrating) {
        const hop = Math.abs(Math.sin(this.elapsedVisual * 9 + p.number)) * 0.55;
        p.rig.bodyPivot.position.y = hop;
        p.rig.bodyPivot.rotation.x = -0.06;
        p.rig.bodyPivot.rotation.z = 0;
        p.rig.torsoGroup.rotation.y = 0;
        p.rig.leftArm.rotation.x = -2.65 + Math.sin(this.elapsedVisual * 14) * 0.25;
        p.rig.rightArm.rotation.x = -2.65 - Math.sin(this.elapsedVisual * 14) * 0.25;
        p.rig.leftElbow.rotation.x = -0.25;
        p.rig.rightElbow.rotation.x = -0.25;
        p.rig.leftLeg.rotation.x = -hop * 0.4;
        p.rig.rightLeg.rotation.x = hop * 0.4;
        p.rig.leftKnee.rotation.x = hop * 0.5;
        p.rig.rightKnee.rotation.x = hop * 0.5;
      } else if (p.diveTimer > 0) {
        // Articulated Athletic 3D Goalkeeper Diving Save Pose (tucked knees + outstretched gloves)!
        const dp = Math.sin((p.diveTimer / 0.5) * Math.PI);
        p.rig.bodyPivot.position.y = 0.48 * dp + 0.24;
        p.rig.bodyPivot.rotation.z = p.diveDir * 1.32 * dp;
        p.rig.bodyPivot.rotation.x = 0.14 * dp;
        p.rig.torsoGroup.rotation.y = p.diveDir * 0.22 * dp;
        p.rig.leftArm.rotation.x = -2.85;
        p.rig.rightArm.rotation.x = -2.75;
        p.rig.leftElbow.rotation.x = -0.22;
        p.rig.rightElbow.rotation.x = -0.18;
        p.rig.leftLeg.rotation.x = 0.35;
        p.rig.rightLeg.rotation.x = -0.28;
        p.rig.leftKnee.rotation.x = 0.72;
        p.rig.rightKnee.rotation.x = 0.42;
      } else if (p.slideTimer > 0) {
        // Authentic 3D Horizontal Sliding Tackle Lunge!
        p.rig.bodyPivot.position.y = -0.52;
        p.rig.bodyPivot.rotation.x = -1.05;
        p.rig.bodyPivot.rotation.z = 0.18;
        p.rig.rightLeg.rotation.x = -1.35; // leading extended tackle leg
        p.rig.rightKnee.rotation.x = 0.1;
        p.rig.leftLeg.rotation.x = -0.45; // tucked trailing leg
        p.rig.leftKnee.rotation.x = 1.45;
        p.rig.leftArm.rotation.x = -0.8;
        p.rig.rightArm.rotation.x = 0.6;
        p.rig.leftElbow.rotation.x = -0.4;
        p.rig.rightElbow.rotation.x = -0.4;
      } else if (p.skillTimer > 0) {
        // 360-degree Athletic Skill Move Roulette Spin!
        const sp = 1 - p.skillTimer / 0.28;
        p.rig.bodyPivot.position.y = Math.sin(sp * Math.PI) * 0.28;
        p.rig.bodyPivot.rotation.y = sp * Math.PI * 2;
        p.rig.bodyPivot.rotation.x = 0.18;
        p.rig.leftArm.rotation.x = -0.9;
        p.rig.rightArm.rotation.x = -0.9;
      } else {
        p.rig.bodyPivot.rotation.y = 0;
        const spd = hypot2(p.vx, p.vz);
        const swingAmp = clamp(spd / 10.5, 0, 1) * 0.85;
        const swing = Math.sin(p.stridePhase) * swingAmp;

        if (spd > 0.6) {
          p.rig.leftLeg.rotation.x = swing;
          p.rig.rightLeg.rotation.x = -swing;
          p.rig.leftKnee.rotation.x = Math.max(0, -swing) * 1.05;
          p.rig.rightKnee.rotation.x = Math.max(0, swing) * 1.05;
          p.rig.leftArm.rotation.x = -swing * 0.9;
          p.rig.rightArm.rotation.x = swing * 0.9;
          p.rig.leftElbow.rotation.x = -0.65 - Math.max(0, -swing) * 0.45;
          p.rig.rightElbow.rotation.x = -0.65 - Math.max(0, swing) * 0.45;
          p.rig.torsoGroup.rotation.y = swing * 0.16;
          p.rig.bodyPivot.position.y = Math.abs(Math.sin(p.stridePhase)) * 0.14;
        } else {
          const breathe = Math.sin(this.elapsedVisual * 3.4 + p.number) * 0.025;
          p.rig.leftLeg.rotation.x = -0.1;
          p.rig.rightLeg.rotation.x = 0.08;
          p.rig.leftKnee.rotation.x = 0.16;
          p.rig.rightKnee.rotation.x = 0.14;
          p.rig.leftArm.rotation.x = 0.1 + breathe;
          p.rig.rightArm.rotation.x = -0.1 - breathe;
          p.rig.leftElbow.rotation.x = -0.25;
          p.rig.rightElbow.rotation.x = -0.25;
          p.rig.torsoGroup.rotation.y = 0;
          p.rig.bodyPivot.position.y = breathe * 0.7;
        }

        // Turn banking
        const yawDelta = p.rig.bodyPivot.rotation.y - p.prevYaw;
        p.prevYaw = p.rig.bodyPivot.rotation.y;
        const targetBank = clamp(-yawDelta * 2.2, -0.22, 0.22);
        p.bankAngle += (targetBank - p.bankAngle) * Math.min(1, dt * 10);
        p.rig.bodyPivot.rotation.z = p.bankAngle;

        // Articulated 2-stage Windup -> Torso Twist -> Power Strike Follow-Through!
        if (p.kickAnimTimer > 0) {
          const progress = 1 - p.kickAnimTimer / 0.28;
          if (progress < 0.28) {
            const w = progress / 0.28;
            p.rig.rightLeg.rotation.x = w * 1.05;
            p.rig.rightKnee.rotation.x = w * 1.2;
            p.rig.torsoGroup.rotation.y = -w * 0.42;
            p.rig.leftArm.rotation.x = -w * 0.7;
            p.rig.bodyPivot.rotation.x = w * 0.14;
          } else {
            const s = Math.sin(((progress - 0.28) / 0.72) * Math.PI);
            p.rig.rightLeg.rotation.x = -s * 1.38;
            p.rig.rightKnee.rotation.x = (1 - s) * 0.32;
            p.rig.torsoGroup.rotation.y = s * 0.48;
            p.rig.leftArm.rotation.x = s * 0.85;
            p.rig.rightArm.rotation.x = -s * 0.65;
            p.rig.bodyPivot.rotation.x = -s * 0.18;
          }
        } else {
          p.rig.bodyPivot.rotation.x = clamp(spd / 22, 0, 0.22);
        }
      }

      p.rig.stunGroup.visible = p.stunTimer > 0;
      if (p.stunTimer > 0) p.rig.stunGroup.rotation.y = this.elapsedVisual * 8;
    }

    // 2. Sync 3D Ball, Rolling Spin, Height-Aware Shadow & Aura
    this.ballMesh.position.set(this.ball.x, this.ball.y, this.ball.z);
    const rollDist = hypot2(this.ball.vx, this.ball.vz) * dt;
    if (rollDist > 0.002) {
      const axis = this.tmpVec.set(this.ball.vz, 0, -this.ball.vx).normalize();
      this.ballMesh.rotateOnWorldAxis(axis, rollDist / BALL_RADIUS);
    }
    if (Math.abs(this.ball.spinY) > 0.2) {
      this.ballMesh.rotation.y += this.ball.spinY * dt;
    }

    const heightRatio = clamp((this.ball.y - BALL_RADIUS) / 5.5, 0, 1);
    this.ballShadow.position.set(this.ball.x, 0.03, this.ball.z);
    this.ballShadow.scale.setScalar(1 - heightRatio * 0.45);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = 0.34 * (1 - heightRatio * 0.55);

    if (this.ball.fireTimer > 0 || this.ball.curveTimer > 0) {
      this.ballFireAura.visible = true;
      this.ballFireAura.position.copy(this.ballMesh.position);
      const pulse = 1 + Math.sin(this.elapsedVisual * 26) * 0.16;
      this.ballFireAura.scale.setScalar(pulse);
      (this.ballFireAura.material as THREE.MeshBasicMaterial).color.setHex(
        this.ball.fireTimer > 0 ? 0xf97316 : 0x38bdf8
      );
      (this.ballFireAura.material as THREE.MeshBasicMaterial).opacity = 0.4;
    } else {
      this.ballFireAura.visible = false;
    }

    // Smooth Continuous Tapered 3D Ribbon Ball Trail (zero discrete spheres/dots!)
    const ballSpd = hypot2(this.ball.vx, this.ball.vz);
    const isSpecialFlight =
      this.ball.fireTimer > 0 ||
      this.ball.curveTimer > 0 ||
      (this.ball.lastShotKind === 'chip' && this.ball.y > 1.1);

    if (ballSpd > 8.5 && this.ball.ownerId === null) {
      this.trailHistory.unshift({ x: this.ball.x, y: this.ball.y, z: this.ball.z });
      if (this.trailHistory.length > TRAIL_SAMPLES) this.trailHistory.pop();
    } else if (this.trailHistory.length > 0) {
      this.trailHistory.pop();
    }

    if (this.trailHistory.length >= 2) {
      const posAttr = this.trailRibbonGeo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const maxWidth = this.ball.fireTimer > 0 ? 0.34 : this.ball.curveTimer > 0 ? 0.28 : 0.20;
      const n = this.trailHistory.length;

      for (let i = 0; i < TRAIL_SAMPLES; i++) {
        const pt = this.trailHistory[Math.min(i, n - 1)];
        const prev = this.trailHistory[Math.max(0, Math.min(i - 1, n - 1))];
        const next = this.trailHistory[Math.min(i + 1, n - 1)];
        let tx = next.x - prev.x;
        let tz = next.z - prev.z;
        const tLen = hypot2(tx, tz) || 1;
        // Perpendicular horizontal ribbon normal
        const px = -tz / tLen;
        const pz = tx / tLen;
        const taper = Math.max(0, 1 - i / (n - 1));
        const halfW = maxWidth * taper * taper;

        const base = i * 6;
        arr[base] = pt.x + px * halfW;
        arr[base + 1] = pt.y;
        arr[base + 2] = pt.z + pz * halfW;
        arr[base + 3] = pt.x - px * halfW;
        arr[base + 4] = pt.y;
        arr[base + 5] = pt.z - pz * halfW;
      }
      posAttr.needsUpdate = true;

      const trailHex =
        this.ball.fireTimer > 0
          ? 0xf97316
          : this.ball.curveTimer > 0
            ? 0x38bdf8
            : isSpecialFlight
              ? 0xa855f7
              : 0xe2e8f0;
      this.trailRibbonMat.color.setHex(trailHex);
      this.trailRibbonMat.opacity = isSpecialFlight ? 0.62 : 0.28;
      this.trailRibbonMesh.visible = true;
    } else {
      this.trailRibbonMesh.visible = false;
    }

    // 3. Kickoff & Magnetism Rings
    if (this.phase === 'kickoff') {
      const kp = 1 - clamp(this.kickoffTimer / 0.85, 0, 1);
      this.kickoffRing.visible = true;
      this.kickoffRing.scale.setScalar(1 + kp * 3.8);
      (this.kickoffRing.material as THREE.MeshBasicMaterial).opacity = (1 - kp) * 0.85;
    } else {
      this.kickoffRing.visible = false;
    }

    if (this.magnetRingTimer > 0) {
      this.magnetRingTimer = Math.max(0, this.magnetRingTimer - dt);
      const mp = 1 - this.magnetRingTimer / 0.28;
      this.magnetRing.visible = true;
      this.magnetRing.scale.setScalar(1.9 - mp * 0.85);
      (this.magnetRing.material as THREE.MeshBasicMaterial).opacity = (1 - mp) * 0.7;
    } else {
      this.magnetRing.visible = false;
    }

    // 4. Diegetic 3D Floor UI
    const active = this.players.find((p) => p.id === this.getLocalActiveId());
    if (active && this.phase !== 'title' && this.phase !== 'finished') {
      this.diegeticGroup.visible = true;
      this.diegeticGroup.position.set(active.x, 0, active.z);

      const pulse = 1 + Math.sin(this.elapsedVisual * 6) * 0.04;
      this.activeHaloMesh.scale.setScalar(pulse);
      this.overheadMarker.position.y = 2.6 + Math.sin(this.elapsedVisual * 7) * 0.14;

      const stamBucket = Math.round(active.stamina / 4);
      if (stamBucket !== this.lastStaminaBucket) {
        this.lastStaminaBucket = stamBucket;
        const theta = Math.max(0.05, (active.stamina / 100) * Math.PI * 2);
        this.staminaArcMesh.geometry.dispose();
        this.staminaArcMesh.geometry = new THREE.RingGeometry(1.2, 1.36, 28, 1, 0, theta);
        (this.staminaArcMesh.material as THREE.MeshBasicMaterial).color.setHex(
          active.stamina < 30 ? 0xfb7185 : 0x34d399
        );
      }

      if (this.chargeRatio > 0.04) {
        this.staminaArcMesh.visible = false;
        this.chargeArcMesh.visible = true;
        this.aimArrowGroup.visible = true;
        const isFireReady = this.chargeRatio >= FIRE_CHARGE_THRESHOLD && this.chargeShotKind === 'normal';
        const isFinesse = this.chargeShotKind === 'finesse';
        const ringHex = isFinesse ? 0x38bdf8 : isFireReady ? 0xf97316 : 0xfacc15;
        const chargeBucket = Math.round(this.chargeRatio * 24);
        if (chargeBucket !== this.lastChargeBucket) {
          this.lastChargeBucket = chargeBucket;
          const theta = Math.max(0.1, this.chargeRatio * Math.PI * 2);
          this.chargeArcMesh.geometry.dispose();
          this.chargeArcMesh.geometry = new THREE.RingGeometry(1.22, 1.56, 28, 1, 0, theta);
        }
        const firePulse = isFireReady || isFinesse ? 1 + Math.sin(this.elapsedVisual * 24) * 0.12 : 1;
        this.chargeArcMesh.scale.setScalar(firePulse);
        (this.chargeArcMesh.material as THREE.MeshBasicMaterial).color.setHex(ringHex);

        const { dx: aimDx, dz: aimDz } = this.computeAssistedShotDir(active);
        this.aimArrowGroup.rotation.y = Math.atan2(aimDx, aimDz);
        this.aimArrowGroup.scale.set(firePulse, 1, (0.75 + this.chargeRatio * 0.65) * firePulse);
        ((this.aimArrowGroup.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(
          isFinesse ? 0xbae6fd : isFireReady ? 0xfef08a : 0xffffff
        );
        ((this.aimArrowGroup.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(ringHex);
      } else {
        this.staminaArcMesh.visible = true;
        this.chargeArcMesh.visible = false;
        this.aimArrowGroup.visible = false;
      }
    } else {
      this.diegeticGroup.visible = false;
    }

    // 5. Animated Crowd, Flags & Clouds
    const cheerAmp = this.crowdCheerTimer > 0 ? 0.5 : 0.04;
    const cheerFreq = this.crowdCheerTimer > 0 ? 11 : 2.5;
    for (const c of this.stadium.crowdMeshes) {
      c.mesh.position.y = c.baseY + Math.abs(Math.sin(this.elapsedVisual * cheerFreq + c.phase)) * cheerAmp;
    }
    for (const f of this.stadium.flagMeshes) {
      f.mesh.rotation.y = Math.sin(this.elapsedVisual * 4.5 + f.phase) * 0.32;
    }
    for (const cl of this.stadium.cloudMeshes) {
      cl.mesh.position.x = cl.baseX + Math.sin(this.elapsedVisual * cl.speed * 0.4) * 4.5;
    }

    // 6. High Tele-Broadcast Camera
    this.updateCamera(dt, active);
  }

  private updateCamera(dt: number, active: Player3D | undefined): void {
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (this.phase === 'title') {
      // Hero low-angle showcase of the 1.5x expanded international stadium + blue sky & clouds!
      const orbitA = Math.sin(this.elapsedVisual * 0.2) * 0.26;
      desiredPos.set(Math.sin(orbitA) * 44, 17.5, Math.cos(orbitA) * 52);
      desiredLook.set(this.ball.x * 0.12, 4.2, -3.5);
    } else if (this.phase === 'goal') {
      // Midpoint celebration zoom framing BOTH bulging 3D net AND celebrating scorer!
      const gx = this.ball.x > 0 ? FIELD.halfX - 2.5 : -FIELD.halfX + 2.5;
      const scorer = this.players.find(
        (p) => this.goalBanner && p.team === this.goalBanner.team && p.name === this.goalBanner.scorerName
      );
      const midX = scorer ? gx * 0.55 + scorer.x * 0.45 : gx * 0.8;
      const midZ = scorer ? this.ball.z * 0.4 + scorer.z * 0.6 : this.ball.z * 0.45;
      desiredPos.set(midX * 0.78, 17.5, 27.5 + midZ * 0.3);
      desiredLook.set(midX, 1.2, midZ * 0.45);
    } else {
      // High FIFA / EA FC Tele-Broadcast Camera (clear panoramic view of passing lanes & pitch!)
      const focusX = active ? this.ball.x * 0.6 + active.x * 0.4 : this.ball.x;
      const focusZ = active ? this.ball.z * 0.55 + active.z * 0.45 : this.ball.z;

      const blueOwns = this.ball.ownerId !== null && this.ball.ownerId.startsWith('blue-');
      const goalBiasX = blueOwns ? 4.2 : 0;
      const spread = active ? hypot2(this.ball.x - active.x, this.ball.z - active.z) : 0;
      const spreadPull = clamp((spread - 9) * 0.45, 0, 7.5);

      const clampedX = clamp((focusX + goalBiasX) * 0.52, -14.5, 14.5);
      const clampedZ = clamp(focusZ * 0.34, -5.0, 6.0);
      const chargeZoom = this.chargeRatio * 2.0;

      desiredPos.set(
        clampedX,
        30.5 + spreadPull * 0.7 - chargeZoom * 0.5,
        44.5 + clampedZ + spreadPull - chargeZoom * 0.9
      );
      desiredLook.set(clamp(focusX * 0.58 + goalBiasX * 0.4, -17, 17), 0.4, focusZ * 0.36);
    }

    const damp = 1 - Math.exp(-5.2 * dt);
    this.camPos.lerp(desiredPos, damp);
    this.camLookAt.lerp(desiredLook, damp);

    const shakeMag = this.shakeTrauma * this.shakeTrauma * 0.75;
    const sx = (Math.random() - 0.5) * 2 * shakeMag;
    const sy = (Math.random() - 0.5) * 2 * shakeMag;

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLookAt);
  }

  private projectActiveTag(): HudSnapshot['activeTag'] {
    if (this.phase !== 'playing') return null;
    const active = this.players.find((p) => p.id === this.getLocalActiveId());
    if (!active) return null;
    const v = new THREE.Vector3(active.x, 3.1, active.z).project(this.camera);
    if (v.z > 1) return null;
    return {
      name: active.name,
      number: active.number,
      xPct: clamp((v.x * 0.5 + 0.5) * 100, 5, 95),
      yPct: clamp((-v.y * 0.5 + 0.5) * 100, 12, 92),
    };
  }

  private projectCallout(): ScreenCallout | null {
    if (!this.calloutData) return null;
    const elevated = this.calloutWorld.clone();
    elevated.y += 1.25;
    const v = elevated.project(this.camera);
    const xPct = clamp((v.x * 0.5 + 0.5) * 100, 14, 86);
    const yPct = clamp((-v.y * 0.5 + 0.5) * 100 - 4.5, 14, 68);
    return {
      id: this.calloutData.id,
      text: this.calloutData.text,
      color: this.calloutData.color,
      xPct,
      yPct,
    };
  }

  private emitHud(): void {
    const { blueKit, redKit } = resolveTeamKits(this.roster.blueClubId, this.roster.redClubId);
    const active = this.players.find((p) => p.id === this.getLocalActiveId());
    const isSprinting =
      this.keys.has('KeyE') &&
      active !== undefined &&
      active.stamina > 8;

    this.onHudUpdate({
      phase: this.phase,
      difficulty: this.difficulty,
      matchDuration: this.matchDuration,
      tactics: this.tactics,
      roster: this.roster,
      blueColor: blueKit.badgeColor,
      redColor: redKit.badgeColor,
      blueScore: this.blueScore,
      redScore: this.redScore,
      timeRemaining: this.timeRemaining,
      isOvertime: this.isOvertime,
      goalBanner: this.goalBanner,
      callout: this.projectCallout(),
      activeTag: this.projectActiveTag(),
      activePlayer: active
        ? {
            name: active.name,
            number: active.number,
            stamina: Math.round(active.stamina),
            isSprinting,
            chargeRatio: this.chargeRatio,
            isCharging: this.isChargingShoot && this.chargeRatio > 0.04,
            skillCooldownRatio: clamp(active.skillCooldown / 2.2, 0, 1),
          }
        : null,
      radar: {
        players: this.players.map((p) => ({
          id: p.id,
          team: p.team,
          role: p.role,
          nx: clamp((p.x + FIELD.halfX) / FIELD.width, 0.02, 0.98),
          nz: clamp((p.z + FIELD.halfZ) / FIELD.depth, 0.04, 0.96),
          isActive: p.id === this.activeBlueId,
          hasBall: this.ball.ownerId === p.id,
        })),
        ballNx: clamp((this.ball.x + FIELD.halfX) / FIELD.width, 0.01, 0.99),
        ballNz: clamp((this.ball.z + FIELD.halfZ) / FIELD.depth, 0.02, 0.98),
      },
      fps: Math.round(this.fpsSmoothed),
      stats: { ...this.stats },
      muted: this.sound.isMuted(),
      winner: this.winner,
    });
  }

  private broadcastHostState(): void {
    if (!this.onHostEmitState) return;
    this.onHostEmitState({
      t: Date.now(),
      phase: this.phase,
      blueScore: this.blueScore,
      redScore: this.redScore,
      timeRemaining: this.timeRemaining,
      isOvertime: this.isOvertime,
      winner: this.winner,
      activeBlueId: this.activeBlueId,
      activeRedId: this.activeRedId,
      goalBanner: this.goalBanner,
      stats: { ...this.stats },
      ball: {
        x: this.ball.x,
        y: this.ball.y,
        z: this.ball.z,
        vx: this.ball.vx,
        vy: this.ball.vy,
        vz: this.ball.vz,
        ownerId: this.ball.ownerId,
        fireTimer: this.ball.fireTimer,
        curveTimer: this.ball.curveTimer,
      },
      players: this.players.map((p) => ({
        id: p.id,
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        fx: p.facingX,
        fz: p.facingZ,
        stamina: p.stamina,
        slideTimer: p.slideTimer,
        skillTimer: p.skillTimer,
        diveTimer: p.diveTimer,
        diveDir: p.diveDir,
        stunTimer: p.stunTimer,
        kickAnimTimer: p.kickAnimTimer,
      })),
    });
  }

  private stepGuestClient(dt: number): void {
    // 1. Stream Guest local keyboard inputs at ~30Hz
    this.netSyncAccum += dt;
    if (this.netSyncAccum >= 0.033 && this.onGuestEmitInput) {
      this.netSyncAccum = 0;
      let ix = 0;
      let iz = 0;
      if (this.keys.has('ArrowUp')) iz -= 1;
      if (this.keys.has('ArrowDown')) iz += 1;
      if (this.keys.has('ArrowLeft')) ix -= 1;
      if (this.keys.has('ArrowRight')) ix += 1;

      const shootKind: 'normal' | 'finesse' | 'chip' =
        this.chargeShotKind === 'finesse'
          ? 'finesse'
          : this.chargeShotKind === 'chip'
            ? 'chip'
            : 'normal';

      this.onGuestEmitInput({
        ix,
        iz,
        sprint: this.keys.has('KeyE'),
        shootCharging: this.isChargingShoot,
        shootRelease: this.guestShootReleaseFlag,
        shootKind,
        passSeq: this.guestInputSeq.pass,
        throughSeq: this.guestInputSeq.through,
        lobSeq: this.guestInputSeq.lob,
        skillSeq: this.guestInputSeq.skill,
        switchSeq: this.guestInputSeq.sw,
        t: Date.now(),
      });
      this.guestShootReleaseFlag = false;
    }

    // 2. Smoothly interpolate 3D players & ball from Authoritative Host state
    const target = this.netTargetState;
    if (!target) return;
    const lerpF = 1 - Math.exp(-16 * dt);

    for (const np of target.players) {
      const p = this.players.find((pl) => pl.id === np.id);
      if (!p) continue;
      p.x += (np.x - p.x) * lerpF;
      p.z += (np.z - p.z) * lerpF;
      p.vx = np.vx;
      p.vz = np.vz;
      p.facingX = np.fx;
      p.facingZ = np.fz;
      p.stamina = np.stamina;
      p.slideTimer = np.slideTimer;
      p.skillTimer = np.skillTimer;
      p.diveTimer = np.diveTimer;
      p.diveDir = np.diveDir;
      p.stunTimer = np.stunTimer;
      p.kickAnimTimer = np.kickAnimTimer;
      const spd = hypot2(p.vx, p.vz);
      if (spd > 0.7 && p.slideTimer <= 0 && p.diveTimer <= 0) {
        p.stridePhase += spd * dt * 1.55;
      }
    }

    this.ball.x += (target.ball.x - this.ball.x) * lerpF;
    this.ball.y += (target.ball.y - this.ball.y) * lerpF;
    this.ball.z += (target.ball.z - this.ball.z) * lerpF;
    this.ball.vx = target.ball.vx;
    this.ball.vy = target.ball.vy;
    this.ball.vz = target.ball.vz;
    this.ball.ownerId = target.ball.ownerId;
    this.ball.fireTimer = target.ball.fireTimer;
    this.ball.curveTimer = target.ball.curveTimer;

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.08) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private updateRemoteGuestPlayer(p: Player3D, dt: number): void {
    // Auto-select Red field player if another Red field player owns the ball
    if (this.ball.ownerId && this.ball.ownerId.startsWith('red-') && this.ball.ownerId !== 'red-gk') {
      this.activeRedId = this.ball.ownerId;
    }

    const inp = this.remoteGuestInput;
    if (!inp) {
      this.updateAiPlayer(p, dt, false);
      return;
    }

    let ix = inp.ix;
    let iz = inp.iz;
    const len = hypot2(ix, iz);
    if (len > 0) {
      ix /= len;
      iz /= len;
      p.facingX = ix;
      p.facingZ = iz;
    }

    const ownsBall = this.ball.ownerId === p.id;
    const isSprinting = inp.sprint && len > 0 && p.stamina > 8 && p.slideTimer <= 0 && p.stunTimer <= 0;

    if (inp.switchSeq !== this.lastGuestSeq.sw) {
      this.lastGuestSeq.sw = inp.switchSeq;
      if (!ownsBall) {
        const other = this.players.find((o) => o.team === 'red' && o.role !== 'gk' && o.id !== p.id);
        if (other) this.activeRedId = other.id;
      }
    }

    if (inp.passSeq !== this.lastGuestSeq.pass) {
      this.lastGuestSeq.pass = inp.passSeq;
      if (ownsBall) this.performPass(p, 'ground');
      else if (p.stunTimer <= 0) this.performStandingTackle(p);
    }

    if (inp.throughSeq !== this.lastGuestSeq.through) {
      this.lastGuestSeq.through = inp.throughSeq;
      if (ownsBall) this.performPass(p, 'through');
      else {
        const other = this.players.find((o) => o.team === 'red' && o.role !== 'gk' && o.id !== p.id);
        if (other) this.activeRedId = other.id;
      }
    }

    if (inp.lobSeq !== this.lastGuestSeq.lob) {
      this.lastGuestSeq.lob = inp.lobSeq;
      if (ownsBall) this.performPass(p, 'lob');
      else if (p.slideCooldown <= 0 && p.stamina >= 14 && p.stunTimer <= 0) {
        this.performSlidingTackle(p, len > 0 ? ix : p.facingX, len > 0 ? iz : p.facingZ);
      }
    }

    if (inp.skillSeq !== this.lastGuestSeq.skill) {
      this.lastGuestSeq.skill = inp.skillSeq;
      if (p.skillCooldown <= 0 && p.stunTimer <= 0 && p.slideTimer <= 0) {
        const dx = len > 0 ? ix : p.facingX;
        const dz = len > 0 ? iz : p.facingZ;
        p.skillTimer = 0.28;
        p.skillCooldown = 2.2;
        p.stamina = Math.max(0, p.stamina - 14);
        p.vx = dx * 18.8;
        p.vz = dz * 18.8;
        this.sound.playDash();
        this.spawnBurst3D(p.x, 0.35, p.z, 0xfb7185, 10, 6.2);
      }
    }

    if (inp.shootCharging) {
      this.guestChargeRatio = Math.min(1, this.guestChargeRatio + dt / 0.65);
    }
    if (inp.shootRelease) {
      inp.shootRelease = false;
      const dist = hypot2(this.ball.x - p.x, this.ball.z - p.z);
      if ((ownsBall || (dist <= p.radius + this.ball.radius + 1.5 && this.ball.y < 2.0)) && p.stunTimer <= 0) {
        const kind: ShotKind =
          inp.shootKind === 'chip'
            ? 'chip'
            : inp.shootKind === 'finesse'
              ? 'finesse'
              : this.guestChargeRatio >= 0.72 && this.guestChargeRatio <= 0.92
                ? 'timed'
                : this.guestChargeRatio >= FIRE_CHARGE_THRESHOLD
                  ? 'power'
                  : 'normal';
        this.performShot(p, Math.max(0.32, this.guestChargeRatio), kind, true);
      }
      this.guestChargeRatio = 0;
    }

    if (p.stunTimer > 0) {
      p.vx *= Math.pow(0.88, dt * 60);
      p.vz *= Math.pow(0.88, dt * 60);
    } else if (p.skillTimer > 0) {
      p.vx *= Math.pow(0.95, dt * 60);
      p.vz *= Math.pow(0.95, dt * 60);
    } else if (p.slideTimer > 0) {
      p.vx *= Math.pow(0.94, dt * 60);
      p.vz *= Math.pow(0.94, dt * 60);
    } else {
      const baseSpeed = ownsBall ? 11.4 : 12.2;
      const maxSpeed = isSprinting ? baseSpeed * 1.38 : baseSpeed;
      const targetVx = ix * maxSpeed;
      const targetVz = iz * maxSpeed;
      const accel = len > 0 ? 14.5 : 10.5;
      p.vx += (targetVx - p.vx) * Math.min(1, dt * accel);
      p.vz += (targetVz - p.vz) * Math.min(1, dt * accel);
      if (isSprinting) p.stamina = Math.max(0, p.stamina - dt * 28);
      else p.stamina = Math.min(100, p.stamina + dt * 22);
    }

    this.integratePlayer(p, dt);
  }
}
