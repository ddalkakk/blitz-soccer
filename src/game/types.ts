export type TeamId = 'blue' | 'red';

export type Difficulty = 'amateur' | 'pro' | 'worldclass';

export type GamePhase =
  | 'title'
  | 'kickoff'
  | 'playing'
  | 'goal'
  | 'paused'
  | 'finished';

export type PlayerRole = 'gk' | 'forward' | 'midfielder';

export type MatchDurationOption = 30 | 90;

export type ShotKind = 'normal' | 'power' | 'timed' | 'finesse' | 'chip';

export type TacticalMentality = 'defend' | 'balanced' | 'attack';

export interface KitPalette {
  primary: string;
  secondary: string;
  trim: string;
  shorts: string;
  socks: string;
  sockStripe: string;
  badgeColor: string;
  isLight: boolean;
}

export interface PlayerRosterEntry {
  id: string;
  role: PlayerRole;
  name: string;
  number: number;
}

export interface ClubPreset {
  id: string;
  name: string;
  shortName: string;
  homeKit: KitPalette;
  awayKit: KitPalette;
  players: Array<{ role: PlayerRole; name: string; number: number }>;
}

export const CLUB_PRESETS: ClubPreset[] = [
  {
    id: 'tottenham',
    name: '토트넘 홋스퍼',
    shortName: '토트넘',
    homeKit: {
      primary: '#f8fafc',
      secondary: '#e2e8f0',
      trim: '#0f172a',
      shorts: '#0f172a',
      socks: '#f8fafc',
      sockStripe: '#0f172a',
      badgeColor: '#1e3a8a',
      isLight: true,
    },
    awayKit: {
      primary: '#1e293b',
      secondary: '#0f172a',
      trim: '#38bdf8',
      shorts: '#0f172a',
      socks: '#1e293b',
      sockStripe: '#38bdf8',
      badgeColor: '#38bdf8',
      isLight: false,
    },
    players: [
      { role: 'gk', name: '비카리오', number: 13 },
      { role: 'forward', name: '손흥민', number: 7 },
      { role: 'midfielder', name: '매디슨', number: 10 },
    ],
  },
  {
    id: 'mancity',
    name: '맨체스터 시티',
    shortName: '맨시티',
    homeKit: {
      primary: '#38bdf8',
      secondary: '#0ea5e9',
      trim: '#ffffff',
      shorts: '#ffffff',
      socks: '#38bdf8',
      sockStripe: '#0f172a',
      badgeColor: '#0284c7',
      isLight: false,
    },
    awayKit: {
      primary: '#1e1b4b',
      secondary: '#312e81',
      trim: '#facc15',
      shorts: '#1e1b4b',
      socks: '#1e1b4b',
      sockStripe: '#facc15',
      badgeColor: '#4f46e5',
      isLight: false,
    },
    players: [
      { role: 'gk', name: '에데르송', number: 31 },
      { role: 'forward', name: '홀란드', number: 9 },
      { role: 'midfielder', name: '더 브라위너', number: 17 },
    ],
  },
  {
    id: 'realmadrid',
    name: '레알 마드리드',
    shortName: '레알',
    homeKit: {
      primary: '#ffffff',
      secondary: '#f1f5f9',
      trim: '#eab308',
      shorts: '#ffffff',
      socks: '#ffffff',
      sockStripe: '#eab308',
      badgeColor: '#d97706',
      isLight: true,
    },
    awayKit: {
      primary: '#f97316',
      secondary: '#ea580c',
      trim: '#0f172a',
      shorts: '#0f172a',
      socks: '#f97316',
      sockStripe: '#0f172a',
      badgeColor: '#ea580c',
      isLight: false,
    },
    players: [
      { role: 'gk', name: '쿠르투아', number: 1 },
      { role: 'forward', name: '비니시우스', number: 7 },
      { role: 'midfielder', name: '벨링엄', number: 5 },
    ],
  },
  {
    id: 'barcelona',
    name: 'FC 바르셀로나',
    shortName: '바르사',
    homeKit: {
      primary: '#1d4ed8',
      secondary: '#be123c',
      trim: '#facc15',
      shorts: '#1e3a8a',
      socks: '#1d4ed8',
      sockStripe: '#be123c',
      badgeColor: '#be123c',
      isLight: false,
    },
    awayKit: {
      primary: '#0f172a',
      secondary: '#1e293b',
      trim: '#ef4444',
      shorts: '#0f172a',
      socks: '#0f172a',
      sockStripe: '#ef4444',
      badgeColor: '#ef4444',
      isLight: false,
    },
    players: [
      { role: 'gk', name: '테어 슈테겐', number: 1 },
      { role: 'forward', name: '레반도프스키', number: 9 },
      { role: 'midfielder', name: '라민 야말', number: 19 },
    ],
  },
  {
    id: 'bayern',
    name: '바이에른 뮌헨',
    shortName: '바이에른',
    homeKit: {
      primary: '#dc2626',
      secondary: '#b91c1c',
      trim: '#ffffff',
      shorts: '#dc2626',
      socks: '#dc2626',
      sockStripe: '#ffffff',
      badgeColor: '#dc2626',
      isLight: false,
    },
    awayKit: {
      primary: '#111827',
      secondary: '#1f2937',
      trim: '#22c55e',
      shorts: '#111827',
      socks: '#111827',
      sockStripe: '#22c55e',
      badgeColor: '#16a34a',
      isLight: false,
    },
    players: [
      { role: 'gk', name: '노이어', number: 1 },
      { role: 'forward', name: '해리 케인', number: 9 },
      { role: 'midfielder', name: '무시알라', number: 42 },
    ],
  },
  {
    id: 'psg',
    name: '파리 생제르맹',
    shortName: 'PSG',
    homeKit: {
      primary: '#1e293b',
      secondary: '#e11d48',
      trim: '#ffffff',
      shorts: '#0f172a',
      socks: '#1e293b',
      sockStripe: '#e11d48',
      badgeColor: '#e11d48',
      isLight: false,
    },
    awayKit: {
      primary: '#f8fafc',
      secondary: '#e2e8f0',
      trim: '#e11d48',
      shorts: '#f8fafc',
      socks: '#f8fafc',
      sockStripe: '#e11d48',
      badgeColor: '#e11d48',
      isLight: true,
    },
    players: [
      { role: 'gk', name: '돈나룸마', number: 99 },
      { role: 'forward', name: '이강인', number: 19 },
      { role: 'midfielder', name: '뎀벨레', number: 10 },
    ],
  },
];

