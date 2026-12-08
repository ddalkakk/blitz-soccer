import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  HelpCircle,
  LogOut,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Soccer3DEngine } from './game/engine3d';
import { ClubCrest } from './components/ClubCrest';
import { AuthModal, GoogleGIcon } from './components/AuthModal';
import { DisconnectModal, MultiplayerModal } from './components/MultiplayerModal';
import {
  signInWithGoogle,
  signOutGoogle,
  subscribeAuth,
  UserProfile,
} from './services/firebase';
import { MultiplayerRole, MultiplayerSession, RoomData } from './services/multiplayer';
import {
  CLUB_PRESETS,
  DEFAULT_ROSTER,
  DIFFICULTY_CONFIGS,
  Difficulty,
  HudSnapshot,
  MATCH_DURATION,
  MatchDurationOption,
  RosterConfig,
  ShotKind,
  TacticalMentality,
} from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  difficulty: 'pro',
  matchDuration: MATCH_DURATION,
  tactics: 'balanced',
  roster: DEFAULT_ROSTER,
  blueColor: '#1e3a8a',
  redColor: '#0284c7',
  blueScore: 0,
  redScore: 0,
  timeRemaining: MATCH_DURATION,
  isOvertime: false,
  goalBanner: null,
  callout: null,
  activeTag: null,
  activePlayer: null,
  radar: { players: [], ballNx: 0.5, ballNz: 0.5 },
  fps: 60,
  stats: {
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
  },
  muted: false,
  winner: null,
};

const ROLE_LABELS: Record<'gk' | 'forward' | 'midfielder', string> = {
  gk: '골키퍼',
  forward: '공격수',
  midfielder: '미드필더',
};

const SHOT_BADGE: Partial<Record<ShotKind, { text: string; bg: string }>> = {
  timed: { text: '퍼펙트 타이밍 슛!', bg: 'from-emerald-500 to-amber-500' },
  power: { text: '파이어 슛', bg: 'from-orange-500 to-amber-500' },
  finesse: { text: '감아차기 원더골', bg: 'from-sky-500 to-blue-600' },
  chip: { text: '환상적인 칩 슛', bg: 'from-violet-500 to-purple-600' },
};

const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 540, damping: 32, mass: 0.68 };
const SPRING_BOUNCY = { type: 'spring' as const, stiffness: 380, damping: 20, mass: 0.9 };

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const CAREER_STORAGE_KEY = 'blitz_soccer_career_v1';

interface CareerRecord {
  wins: number;
  matches: number;
  streak: number;
  bestStreak: number;
}

function loadCareer(): CareerRecord {
  try {
    const raw = window.localStorage.getItem(CAREER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CareerRecord>;
      return {
        wins: Number(parsed.wins) || 0,
        matches: Number(parsed.matches) || 0,
        streak: Number(parsed.streak) || 0,
        bestStreak: Number(parsed.bestStreak) || 0,
      };
    }
  } catch {
    // Ignore storage error
  }
  return { wins: 0, matches: 0, streak: 0, bestStreak: 0 };
}

function getTrophyTier(wins: number): {
  label: string;
  color: string;
  nextLabel: string | null;
  progressPct: number;
  winsToNext: number;
} {
  if (wins >= 10) {
    return { label: '챔피언 리그', color: 'text-amber-300', nextLabel: null, progressPct: 100, winsToNext: 0 };
  }
  if (wins >= 5) {
    return {
      label: '골드 디비전',
      color: 'text-yellow-300',
      nextLabel: '챔피언 리그',
      progressPct: Math.round(((wins - 5) / 5) * 100),
      winsToNext: 10 - wins,
    };
  }
  if (wins >= 2) {
    return {
      label: '실버 디비전',
      color: 'text-slate-200',
      nextLabel: '골드 디비전',
      progressPct: Math.round(((wins - 2) / 3) * 100),
      winsToNext: 5 - wins,
    };
  }
  return {
    label: '브론즈 챌린저',
    color: 'text-orange-300',
    nextLabel: '실버 디비전',
    progressPct: Math.round((wins / 2) * 100),
    winsToNext: 2 - wins,
  };
}