export interface RosterConfig {
  blueClubId: string;
  redClubId: string;
  blueTeamName: string;
  redTeamName: string;
  bluePlayers: PlayerRosterEntry[];
  redPlayers: PlayerRosterEntry[];
}

export function getClubById(id: string): ClubPreset {
  return CLUB_PRESETS.find((c) => c.id === id) ?? CLUB_PRESETS[0];
}

export function resolveTeamKits(blueClubId: string, redClubId: string): {
  blueKit: KitPalette;
  redKit: KitPalette;
} {
  const home = getClubById(blueClubId);
  const away = getClubById(redClubId);
  const clash =
    home.id === away.id ||
    (home.homeKit.isLight && away.homeKit.isLight) ||
    home.homeKit.primary === away.homeKit.primary;
  return {
    blueKit: home.homeKit,
    redKit: clash ? away.awayKit : away.homeKit,
  };
}

export function buildRosterFromClubs(blueClubId: string, redClubId: string): RosterConfig {
  const blueClub = getClubById(blueClubId);
  const redClub = getClubById(redClubId);
  return {
    blueClubId: blueClub.id,
    redClubId: redClub.id,
    blueTeamName: blueClub.name,
    redTeamName: redClub.name,
    bluePlayers: [
      { id: 'blue-gk', ...blueClub.players[0] },
      { id: 'blue-fw', ...blueClub.players[1] },
      { id: 'blue-mid', ...blueClub.players[2] },
    ],
    redPlayers: [
      { id: 'red-gk', ...redClub.players[0] },
      { id: 'red-fw', ...redClub.players[1] },
      { id: 'red-mid', ...redClub.players[2] },
    ],
  };
}

export const ROSTER_STORAGE_KEY = 'blitz_soccer_roster_v2';

export const DEFAULT_ROSTER: RosterConfig = buildRosterFromClubs('tottenham', 'mancity');

export function loadSavedRoster(): RosterConfig {
  try {
    const raw = window.localStorage.getItem(ROSTER_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_ROSTER);
    const parsed = JSON.parse(raw) as Partial<RosterConfig>;
    if (
      typeof parsed.blueTeamName === 'string' &&
      typeof parsed.redTeamName === 'string' &&
      Array.isArray(parsed.bluePlayers) &&
      parsed.bluePlayers.length === 3 &&
      Array.isArray(parsed.redPlayers) &&
      parsed.redPlayers.length === 3
    ) {
      const blueClubId = typeof parsed.blueClubId === 'string' ? parsed.blueClubId : DEFAULT_ROSTER.blueClubId;
      const redClubId = typeof parsed.redClubId === 'string' ? parsed.redClubId : DEFAULT_ROSTER.redClubId;
      const fallback = buildRosterFromClubs(blueClubId, redClubId);
      return {
        blueClubId,
        redClubId,
        blueTeamName: parsed.blueTeamName.trim() || fallback.blueTeamName,
        redTeamName: parsed.redTeamName.trim() || fallback.redTeamName,
        bluePlayers: parsed.bluePlayers.map((p, idx) => ({
          id: fallback.bluePlayers[idx].id,
          role: fallback.bluePlayers[idx].role,
          name: (p.name || '').trim() || fallback.bluePlayers[idx].name,
          number: Math.max(1, Math.min(99, Math.floor(Number(p.number) || fallback.bluePlayers[idx].number))),
        })),
        redPlayers: parsed.redPlayers.map((p, idx) => ({
          id: fallback.redPlayers[idx].id,
          role: fallback.redPlayers[idx].role,
          name: (p.name || '').trim() || fallback.redPlayers[idx].name,
          number: Math.max(1, Math.min(99, Math.floor(Number(p.number) || fallback.redPlayers[idx].number))),
        })),
      };
    }
  } catch {
    // Ignore parse error
  }
  return structuredClone(DEFAULT_ROSTER);
}

export function saveRoster(roster: RosterConfig): void {
  try {
    window.localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(roster));
  } catch {
    // Ignore quota errors
  }
}

export interface MatchStats {
  blueShots: number;
  redShots: number;
  blueOnTarget: number;
  redOnTarget: number;
  bluePowerShots: number;
  redPowerShots: number;
  blueTackles: number;
  redTackles: number;
  bluePossessionTime: number;
  redPossessionTime: number;
}

export interface GoalBannerInfo {
  team: TeamId;
  teamName: string;
  scorerName: string;
  scorerNumber: number;
  shotKind: ShotKind;
  isGoldenGoal: boolean;
}

export interface ScreenCallout {
  id: number;
  text: string;
  color: string;
  xPct: number;
  yPct: number;
}

export interface RadarPlayerDot {
  id: string;
  team: TeamId;
  role: PlayerRole;
  nx: number; // 0..1 across pitch length (-halfX..+halfX)
  nz: number; // 0..1 across pitch depth (-halfZ..+halfZ)
  isActive: boolean;
  hasBall: boolean;
}

export interface RadarSnapshot {
  players: RadarPlayerDot[];
  ballNx: number;
  ballNz: number;
}

export interface ActivePlayerHud {
  name: string;
  number: number;
  stamina: number;
  isSprinting: boolean;
  chargeRatio: number;
  isCharging: boolean;
  skillCooldownRatio: number; // 0 = ready, 1 = just used
}

export interface HudSnapshot {
  phase: GamePhase;
  difficulty: Difficulty;
  matchDuration: MatchDurationOption;
  tactics: TacticalMentality;
  roster: RosterConfig;
  blueColor: string;
  redColor: string;
  blueScore: number;
  redScore: number;
  timeRemaining: number;
  isOvertime: boolean;
  goalBanner: GoalBannerInfo | null;
  callout: ScreenCallout | null;
  activeTag: { name: string; number: number; xPct: number; yPct: number } | null;
  activePlayer: ActivePlayerHud | null;
  radar: RadarSnapshot;
  fps: number;
  stats: MatchStats;
  muted: boolean;
  winner: TeamId | null;
}

// 1.5x Expanded International-Ratio 3D Pitch (64m x 40m; Y is UP)
export const FIELD = {
  halfX: 32,
  halfZ: 20,
  width: 64,
  depth: 40,
  goalHalfZ: 4.9,
  goalHeight: 3.5,
  goalDepth: 3.2,
  postRadius: 0.14,
  cornerBevel: 1.6,
} as const;

export const MATCH_DURATION: MatchDurationOption = 90;

export interface DifficultyConfig {
  label: string;
  aiSpeedScale: number;
  aiThinkInterval: number;
  gkSpeedScale: number;
  gkDiveReach: number;
  aiShootAccuracy: number;
  aiShotCooldown: number;
  aiTackleChance: number;
  aiFinesseChance: number;
}

export const DIFFICULTY_CONFIGS: Record<Difficulty, DifficultyConfig> = {
  amateur: {
    label: '아마추어',
    aiSpeedScale: 0.68,
    aiThinkInterval: 0.34,
    gkSpeedScale: 0.50,
    gkDiveReach: 0.85,
    aiShootAccuracy: 0.58,
    aiShotCooldown: 1.4,
    aiTackleChance: 0.008,
    aiFinesseChance: 0.10,
  },
  pro: {
    label: '프로',
    aiSpeedScale: 0.94,
    aiThinkInterval: 0.12,
    gkSpeedScale: 0.92,
    gkDiveReach: 2.5,
    aiShootAccuracy: 0.84,
    aiShotCooldown: 0.78,
    aiTackleChance: 0.028,
    aiFinesseChance: 0.35,
  },
  worldclass: {
    label: '월드클래스',
    aiSpeedScale: 1.04,
    aiThinkInterval: 0.06,
    gkSpeedScale: 1.08,
    gkDiveReach: 3.1,
    aiShootAccuracy: 0.95,
    aiShotCooldown: 0.58,
    aiTackleChance: 0.048,
    aiFinesseChance: 0.55,
  },
};