export function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Soccer3DEngine | null>(null);
  const mpSessionRef = useRef<MultiplayerSession | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [keyGuideOpen, setKeyGuideOpen] = useState(false);
  const [career, setCareer] = useState<CareerRecord>(() => loadCareer());
  const prevPhaseRef = useRef<string>('title');
  const [draftRoster, setDraftRoster] = useState<RosterConfig>(DEFAULT_ROSTER);
  const [numberDrafts, setNumberDrafts] = useState<Record<string, string>>({});

  // Google Auth & Real-Time Multiplayer State
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [mpOpen, setMpOpen] = useState(false);
  const [mpRoom, setMpRoom] = useState<RoomData | null>(null);
  const [mpRole, setMpRole] = useState<MultiplayerRole>('none');
  const [mpError, setMpError] = useState<string | null>(null);
  const [peerDisconnected, setPeerDisconnected] = useState(false);
  const mpStartedRef = useRef(false);

  useEffect(() => {
    return subscribeAuth((profile) => {
      setUser(profile);
    });
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const engine = new Soccer3DEngine(mount, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const session = new MultiplayerSession();
    mpSessionRef.current = session;

    engine.setMultiplayerCallbacks({
      onHostEmitState: (state) => session.sendHostState(state),
      onGuestEmitInput: (input) => session.sendGuestInput(input),
    });

    session.setHandlers({
      onRoomUpdate: (room) => {
        setMpRoom(room ? { ...room } : null);
        if (!room) {
          setMpRole('none');
          mpStartedRef.current = false;
          return;
        }
        // Sync selected clubs into 3D preview immediately
        engine.selectClub('blue', room.host.clubId);
        if (room.guest) {
          engine.selectClub('red', room.guest.clubId);
        }
        engine.setMatchDuration(room.matchDuration);

        // Both READY -> Host launches authoritative 3D match!
        if (
          session.role === 'host' &&
          room.status === 'lobby' &&
          room.host.ready &&
          room.guest?.ready &&
          !mpStartedRef.current
        ) {
          mpStartedRef.current = true;
          engine.setMultiplayerRole('host');
          setMpOpen(false);
          void session.setRoomStatus('playing', room.matchDuration);
          engine.startMatch();
        }

        // Guest joins live match once Host switches room to 'playing'
        if (session.role === 'guest' && room.status === 'playing' && !mpStartedRef.current) {
          mpStartedRef.current = true;
          engine.setMultiplayerRole('guest');
          setMpOpen(false);
          engine.startMatch();
        }
      },
      onGuestInput: (input) => engine.applyRemoteGuestInput(input),
      onStateSync: (state) => engine.applyRemoteHostState(state),
      onPeerDisconnected: () => {
        setPeerDisconnected(true);
        mpStartedRef.current = false;
        engine.setMultiplayerRole('none');
      },
    });

    engine.startLoop();

    return () => {
      void session.leaveRoom();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const handleGoogleLogin = async (demoName?: string) => {
    try {
      setMpError(null);
      await signInWithGoogle(demoName);
    } catch {
      setMpError('로그인을 완료하지 못했습니다. 다시 시도해 주세요.');
    }
  };

  const handleGoogleLogout = async () => {
    await signOutGoogle();
  };

  const getActivePlayerIdentity = () => {
    if (user) {
      return {
        uid: user.uid,
        name: user.displayName,
        photoURL: user.photoURL,
      };
    }
    return {
      uid: `guest-${Math.random().toString(36).slice(2, 7)}`,
      name: '게스트 감독',
      photoURL: null,
    };
  };

  const handleCreateRoom = async () => {
    const session = mpSessionRef.current;
    if (!session) return;
    setMpError(null);
    mpStartedRef.current = false;
    const identity = getActivePlayerIdentity();
    try {
      const room = await session.createRoom(
        { ...identity, clubId: hud.roster.blueClubId },
        hud.matchDuration
      );
      setMpRole('host');
      setMpRoom(room);
    } catch (err) {
      setMpError(err instanceof Error ? err.message : '방 생성에 실패했습니다.');
    }
  };

  const handleJoinRoom = async (code: string) => {
    const session = mpSessionRef.current;
    if (!session) return;
    setMpError(null);
    mpStartedRef.current = false;
    const identity = getActivePlayerIdentity();
    try {
      const room = await session.joinRoom(code, {
        ...identity,
        clubId: hud.roster.redClubId,
      });
      setMpRole('guest');
      setMpRoom(room);
    } catch (err) {
      setMpError(err instanceof Error ? err.message : '방 입장에 실패했습니다.');
    }
  };

  const handleLeaveRoom = async () => {
    await mpSessionRef.current?.leaveRoom();
    engineRef.current?.setMultiplayerRole('none');
    mpStartedRef.current = false;
    setMpRole('none');
    setMpRoom(null);
    setMpError(null);
  };

  const handleMpCycleClub = (delta: number) => {
    if (!mpRoom || mpRole === 'none') return;
    const curId = mpRole === 'host' ? mpRoom.host.clubId : mpRoom.guest?.clubId ?? CLUB_PRESETS[1].id;
    const idx = CLUB_PRESETS.findIndex((c) => c.id === curId);
    const nextClub = CLUB_PRESETS[(idx + delta + CLUB_PRESETS.length) % CLUB_PRESETS.length];
    void mpSessionRef.current?.updateMySlot({ clubId: nextClub.id });
  };

  const handleMpToggleReady = () => {
    if (!mpRoom || mpRole === 'none') return;
    const curReady = mpRole === 'host' ? mpRoom.host.ready : Boolean(mpRoom.guest?.ready);
    void mpSessionRef.current?.updateMySlot({ ready: !curReady });
  };

  const handleMpDuration = (dur: MatchDurationOption) => {
    if (mpRole !== 'host') return;
    void mpSessionRef.current?.setRoomStatus('lobby', dur);
  };

  const handleDisconnectReturn = () => {
    setPeerDisconnected(false);
    void handleLeaveRoom();
    engineRef.current?.returnToTitle();
  };

  // Auto-close key guide on kickoff/finish & record career win-streak on match completion
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = hud.phase;

    if (hud.phase === 'kickoff' || hud.phase === 'finished') {
      setKeyGuideOpen(false);
    }

    if (prev !== 'finished' && hud.phase === 'finished' && hud.winner) {
      const won = hud.winner === 'blue';
      setCareer((cur) => {
        const nextStreak = won ? cur.streak + 1 : 0;
        const next: CareerRecord = {
          wins: cur.wins + (won ? 1 : 0),
          matches: cur.matches + 1,
          streak: nextStreak,
          bestStreak: Math.max(cur.bestStreak, nextStreak),
        };
        try {
          window.localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota error
        }
        return next;
      });
    }
  }, [hud.phase, hud.winner]);

  const syncNumberDrafts = (r: RosterConfig) => {
    const map: Record<string, string> = {};
    for (const p of [...r.bluePlayers, ...r.redPlayers]) {
      map[p.id] = String(p.number);
    }
    setNumberDrafts(map);
  };

  const openRosterModal = () => {
    const cloned = structuredClone(hud.roster);
    setDraftRoster(cloned);
    syncNumberDrafts(cloned);
    setRosterOpen(true);
  };

  const applyRosterUpdate = (next: RosterConfig) => {
    setDraftRoster(next);
    engineRef.current?.setRoster(next);
  };

  const cycleClub = (team: 'blue' | 'red', delta: number) => {
    const curId = team === 'blue' ? hud.roster.blueClubId : hud.roster.redClubId;
    const idx = CLUB_PRESETS.findIndex((c) => c.id === curId);
    const nextIdx = (idx + delta + CLUB_PRESETS.length) % CLUB_PRESETS.length;
    engineRef.current?.selectClub(team, CLUB_PRESETS[nextIdx].id);
  };

  const selectClubInModal = (team: 'blue' | 'red', clubId: string) => {
    engineRef.current?.selectClub(team, clubId);
    const club = CLUB_PRESETS.find((c) => c.id === clubId) ?? CLUB_PRESETS[0];
    const updated: RosterConfig =
      team === 'blue'
        ? {
            ...draftRoster,
            blueClubId: club.id,
            blueTeamName: club.name,
            bluePlayers: [
              { id: 'blue-gk', ...club.players[0] },
              { id: 'blue-fw', ...club.players[1] },
              { id: 'blue-mid', ...club.players[2] },
            ],
          }
        : {
            ...draftRoster,
            redClubId: club.id,
            redTeamName: club.name,
            redPlayers: [
              { id: 'red-gk', ...club.players[0] },
              { id: 'red-fw', ...club.players[1] },
              { id: 'red-mid', ...club.players[2] },
            ],
          };
    setDraftRoster(updated);
    syncNumberDrafts(updated);
  };

  const handlePlayerName = (
    team: 'bluePlayers' | 'redPlayers',
    idx: number,
    value: string
  ) => {
    const updatedList = draftRoster[team].map((p, i) =>
      i === idx ? { ...p, name: value.slice(0, 10) } : p
    );
    applyRosterUpdate({ ...draftRoster, [team]: updatedList });
  };

  const commitPlayerNumber = (
    team: 'bluePlayers' | 'redPlayers',
    idx: number,
    rawVal: string
  ) => {
    const list = draftRoster[team];
    const oldNum = list[idx].number;
    const parsed = parseInt(rawVal, 10);
    const nextNum = Number.isNaN(parsed) ? oldNum : Math.max(1, Math.min(99, parsed));
    const dupIdx = list.findIndex((p, i) => i !== idx && p.number === nextNum);
    const updatedList = list.map((p, i) => {
      if (i === idx) return { ...p, number: nextNum };
      if (i === dupIdx) return { ...p, number: oldNum };
      return p;
    });
    const next = { ...draftRoster, [team]: updatedList };
    applyRosterUpdate(next);
    syncNumberDrafts(next);
  };

  const resetDefaultRoster = () => {
    const fresh = structuredClone(DEFAULT_ROSTER);
    applyRosterUpdate(fresh);
    syncNumberDrafts(fresh);
  };

  const totalPoss = hud.stats.bluePossessionTime + hud.stats.redPossessionTime;
  const bluePossPct =
    totalPoss > 0.1 ? Math.round((hud.stats.bluePossessionTime / totalPoss) * 100) : 50;
  const redPossPct = 100 - bluePossPct;

  const isInMatch =
    hud.phase === 'playing' ||
    hud.phase === 'kickoff' ||
    hud.phase === 'goal' ||
    hud.phase === 'paused';

  const goalShotBadge =
    hud.goalBanner && !hud.goalBanner.isGoldenGoal ? SHOT_BADGE[hud.goalBanner.shotKind] : undefined;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#eaf1f9] font-sport-ui select-none">
      {/* Full-Viewport Live 3D WebGL Stadium */}
      <div ref={mountRef} className="h-full w-full" />

      {/* Commercial Sports Broadcast Top Scoreboard */}
      <AnimatePresence>
        {isInMatch ? (
          <motion.header
            key="scoreboard-header"
            initial={{ y: -40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -40, opacity: 0 }}
            transition={SPRING_SNAPPY}
            className="pointer-events-none fixed inset-x-0 top-3.5 z-20 grid grid-cols-[1fr_auto_1fr] items-center px-5"
          >
            {/* Subtle Live FPS & Broadcast Tag */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-slate-950/85 px-2.5 py-1 text-[10px] font-bold tracking-wider text-emerald-400 shadow-md backdrop-blur-md">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                <span className="font-sport-num text-xs leading-none">{hud.fps} FPS</span>
              </div>
              <span className="hidden whitespace-nowrap rounded-lg border border-white/10 bg-slate-950/75 px-2.5 py-1 text-[10px] font-bold text-slate-200 backdrop-blur-md sm:inline-block">
                {DIFFICULTY_CONFIGS[hud.difficulty].label}
              </span>
            </div>

            {/* Pro Dark Broadcast Scoreboard with Bespoke Club Crests */}
            <div className="sport-skew pointer-events-auto flex items-center gap-2.5 whitespace-nowrap rounded-xl border border-white/15 bg-slate-950/92 px-3.5 py-1.5 text-white shadow-[0_14px_34px_rgba(2,6,23,0.45)] backdrop-blur-xl sm:gap-4 sm:px-5">
              {/* Home Team */}
              <div className="flex items-center gap-2">
                <span
                  className="h-7 w-1.5 rounded-xs"
                  style={{ backgroundColor: hud.blueColor }}
                />
                <ClubCrest
                  clubId={hud.roster.blueClubId}
                  primaryColor={hud.blueColor}
                  size={28}
                  className="shrink-0 drop-shadow"
                />
                <span className="max-w-[118px] truncate font-sport-ui text-xs font-bold text-slate-100 sm:text-sm">
                  {hud.roster.blueTeamName}
                </span>
                <motion.span
                  key={`b-${hud.blueScore}`}
                  initial={{ scale: 1.65, y: -3 }}
                  animate={{ scale: 1, y: 0 }}
                  transition={SPRING_BOUNCY}
                  className="min-w-[26px] text-center font-sport-num text-3xl font-black leading-none text-white"
                >
                  {hud.blueScore}
                </motion.span>
              </div>

              {/* Match Clock */}
              <div className="flex min-w-[78px] flex-col items-center rounded-lg border border-white/15 bg-gradient-to-b from-slate-800 to-slate-900 px-3 py-1 shadow-inner">
                <span
                  className={`font-sport-num text-xl font-extrabold leading-none tracking-wider ${
                    hud.isOvertime
                      ? 'font-sport-display text-sm text-amber-400'
                      : hud.timeRemaining <= 10
                        ? 'animate-pulse text-rose-400'
                        : 'text-emerald-300'
                  }`}
                >
                  {hud.isOvertime ? '골든골' : formatClock(hud.timeRemaining)}
                </span>
              </div>

              {/* Away Team */}
              <div className="flex items-center gap-2">
                <motion.span
                  key={`r-${hud.redScore}`}
                  initial={{ scale: 1.65, y: -3 }}
                  animate={{ scale: 1, y: 0 }}
                  transition={SPRING_BOUNCY}
                  className="min-w-[26px] text-center font-sport-num text-3xl font-black leading-none text-white"
                >
                  {hud.redScore}
                </motion.span>
                <span className="max-w-[118px] truncate font-sport-ui text-xs font-bold text-slate-100 sm:text-sm">
                  {hud.roster.redTeamName}
                </span>
                <ClubCrest
                  clubId={hud.roster.redClubId}
                  primaryColor={hud.redColor}
                  size={28}
                  className="shrink-0 drop-shadow"
                />
                <span
                  className="h-7 w-1.5 rounded-xs"
                  style={{ backgroundColor: hud.redColor }}
                />
              </div>
            </div>

            {/* Minimal Icon-Only Broadcast Controls */}
            <div className="pointer-events-auto flex justify-self-end items-center gap-2">
              <motion.button
                type="button"
                whileHover={{ scale: 1.07 }}
                whileTap={{ scale: 0.92 }}
                transition={SPRING_SNAPPY}
                onClick={() => engineRef.current?.toggleMute()}
                aria-label={hud.muted ? '소리 켜기' : '음소거'}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/85 text-slate-200 shadow-lg backdrop-blur-md hover:border-sky-400/60 hover:text-white"
              >
                {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ scale: 1.07 }}
                whileTap={{ scale: 0.92 }}
                transition={SPRING_SNAPPY}
                onClick={() => engineRef.current?.togglePause()}
                aria-label="일시정지"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/85 text-slate-200 shadow-lg backdrop-blur-md hover:border-sky-400/60 hover:text-white"
              >
                <Pause className="h-4 w-4" />
              </motion.button>
            </div>
          </motion.header>
        ) : null}
      </AnimatePresence>

      {/* Bottom-Left Quick Tactics (1/2/3) + Active Player Broadcast Card (Stamina, Timed Shot Bar, Skill F) */}
      {isInMatch && hud.phase !== 'paused' && hud.activePlayer ? (
        <div className="fixed bottom-4 left-5 z-20 flex flex-col items-start gap-2">
          {/* Live Tactical Mentality Toggle (1 수비 / 2 밸런스 / 3 총공격) */}
          <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-white/15 bg-slate-950/85 p-1 text-[10px] font-bold backdrop-blur-md">
            {(
              [
                ['defend', '1 수비', 'bg-sky-600 text-white'],
                ['balanced', '2 밸런스', 'bg-emerald-600 text-white'],
                ['attack', '3 총공격', 'bg-orange-500 text-white'],
              ] as Array<[TacticalMentality, string, string]>
            ).map(([mode, label, activeCls]) => (
              <button
                key={mode}
                type="button"
                onClick={() => engineRef.current?.setTactics(mode)}
                className={`rounded-md px-2 py-0.5 transition-colors ${
                  hud.tactics === mode ? activeCls : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="pointer-events-none sport-skew flex items-center gap-3 rounded-xl border border-white/15 bg-slate-950/92 px-3.5 py-2.5 text-white shadow-2xl backdrop-blur-xl">
            <ClubCrest
              clubId={hud.roster.blueClubId}
              primaryColor={hud.blueColor}
              size={34}
              className="shrink-0"
            />
            <div className="min-w-[158px]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className="rounded px-1.5 py-0.5 font-sport-num text-xs font-black leading-none text-white"
                    style={{ backgroundColor: hud.blueColor }}
                  >
                    {hud.activePlayer.number}
                  </span>
                  <span className="max-w-[92px] truncate font-sport-ui text-xs font-bold text-white">
                    {hud.activePlayer.name}
                  </span>
                </div>
                <span
                  className={`rounded px-1.5 py-0.5 font-sport-num text-[10px] font-extrabold leading-none ${
                    hud.activePlayer.skillCooldownRatio <= 0.01
                      ? 'bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/50'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {hud.activePlayer.skillCooldownRatio <= 0.01 ? '스킬 Shift' : '스킬 쿨다운'}
                </span>
              </div>

              {/* Stamina Bar with Micro-Label */}
              <div className="mt-1.5 flex items-center gap-2">
                <span className="w-6 shrink-0 text-[9px] font-bold text-slate-400">체력</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-75 ${
                      hud.activePlayer.stamina < 28 ? 'bg-rose-500' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${hud.activePlayer.stamina}%` }}
                  />
                </div>
              </div>

              {/* Timed Finishing Shot Power Charge Bar with Emerald-Gold Sweet Spot (72%–92%) */}
              <div className="mt-1.5 flex items-center gap-2">
                <span className="w-6 shrink-0 text-[9px] font-bold text-slate-400">파워</span>
                <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-800/95">
                  <div
                    className="pointer-events-none absolute inset-y-0 bg-emerald-400/30 ring-1 ring-inset ring-emerald-400/70"
                    style={{ left: '72%', width: '20%' }}
                  />
                  <div
                    className={`relative z-10 h-full rounded-full transition-all duration-75 ${
                      hud.activePlayer.chargeRatio >= 0.72 && hud.activePlayer.chargeRatio <= 0.92
                        ? 'bg-gradient-to-r from-emerald-400 to-amber-300 shadow-[0_0_8px_#34d399]'
                        : hud.activePlayer.chargeRatio > 0.92
                          ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                          : 'bg-sky-400'
                    }`}
                    style={{ width: `${Math.round(hud.activePlayer.chargeRatio * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Bottom-Center Live Broadcast Tactical Pitch Radar (Minimap) */}
      {isInMatch && hud.phase !== 'paused' && hud.phase !== 'goal' ? (
        <div className="pointer-events-none fixed bottom-3.5 left-1/2 z-20 -translate-x-1/2">
          <div className="relative h-[96px] w-[166px] overflow-hidden rounded-xl border border-white/20 bg-emerald-950/78 shadow-[0_10px_28px_rgba(2,6,23,0.45)] backdrop-blur-md">
            {/* Pitch markings SVG */}
            <svg viewBox="0 0 166 96" className="absolute inset-0 h-full w-full opacity-55">
              <rect x="4" y="4" width="158" height="88" fill="none" stroke="#ffffff" strokeWidth="1.2" />
              <line x1="83" y1="4" x2="83" y2="92" stroke="#ffffff" strokeWidth="1" />
              <circle cx="83" cy="48" r="14" fill="none" stroke="#ffffff" strokeWidth="1" />
              <rect x="4" y="24" width="22" height="48" fill="none" stroke="#ffffff" strokeWidth="1" />
              <rect x="140" y="24" width="22" height="48" fill="none" stroke="#ffffff" strokeWidth="1" />
            </svg>
            {/* 6 Live Players */}
            {hud.radar.players.map((rp) => (
              <span
                key={rp.id}
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-[left,top] duration-75"
                style={{
                  left: `${4 + rp.nx * 92}%`,
                  top: `${6 + rp.nz * 88}%`,
                  width: rp.isActive ? 10 : 8,
                  height: rp.isActive ? 10 : 8,
                  backgroundColor: rp.team === 'blue' ? hud.blueColor : hud.redColor,
                  border: rp.isActive ? '2px solid #facc15' : '1.5px solid #ffffff',
                  boxShadow: rp.isActive ? '0 0 8px rgba(250,204,21,0.9)' : 'none',
                }}
              />
            ))}
            {/* Live Ball Pulse */}
            <span
              className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-300 ring-2 ring-white shadow-[0_0_8px_#fde047]"
              style={{
                left: `${4 + hud.radar.ballNx * 92}%`,
                top: `${6 + hud.radar.ballNz * 88}%`,
              }}
            />
          </div>
        </div>
      ) : null}

      {/* Collapsible Mini Key Guide Toggle in Bottom-Right (Unobtrusive During Match) */}
      {isInMatch && hud.phase !== 'paused' ? (
        <div className="fixed bottom-4 right-5 z-20 flex flex-col items-end gap-2">
          <AnimatePresence>
            {keyGuideOpen ? (
              <motion.div
                key="mini-key-guide"
                initial={{ opacity: 0, y: 12, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.94 }}
                transition={SPRING_SNAPPY}
                className="ds-modal w-72 rounded-2xl p-4 text-[11px] text-slate-200"
              >
                <div className="mb-2.5 flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="font-sport-display text-sm font-bold text-white">조작 커맨드</span>
                  <button
                    type="button"
                    aria-label="닫기"
                    onClick={() => setKeyGuideOpen(false)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/15 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="space-y-2 font-medium">
                  <KeyRow label="이동 · 전력 질주" keys="방향키 · E" />
                  <KeyRow label="짧은 패스 / 선수 전환" keys="S" accent="text-sky-300" />
                  <KeyRow label="스루 패스" keys="W" accent="text-sky-400" />
                  <KeyRow label="로빙 크로스 / 슬라이딩" keys="A" accent="text-amber-300" />
                  <KeyRow label="슛 / 스탠딩 태클" keys="D" accent="text-emerald-400" />
                  <KeyRow label="감아차기 (커브 슛)" keys="Z + D" accent="text-cyan-300" />
                  <KeyRow label="칩 슛 (로빙 슛)" keys="Q + D" accent="text-violet-300" />
                  <KeyRow label="선수 변경 (수비)" keys="S / Q" />
                  <KeyRow label="팬텀 드리블 (스킬)" keys="Shift" accent="text-amber-300" />
                  <KeyRow label="실시간 전술 전환" keys="1 · 2 · 3" />
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <motion.button
            type="button"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.94 }}
            transition={SPRING_SNAPPY}
            onClick={() => setKeyGuideOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/88 px-3.5 py-1.5 text-[11px] font-bold text-slate-200 shadow-lg backdrop-blur-md hover:border-sky-400/60 hover:text-white"
          >
            <HelpCircle className="h-3.5 w-3.5 text-sky-400" />
            조작법
          </motion.button>
        </div>
      ) : null}

      {/* Opening Kickoff Matchup Broadcast Banner (Positioned cleanly under top scoreboard, zero radar overlap) */}
      <AnimatePresence>
        {hud.phase === 'kickoff' &&
        hud.blueScore === 0 &&
        hud.redScore === 0 &&
        hud.timeRemaining >= hud.matchDuration - 0.5 ? (
          <motion.div
            key="kickoff-matchup"
            initial={{ opacity: 0, y: -12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.94 }}
            transition={SPRING_SNAPPY}
            className="pointer-events-none fixed inset-x-0 top-20 z-20 flex justify-center"
          >
            <div className="sport-skew flex items-center gap-3 rounded-xl border border-white/15 bg-slate-950/90 px-5 py-1.5 text-xs font-bold text-white shadow-xl backdrop-blur-md">
              <ClubCrest clubId={hud.roster.blueClubId} primaryColor={hud.blueColor} size={22} />
              <span className="text-sky-300">{hud.roster.blueTeamName}</span>
              <span className="font-sport-num text-sm font-black text-amber-300">VS</span>
              <span className="text-rose-300">{hud.roster.redTeamName}</span>
              <ClubCrest clubId={hud.roster.redClubId} primaryColor={hud.redColor} size={22} />
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Diegetic 3D-Projected Active Player Micro-Tag */}
      {hud.phase === 'playing' && hud.activeTag ? (
        <div
          className="pointer-events-none fixed z-10 -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${hud.activeTag.xPct}%`,
            top: `${hud.activeTag.yPct}%`,
          }}
        >
          <div className="flex items-center gap-1 rounded-full bg-white/92 px-2.5 py-0.5 text-[11px] font-bold text-slate-900 shadow-sm ring-1 ring-blue-500/35 backdrop-blur-xs">
            <span className="font-sport-num text-sm font-black leading-none text-blue-600">
              {hud.activeTag.number}
            </span>
            <span>{hud.activeTag.name}</span>
          </div>
        </div>
      ) : null}

      {/* Diegetic 3D-Projected Action Callout Pill */}
      <AnimatePresence>
        {(hud.phase === 'playing' || hud.phase === 'kickoff') && hud.callout ? (
          <motion.div
            key={hud.callout.id}
            initial={{ opacity: 0, scale: 0.65, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: -12 }}
            transition={SPRING_BOUNCY}
            className="pointer-events-none fixed z-20 -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${hud.callout.xPct}%`,
              top: `${hud.callout.yPct}%`,
            }}
          >
            <div
              className="sport-skew rounded-lg bg-slate-950/95 px-4 py-1.5 font-sport-display text-base font-bold text-white shadow-[0_10px_28px_rgba(2,6,23,0.5)]"
              style={{
                borderLeft: `4px solid ${hud.callout.color}`,
                borderBottom: `2px solid ${hud.callout.color}`,
              }}
            >
              {hud.callout.text}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Kinetic Sports Broadcast Goal Celebration */}
      <AnimatePresence>
        {hud.phase === 'goal' && hud.goalBanner ? (
          <motion.div
            key="goal-banner"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center"
          >
            <motion.div
              initial={{ scale: 1.55, skewX: -14, y: 24, opacity: 0 }}
              animate={{ scale: 1, skewX: -7, y: 0, opacity: 1 }}
              exit={{ scale: 0.85, opacity: 0 }}
              transition={SPRING_BOUNCY}
              className="flex flex-col items-center text-center"
            >
              {hud.goalBanner.isGoldenGoal ? (
                <span className="mb-2 rounded-lg bg-amber-400 px-4 py-1 font-sport-display text-sm font-bold text-slate-950 shadow-lg">
                  골든골 결승 득점
                </span>
              ) : goalShotBadge ? (
                <span
                  className={`mb-2 rounded-lg bg-gradient-to-r ${goalShotBadge.bg} px-4 py-1 font-sport-display text-sm font-bold text-white shadow-lg`}
                >
                  {goalShotBadge.text}
                </span>
              ) : null}

              <h2
                className="sport-goal-stroke font-sport-display text-7xl font-bold tracking-tight sm:text-8xl"
                style={{
                  color: hud.goalBanner.team === 'blue' ? hud.blueColor : hud.redColor,
                }}
              >
                골인!
              </h2>

              <motion.div
                initial={{ y: 14, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ ...SPRING_SNAPPY, delay: 0.08 }}
                className="mt-3 flex items-center gap-2.5 rounded-xl border border-white/20 bg-slate-950/95 px-5 py-2 font-sport-ui text-sm font-bold text-white shadow-2xl"
              >
                <ClubCrest
                  clubId={
                    hud.goalBanner.team === 'blue' ? hud.roster.blueClubId : hud.roster.redClubId
                  }
                  primaryColor={hud.goalBanner.team === 'blue' ? hud.blueColor : hud.redColor}
                  size={26}
                />
                <span
                  style={{
                    color: hud.goalBanner.team === 'blue' ? '#60a5fa' : '#fb7185',
                  }}
                >
                  {hud.goalBanner.teamName}
                </span>
                <span
                  className="flex h-5 min-w-5 items-center justify-center rounded-md px-1 font-sport-num text-sm font-black leading-none text-white"
                  style={{
                    backgroundColor: hud.goalBanner.team === 'blue' ? hud.blueColor : hud.redColor,
                  }}
                >
                  {hud.goalBanner.scorerNumber}
                </span>
                <span>{hud.goalBanner.scorerName} 득점!</span>
              </motion.div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Championship Floodlit Broadcast Title Screen */}
      <AnimatePresence>
        {hud.phase === 'title' ? (
          <motion.div
            key="title-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.06 } }}
            transition={{ duration: 0.22 }}
            className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-between px-6 py-5 sm:py-7"
          >
            {/* Top-Left Google Account Auth / Profile HUD (Unified Dark Broadcast Theme) */}
            <div className="pointer-events-auto fixed left-5 top-4 z-30">
              {user ? (
                <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/90 px-3 py-1.5 text-white shadow-xl backdrop-blur-xl">
                  <button
                    type="button"
                    onClick={() => setAuthOpen(true)}
                    className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-90"
                  >
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName}
                        className="h-7 w-7 rounded-full ring-2 ring-sky-400/70"
                      />
                    ) : (
                      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-sky-600 text-xs font-bold">
                        {user.displayName.charAt(0)}
                      </div>
                    )}
                    <div className="leading-tight">
                      <div className="max-w-[108px] truncate text-xs font-bold text-white">
                        {user.displayName}
                      </div>
                      <div className="text-[9px] font-medium text-sky-300">
                        {user.isDemo ? '게스트 · 데모 프로필' : 'Google 계정'}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGoogleLogout()}
                    className="ml-1 flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 text-[10px] font-bold text-slate-300 transition-colors hover:border-rose-400/40 hover:bg-rose-500/20 hover:text-rose-200"
                  >
                    <LogOut className="h-3 w-3" />
                    로그아웃
                  </button>
                </div>
              ) : (
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => setAuthOpen(true)}
                  className="flex h-10 items-center gap-2.5 rounded-xl border border-white/20 bg-slate-950/88 px-3.5 text-xs font-bold text-white shadow-xl backdrop-blur-xl transition-colors hover:border-sky-400/60 hover:bg-slate-900"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                    <GoogleGIcon size={13} />
                  </span>
                  <span>로그인 / 계정 연결</span>
                </motion.button>
              )}
            </div>

            {/* Top-Right Pinned Broadcast Sound Toggle */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              transition={SPRING_SNAPPY}
              onClick={() => engineRef.current?.toggleMute()}
              aria-label={hud.muted ? '소리 켜기' : '음소거'}
              className="pointer-events-auto fixed right-5 top-4 flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/80 text-slate-200 shadow-lg backdrop-blur-md hover:border-amber-400/60 hover:text-white"
            >
              {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </motion.button>

            {/* Top Championship Broadcast Hero Lockup with Crisp Radial Contrast Scrim */}
            <motion.div
              initial={{ y: -24, opacity: 0, scale: 0.94 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              transition={SPRING_BOUNCY}
              className="relative flex flex-col items-center rounded-3xl px-8 py-2 text-center"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(7,13,31,0.72) 0%, rgba(7,13,31,0.32) 58%, transparent 100%)',
              }}
            >
              <div className="sport-skew inline-flex items-center gap-2 rounded-md border border-amber-400/50 bg-slate-950/85 px-4 py-1 font-sport-ui text-[11px] font-bold tracking-widest text-amber-300 shadow-xl backdrop-blur-md">
                <Trophy className="h-3.5 w-3.5 text-amber-400" />
                월드 클럽 3대3 챔피언십
              </div>
              <h1
                className="sport-skew mt-2 font-sport-display text-5xl font-bold tracking-tight text-white sm:text-6xl"
                style={{
                  textShadow:
                    '0 4px 0 rgba(15,23,42,0.95), 0 12px 32px rgba(2,6,23,0.75), 0 0 28px rgba(56,189,248,0.35)',
                }}
              >
                블리츠 사커
              </h1>
            </motion.div>

            {/* Bottom Broadcast Matchday Control Dock */}
            <motion.div
              initial={{ y: 28, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ ...SPRING_SNAPPY, delay: 0.08 }}
              className="pointer-events-auto flex w-full max-w-2xl flex-col items-center gap-3"
            >
              {/* Matchday Club Crest Matchup Bar */}
              <div className="sport-skew flex w-full items-center justify-between gap-2 rounded-2xl border border-white/15 bg-slate-950/90 px-3 py-2.5 text-white shadow-[0_20px_50px_rgba(2,6,23,0.65)] backdrop-blur-xl sm:px-5">
                {/* Home Club */}
                <div className="flex flex-1 items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-label="이전 홈팀"
                    onClick={() => cycleClub('blue', -1)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:border-sky-400/60 hover:bg-sky-500/20 hover:text-white"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ClubCrest
                      clubId={hud.roster.blueClubId}
                      primaryColor={hud.blueColor}
                      size={38}
                      className="shrink-0 drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)]"
                    />
                    <div className="min-w-0 text-left">
                      <div className="truncate font-sport-ui text-sm font-bold text-white">
                        {hud.roster.blueTeamName}
                      </div>
                      <div className="truncate text-[10px] font-medium text-sky-300/90">
                        #{hud.roster.bluePlayers[1].number} {hud.roster.bluePlayers[1].name} · #
                        {hud.roster.bluePlayers[2].number} {hud.roster.bluePlayers[2].name}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="다음 홈팀"
                    onClick={() => cycleClub('blue', 1)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:border-sky-400/60 hover:bg-sky-500/20 hover:text-white"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {/* Center VS Emblem */}
                <div className="mx-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-400/40 bg-gradient-to-b from-amber-500/25 to-slate-900 font-sport-num text-lg font-black text-amber-300">
                  VS
                </div>

                {/* Away Club */}
                <div className="flex flex-1 items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-label="이전 어웨이팀"
                    onClick={() => cycleClub('red', -1)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:border-rose-400/60 hover:bg-rose-500/20 hover:text-white"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="min-w-0 text-right">
                      <div className="truncate font-sport-ui text-sm font-bold text-white">
                        {hud.roster.redTeamName}
                      </div>
                      <div className="truncate text-[10px] font-medium text-rose-300/90">
                        #{hud.roster.redPlayers[1].number} {hud.roster.redPlayers[1].name} · #
                        {hud.roster.redPlayers[2].number} {hud.roster.redPlayers[2].name}
                      </div>
                    </div>
                    <ClubCrest
                      clubId={hud.roster.redClubId}
                      primaryColor={hud.redColor}
                      size={38}
                      className="shrink-0 drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)]"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="다음 어웨이팀"
                    onClick={() => cycleClub('red', 1)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:border-rose-400/60 hover:bg-rose-500/20 hover:text-white"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Broadcast Controls Row + Kickoff CTA */}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-slate-950/88 p-1 shadow-xl backdrop-blur-md">
                  {(['amateur', 'pro', 'worldclass'] as Difficulty[]).map((diff) => {
                    const active = hud.difficulty === diff;
                    return (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => engineRef.current?.setDifficulty(diff)}
                        className={`relative rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                          active ? 'text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {active ? (
                          <motion.span
                            layoutId="diff-pill"
                            transition={SPRING_SNAPPY}
                            className="absolute inset-0 rounded-lg bg-gradient-to-r from-amber-300 to-amber-400 shadow-sm"
                          />
                        ) : null}
                        <span className="relative z-10">{DIFFICULTY_CONFIGS[diff].label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-slate-950/88 p-1 shadow-xl backdrop-blur-md">
                  {([90, 30] as MatchDurationOption[]).map((sec) => {
                    const active = hud.matchDuration === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => engineRef.current?.setMatchDuration(sec)}
                        className={`relative rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                          active ? 'text-white' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {active ? (
                          <motion.span
                            layoutId="dur-pill"
                            transition={SPRING_SNAPPY}
                            className="absolute inset-0 rounded-lg bg-sky-600 shadow-sm"
                          />
                        ) : null}
                        <span className="relative z-10">{sec}초</span>
                      </button>
                    );
                  })}
                </div>

                <motion.button
                  type="button"
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.95 }}
                  transition={SPRING_SNAPPY}
                  onClick={openRosterModal}
                  className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/88 px-4 py-2 text-xs font-bold text-slate-200 shadow-xl backdrop-blur-md hover:border-sky-400/60 hover:text-white"
                >
                  <Users className="h-3.5 w-3.5 text-sky-400" />
                  팀 · 선수 설정
                </motion.button>
              </div>

              {/* Primary Action Row: Clear Hero Single-Player CTA + Refined Secondary Multiplayer CTA */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.04, y: -2 }}
                  whileTap={{ scale: 0.96, y: 2 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => {
                    engineRef.current?.setMultiplayerRole('none');
                    engineRef.current?.startMatch();
                  }}
                  className="cta-sheen sport-skew flex h-13 items-center gap-2.5 rounded-xl border border-sky-300/70 bg-gradient-to-r from-blue-600 via-sky-500 to-blue-600 px-12 font-sport-display text-xl font-bold text-white shadow-[0_5px_0_#1e3a8a,0_18px_38px_rgba(37,99,235,0.5)]"
                >
                  <Play className="h-5 w-5 fill-current" />
                  경기 시작
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={{ scale: 1.03, y: -1 }}
                  whileTap={{ scale: 0.96, y: 1 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => {
                    setMpError(null);
                    setMpOpen(true);
                  }}
                  className="sport-skew flex h-13 items-center gap-2 rounded-xl border border-emerald-400/50 bg-slate-950/90 px-6 font-sport-display text-base font-bold text-emerald-300 shadow-[0_5px_0_#064e3b,0_12px_28px_rgba(2,6,23,0.45)] backdrop-blur-xl transition-colors hover:bg-emerald-950/80 hover:text-emerald-200"
                >
                  <Radio className="h-4 w-4 text-emerald-400" />
                  친구와 멀티플레이
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Dark Broadcast Locker Room — Club Preset & Squad Customizer Modal */}
      <AnimatePresence>
        {rosterOpen ? (
          <motion.div
            key="roster-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="ds-backdrop fixed inset-0 z-40 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.92, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.94, y: 12, opacity: 0 }}
              transition={SPRING_SNAPPY}
              className="ds-modal relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6 text-white"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-sky-500 via-blue-400 to-rose-500" />
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15 text-sky-400">
                    <Users className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="sport-skew font-sport-display text-xl font-bold text-white">
                      락커룸 · 클럽 및 스쿼드 설정
                    </h2>
                    <p className="text-[11px] font-medium text-slate-400">
                      월드 클럽 프리셋을 고르거나 팀명·선수명·등번호를 실시간으로 커스텀하세요.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRosterOpen(false)}
                  aria-label="닫기"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400 transition-colors hover:bg-white/15 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Home Team Locker Panel */}
                {(() => {
                  const homePreset =
                    CLUB_PRESETS.find((c) => c.id === draftRoster.blueClubId) ?? CLUB_PRESETS[0];
                  return (
                    <div className="ds-card rounded-xl border-sky-400/25 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <ClubCrest
                            clubId={draftRoster.blueClubId}
                            primaryColor={homePreset.homeKit.badgeColor}
                            size={38}
                          />
                          <div>
                            <div className="text-[11px] font-bold tracking-wider text-sky-400">
                              홈팀 (내 팀)
                            </div>
                            <div className="mt-0.5 flex items-center gap-1">
                              <span
                                className="h-2.5 w-5 rounded-xs ring-1 ring-white/25"
                                style={{ backgroundColor: homePreset.homeKit.primary }}
                              />
                              <span
                                className="h-2.5 w-3 rounded-xs ring-1 ring-white/25"
                                style={{ backgroundColor: homePreset.homeKit.secondary }}
                              />
                              <span
                                className="h-2.5 w-2 rounded-xs ring-1 ring-white/25"
                                style={{ backgroundColor: homePreset.homeKit.trim }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Balanced 3x2 Club Crest Grid */}
                      <div className="mt-3 grid grid-cols-3 gap-1.5">
                        {CLUB_PRESETS.map((club) => {
                          const sel = draftRoster.blueClubId === club.id;
                          return (
                            <button
                              key={club.id}
                              type="button"
                              onClick={() => selectClubInModal('blue', club.id)}
                              className={`flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-bold transition-all ${
                                sel
                                  ? 'bg-sky-600 text-white shadow-md ring-1 ring-sky-300/70'
                                  : 'bg-slate-800/85 text-slate-300 hover:bg-slate-800 hover:text-white'
                              }`}
                            >
                              <ClubCrest clubId={club.id} primaryColor={club.homeKit.badgeColor} size={16} />
                              <span className="truncate">{club.shortName}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="mt-3">
                        <label className="mb-1 block text-[10px] font-bold text-slate-400">
                          팀 이름
                        </label>
                        <input
                          type="text"
                          value={draftRoster.blueTeamName}
                          maxLength={12}
                          aria-label="홈팀 이름"
                          onChange={(e) =>
                            applyRosterUpdate({ ...draftRoster, blueTeamName: e.target.value })
                          }
                          className="ds-input h-9 w-full rounded-xl px-3 text-sm font-bold"
                        />
                      </div>

                      <div className="mt-3 space-y-2">
                        {draftRoster.bluePlayers.map((p, idx) => (
                          <div key={p.id} className="flex items-center gap-2">
                            <span className="w-12 shrink-0 text-[11px] font-bold text-slate-400">
                              {ROLE_LABELS[p.role]}
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={2}
                              value={numberDrafts[p.id] ?? String(p.number)}
                              aria-label={`홈팀 ${ROLE_LABELS[p.role]} 등번호`}
                              onChange={(e) => {
                                const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                                setNumberDrafts((prev) => ({ ...prev, [p.id]: digits }));
                              }}
                              onBlur={(e) => commitPlayerNumber('bluePlayers', idx, e.target.value)}
                              className="ds-input font-sport-num h-8 w-12 shrink-0 rounded-lg px-1.5 text-center text-base font-black text-sky-400"
                            />
                            <input
                              type="text"
                              value={p.name}
                              maxLength={10}
                              aria-label={`홈팀 ${ROLE_LABELS[p.role]} 이름`}
                              onChange={(e) => handlePlayerName('bluePlayers', idx, e.target.value)}
                              className="ds-input h-8 min-w-0 flex-1 rounded-lg px-2.5 text-xs font-bold"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Away Team Locker Panel */}
                {(() => {
                  const awayPreset =
                    CLUB_PRESETS.find((c) => c.id === draftRoster.redClubId) ?? CLUB_PRESETS[1];
                  return (
                    <div className="ds-card rounded-xl border-rose-400/25 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <ClubCrest
                            clubId={draftRoster.redClubId}
                            primaryColor={awayPreset.homeKit.badgeColor}
                            size={38}
                          />
                          <div>
                            <div className="text-[11px] font-bold tracking-wider text-rose-400">
                              어웨이팀 (AI 상대)
                            </div>
                            <div className="mt-0.5 flex items-center gap-1">
                              <span
                                className="h-2.5 w-5 rounded-xs ring-1 ring-white/25"
                                style={{ backgroundColor: awayPreset.homeKit.primary }}
                              />
                              <span
                                className="h-2.5 w-3 rounded-xs ring-1 ring-white/25"
                                style={{ backgroundColor: awayPreset.homeKit.secondary }}
                              />
                              <span
                                className="h-2.5 w-2 rounded-xs ring-1 ring-white/25"
                                style={{ backgroundColor: awayPreset.homeKit.trim }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Balanced 3x2 Club Crest Grid */}
                      <div className="mt-3 grid grid-cols-3 gap-1.5">
                        {CLUB_PRESETS.map((club) => {
                          const sel = draftRoster.redClubId === club.id;
                          return (
                            <button
                              key={club.id}
                              type="button"
                              onClick={() => selectClubInModal('red', club.id)}
                              className={`flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-bold transition-all ${
                                sel
                                  ? 'bg-rose-600 text-white shadow-md ring-1 ring-rose-300/70'
                                  : 'bg-slate-800/85 text-slate-300 hover:bg-slate-800 hover:text-white'
                              }`}
                            >
                              <ClubCrest clubId={club.id} primaryColor={club.homeKit.badgeColor} size={16} />
                              <span className="truncate">{club.shortName}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="mt-3">
                        <label className="mb-1 block text-[10px] font-bold text-slate-400">
                          팀 이름
                        </label>
                        <input
                          type="text"
                          value={draftRoster.redTeamName}
                          maxLength={12}
                          aria-label="어웨이팀 이름"
                          onChange={(e) =>
                            applyRosterUpdate({ ...draftRoster, redTeamName: e.target.value })
                          }
                          className="ds-input h-9 w-full rounded-xl px-3 text-sm font-bold"
                        />
                      </div>

                      <div className="mt-3 space-y-2">
                        {draftRoster.redPlayers.map((p, idx) => (
                          <div key={p.id} className="flex items-center gap-2">
                            <span className="w-12 shrink-0 text-[11px] font-bold text-slate-400">
                              {ROLE_LABELS[p.role]}
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={2}
                              value={numberDrafts[p.id] ?? String(p.number)}
                              aria-label={`어웨이팀 ${ROLE_LABELS[p.role]} 등번호`}
                              onChange={(e) => {
                                const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                                setNumberDrafts((prev) => ({ ...prev, [p.id]: digits }));
                              }}
                              onBlur={(e) => commitPlayerNumber('redPlayers', idx, e.target.value)}
                              className="ds-input font-sport-num h-8 w-12 shrink-0 rounded-lg px-1.5 text-center text-base font-black text-rose-400"
                            />
                            <input
                              type="text"
                              value={p.name}
                              maxLength={10}
                              aria-label={`어웨이팀 ${ROLE_LABELS[p.role]} 이름`}
                              onChange={(e) => handlePlayerName('redPlayers', idx, e.target.value)}
                              className="ds-input h-8 min-w-0 flex-1 rounded-lg px-2.5 text-xs font-bold"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Matched h-11 Footer Buttons */}
              <div className="mt-5 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={resetDefaultRoster}
                  className="flex h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-slate-200 transition-colors hover:bg-white/15 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  기본값 복원
                </button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => setRosterOpen(false)}
                  className="cta-sheen flex h-11 items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 px-7 font-sport-display text-sm font-bold text-white shadow-lg"
                >
                  <Check className="h-4 w-4" />
                  적용 완료
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Dark Sports Broadcast Pause Overlay */}
      <AnimatePresence>
        {hud.phase === 'paused' ? (
          <motion.div
            key="pause-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="ds-backdrop fixed inset-0 z-30 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 18, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.92, y: 12, opacity: 0 }}
              transition={SPRING_SNAPPY}
              className="ds-modal relative w-full max-w-xs overflow-hidden rounded-2xl p-6 text-center text-white"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-sky-500 to-blue-500" />
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15 text-sky-400">
                <Pause className="h-5 w-5" />
              </div>
              <h2 className="sport-skew mt-3 font-sport-display text-2xl font-bold text-white">
                일시정지
              </h2>
              <div className="ds-card mt-3 flex flex-col items-center gap-1 rounded-xl px-3 py-2.5 text-xs font-bold">
                <div className="flex items-center justify-center gap-3">
                  <span className="truncate text-sky-300">{hud.roster.blueTeamName}</span>
                  <span className="font-sport-num text-lg font-black text-white">
                    {hud.blueScore} : {hud.redScore}
                  </span>
                  <span className="truncate text-rose-300">{hud.roster.redTeamName}</span>
                </div>
                <span className="font-sport-num text-[11px] font-bold tracking-wider text-emerald-300">
                  {hud.isOvertime ? '골든골 연장' : `남은 시간 ${formatClock(hud.timeRemaining)}`}
                </span>
              </div>
              <div className="mt-4 flex flex-col gap-2.5">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => engineRef.current?.togglePause()}
                  className="cta-sheen flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 font-sport-display text-sm font-bold text-white shadow-lg"
                >
                  <Play className="h-4 w-4 fill-current" />
                  계속하기
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => engineRef.current?.startMatch()}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/8 text-xs font-bold text-slate-100 transition-colors hover:bg-white/15"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  다시 시작
                </motion.button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.returnToTitle()}
                  className="flex h-11 w-full items-center justify-center rounded-xl border border-white/10 bg-white/4 text-xs font-bold text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  처음으로
                </button>
              </div>
              <div className="mt-4 border-t border-white/10 pt-3 text-[10px] font-bold text-slate-400">
                이동 방향키 · 질주 E · 패스 S/W/A · 슛 D · 감아차기 Z+D · 칩 Q+D
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Dark Championship Broadcast Post-Match Show (MVP + Career Streak + Quick Rematch) */}
      <AnimatePresence>
        {hud.phase === 'finished' ? (
          <motion.div
            key="result-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="ds-backdrop fixed inset-0 z-30 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 24, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              transition={SPRING_BOUNCY}
              className="ds-modal relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6 text-center text-white"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-400 via-sky-400 to-rose-400" />
              {/* Broadcast Full-Time Header */}
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="rounded-md border border-white/10 bg-white/5 px-2.5 py-0.5 text-slate-300">
                  {hud.isOvertime ? '골든골 연장 종료' : '경기 종료'} ·{' '}
                  {DIFFICULTY_CONFIGS[hud.difficulty].label}
                </span>
                <span className={`flex items-center gap-1 ${getTrophyTier(career.wins).color}`}>
                  <Trophy className="h-3.5 w-3.5" />
                  {getTrophyTier(career.wins).label}
                </span>
              </div>

              <h2
                className={`sport-skew mt-2 font-sport-display text-4xl font-bold ${
                  hud.winner === 'blue' ? 'text-amber-300' : 'text-rose-400'
                }`}
              >
                {hud.winner === 'blue' ? '승리!' : '패배'}
              </h2>

              {/* Bespoke Crest Head-to-Head Broadcast Scoreboard */}
              <div className="ds-card mt-3.5 flex items-center justify-between gap-3 rounded-xl px-4 py-3">
                <div className="flex flex-1 items-center gap-2.5">
                  <ClubCrest clubId={hud.roster.blueClubId} primaryColor={hud.blueColor} size={40} />
                  <div className="min-w-0 text-left">
                    <div className="truncate text-xs font-bold text-slate-200">
                      {hud.roster.blueTeamName}
                    </div>
                    <div className="text-[10px] font-medium text-sky-400">홈</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 px-2">
                  <span className="font-sport-num text-5xl font-black leading-none text-white">
                    {hud.blueScore}
                  </span>
                  <span className="font-sport-num text-2xl font-bold text-slate-600">:</span>
                  <span className="font-sport-num text-5xl font-black leading-none text-white">
                    {hud.redScore}
                  </span>
                </div>
                <div className="flex flex-1 items-center justify-end gap-2.5">
                  <div className="min-w-0 text-right">
                    <div className="truncate text-xs font-bold text-slate-200">
                      {hud.roster.redTeamName}
                    </div>
                    <div className="text-[10px] font-medium text-rose-400">어웨이</div>
                  </div>
                  <ClubCrest clubId={hud.roster.redClubId} primaryColor={hud.redColor} size={40} />
                </div>
              </div>

              {/* Match MVP & Career Division Progress Row */}
              <div className="mt-3 grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                {(() => {
                  const mvpIsBlue = hud.winner === 'blue';
                  const mvpPlayer = mvpIsBlue
                    ? hud.roster.bluePlayers[1]
                    : hud.roster.redPlayers[1];
                  const mvpRating = Math.min(
                    9.9,
                    8.2 +
                      (mvpIsBlue ? hud.blueScore : hud.redScore) * 0.45 +
                      (mvpIsBlue ? hud.stats.blueOnTarget : hud.stats.redOnTarget) * 0.1
                  ).toFixed(1);
                  return (
                    <div className="flex items-center gap-2.5 rounded-xl border border-amber-400/25 bg-gradient-to-r from-amber-500/12 to-slate-900/90 px-3 py-2.5">
                      <Award className="h-5 w-5 shrink-0 text-amber-400" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold text-amber-300">경기 MVP</div>
                        <div className="truncate text-xs font-bold text-white">
                          #{mvpPlayer.number} {mvpPlayer.name}
                        </div>
                      </div>
                      <span className="rounded-md bg-amber-400 px-1.5 py-0.5 font-sport-num text-sm font-black leading-none text-slate-950">
                        {mvpRating}
                      </span>
                    </div>
                  );
                })()}

                {(() => {
                  const tier = getTrophyTier(career.wins);
                  return (
                    <div className="ds-card flex flex-col justify-center rounded-xl px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[10px] font-bold text-slate-400">
                          커리어 {career.wins}승/{career.matches}전
                        </div>
                        <div className="flex items-center gap-1 rounded-md bg-orange-500/20 px-1.5 py-0.5 text-orange-300">
                          <Flame className="h-3 w-3" />
                          <span className="font-sport-num text-xs font-black">{career.streak}연승</span>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-400 to-yellow-300"
                          style={{ width: `${tier.progressPct}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[9px] font-bold text-slate-400">
                        {tier.nextLabel
                          ? `${tier.nextLabel}까지 ${tier.winsToNext}승 남음`
                          : '최고 디비전 달성!'}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Animated Spring Split Stat Bars */}
              <div className="mt-4 space-y-2 text-xs">
                <StatBar label="점유율" left={`${bluePossPct}%`} right={`${redPossPct}%`} lv={bluePossPct} rv={redPossPct} />
                <StatBar label="슈팅" left={String(hud.stats.blueShots)} right={String(hud.stats.redShots)} lv={hud.stats.blueShots} rv={hud.stats.redShots} />
                <StatBar label="유효 슈팅" left={String(hud.stats.blueOnTarget)} right={String(hud.stats.redOnTarget)} lv={hud.stats.blueOnTarget} rv={hud.stats.redOnTarget} />
                <StatBar label="특수 슛" left={String(hud.stats.bluePowerShots)} right={String(hud.stats.redPowerShots)} lv={hud.stats.bluePowerShots} rv={hud.stats.redPowerShots} />
              </div>

              {/* Quick Difficulty Rematch Selector with Clear Label */}
              <div className="mt-4 flex flex-col items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-400">다음 경기 난이도</span>
                <div className="flex items-center gap-1.5">
                  {(['amateur', 'pro', 'worldclass'] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => engineRef.current?.setDifficulty(d)}
                      className={`h-9 rounded-xl px-3.5 text-xs font-bold transition-colors ${
                        hud.difficulty === d
                          ? 'bg-amber-400 text-slate-950 shadow'
                          : 'border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {DIFFICULTY_CONFIGS[d].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => engineRef.current?.returnToTitle()}
                  className="h-12 rounded-xl border border-white/15 bg-white/8 text-xs font-bold text-slate-100 transition-colors hover:bg-white/15"
                >
                  처음으로
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => engineRef.current?.startMatch()}
                  className="cta-sheen flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-blue-600 font-sport-display text-base font-bold text-white shadow-[0_4px_0_#1e3a8a]"
                >
                  <RotateCcw className="h-4 w-4" />
                  다시 경기
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      {/* Real-Time Friend Multiplayer Lobby Modal */}
      <MultiplayerModal
        open={mpOpen}
        onClose={() => setMpOpen(false)}
        user={user}
        onGoogleLogin={handleGoogleLogin}
        transport={mpSessionRef.current?.transport ?? 'local'}
        role={mpRole}
        room={mpRoom}
        errorMsg={mpError}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onLeaveRoom={handleLeaveRoom}
        onCycleClub={handleMpCycleClub}
        onToggleReady={handleMpToggleReady}
        onChangeDuration={handleMpDuration}
      />

      {/* Dedicated Sports Broadcast Auth / Login Modal */}
      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        user={user}
        onGoogleLogin={handleGoogleLogin}
        onLogout={handleGoogleLogout}
      />

      {/* Peer Disconnect Recovery Modal */}
      <DisconnectModal open={peerDisconnected} onReturnLobby={handleDisconnectReturn} />
    </div>
  );
}

function KeyRow({
  label,
  keys,
  accent = 'text-white',
}: {
  label: string;
  keys: string;
  accent?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-slate-300">{label}</span>
      <kbd className={`ds-kbd ${accent}`}>{keys}</kbd>
    </div>
  );
}

function StatBar({
  label,
  left,
  right,
  lv,
  rv,
}: {
  label: string;
  left: string;
  right: string;
  lv: number;
  rv: number;
}) {
  const total = lv + rv;
  const pct = total > 0 ? Math.round((lv / total) * 100) : 50;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="font-sport-num text-base font-extrabold leading-none text-sky-400">
          {left}
        </span>
        <span className="font-bold text-slate-400">{label}</span>
        <span className="font-sport-num text-base font-extrabold leading-none text-rose-400">
          {right}
        </span>
      </div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <motion.div
          initial={{ width: '50%' }}
          animate={{ width: `${pct}%` }}
          transition={SPRING_SNAPPY}
          className="h-full bg-sky-500"
        />
        <motion.div
          initial={{ width: '50%' }}
          animate={{ width: `${100 - pct}%` }}
          transition={SPRING_SNAPPY}
          className="h-full bg-rose-500"
        />
      </div>
    </div>
  );
}

export default App;
