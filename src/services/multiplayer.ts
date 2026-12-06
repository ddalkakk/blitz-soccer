import {
  ref,
  set,
  get,
  update,
  onValue,
  onDisconnect,
  remove,
  Unsubscribe,
} from 'firebase/database';
import { getFirebaseDb, isFirebaseDbConfigured } from './firebase';
import { GoalBannerInfo, GamePhase, MatchDurationOption, MatchStats, TeamId } from '../game/types';

export type MultiplayerRole = 'none' | 'host' | 'guest';

export interface LobbyPlayerSlot {
  uid: string;
  name: string;
  photoURL: string | null;
  clubId: string;
  ready: boolean;
  lastSeen: number;
}

export interface RoomData {
  code: string;
  status: 'lobby' | 'playing' | 'finished';
  matchDuration: MatchDurationOption;
  host: LobbyPlayerSlot;
  guest: LobbyPlayerSlot | null;
  createdAt: number;
}

export interface RemoteInputState {
  ix: number;
  iz: number;
  sprint: boolean;
  shootCharging: boolean;
  shootRelease: boolean;
  shootKind: 'normal' | 'finesse' | 'chip';
  passSeq: number;
  throughSeq: number;
  lobSeq: number;
  skillSeq: number;
  switchSeq: number;
  t: number;
}

export interface NetPlayerState {
  id: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  fx: number;
  fz: number;
  stamina: number;
  slideTimer: number;
  skillTimer: number;
  diveTimer: number;
  diveDir: number;
  stunTimer: number;
  kickAnimTimer: number;
}

export interface NetSyncState {
  t: number;
  phase: GamePhase;
  blueScore: number;
  redScore: number;
  timeRemaining: number;
  isOvertime: boolean;
  winner: TeamId | null;
  activeBlueId: string;
  activeRedId: string;
  goalBanner: GoalBannerInfo | null;
  stats: MatchStats;
  ball: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    ownerId: string | null;
    fireTimer: number;
    curveTimer: number;
  };
  players: NetPlayerState[];
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOCAL_ROOM_PREFIX = 'blitz_mp_room_';
const CHANNEL_NAME = 'blitz_soccer_mp_v1';

export function generateRoomCode(len = 4): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

/**
 * Dual-transport real-time multiplayer client:
 * - Uses Firebase Realtime Database when VITE_FIREBASE_DATABASE_URL is configured (works across internet on Vercel).
 * - Falls back seamlessly to BroadcastChannel + localStorage for zero-config local multi-tab testing!
 */
export class MultiplayerSession {
  public role: MultiplayerRole = 'none';
  public code: string | null = null;
  public readonly transport: 'firebase' | 'local';

  private channel: BroadcastChannel | null = null;
  private unsubs: Unsubscribe[] = [];
  private heartbeatTimer: number | null = null;
  private disconnectCheckTimer: number | null = null;
  private lastPeerSeen = 0;

  private onRoomUpdate?: (room: RoomData | null) => void;
  private onGuestInput?: (input: RemoteInputState) => void;
  private onStateSync?: (state: NetSyncState) => void;
  private onPeerDisconnected?: () => void;

  constructor() {
    this.transport = isFirebaseDbConfigured && getFirebaseDb() ? 'firebase' : 'local';
  }

  public setHandlers(handlers: {
    onRoomUpdate?: (room: RoomData | null) => void;
    onGuestInput?: (input: RemoteInputState) => void;
    onStateSync?: (state: NetSyncState) => void;
    onPeerDisconnected?: () => void;
  }): void {
    this.onRoomUpdate = handlers.onRoomUpdate;
    this.onGuestInput = handlers.onGuestInput;
    this.onStateSync = handlers.onStateSync;
    this.onPeerDisconnected = handlers.onPeerDisconnected;
  }

  public async createRoom(
    host: Omit<LobbyPlayerSlot, 'ready' | 'lastSeen'>,
    matchDuration: MatchDurationOption
  ): Promise<RoomData> {
    await this.leaveRoom();
    const code = generateRoomCode(4);
    const now = Date.now();
    const room: RoomData = {
      code,
      status: 'lobby',
      matchDuration,
      host: { ...host, ready: false, lastSeen: now },
      guest: null,
      createdAt: now,
    };

    this.role = 'host';
    this.code = code;
    this.lastPeerSeen = now;

    if (this.transport === 'firebase') {
      const db = getFirebaseDb()!;
      const roomRef = ref(db, `rooms/${code}`);
      await set(roomRef, room);
      onDisconnect(roomRef).remove();
      this.attachFirebaseListeners(code);
    } else {
      this.writeLocalRoom(room);
      this.attachLocalChannel(code);
      this.broadcastLocal({ type: 'room', code, room });
    }

    this.startHeartbeat();
    this.onRoomUpdate?.(room);
    return room;
  }

  public async joinRoom(
    rawCode: string,
    guest: Omit<LobbyPlayerSlot, 'ready' | 'lastSeen'>
  ): Promise<RoomData> {
    await this.leaveRoom();
    const code = rawCode.trim().toUpperCase();
    if (code.length < 4) {
      throw new Error('초대 코드는 4자리 이상 입력해주세요.');
    }

    const now = Date.now();
    const guestSlot: LobbyPlayerSlot = { ...guest, ready: false, lastSeen: now };

    if (this.transport === 'firebase') {
      const db = getFirebaseDb()!;
      const roomRef = ref(db, `rooms/${code}`);
      const snap = await get(roomRef);
      if (!snap.exists()) {
        throw new Error('존재하지 않는 방 코드입니다.');
      }
      const existing = snap.val() as RoomData;
      if (existing.guest && existing.guest.uid !== guest.uid) {
        throw new Error('이미 정원이 가득 찬 방입니다.');
      }
      await update(roomRef, { guest: guestSlot });
      onDisconnect(ref(db, `rooms/${code}/guest`)).remove();

      this.role = 'guest';
      this.code = code;
      this.lastPeerSeen = now;
      this.attachFirebaseListeners(code);
      this.startHeartbeat();
      const updated = { ...existing, guest: guestSlot };
      this.onRoomUpdate?.(updated);
      return updated;
    } else {
      const existing = this.readLocalRoom(code);
      if (!existing) {
        throw new Error('존재하지 않는 방 코드입니다. (같은 브라우저의 다른 탭에서 방을 먼저 만들어주세요)');
      }
      if (existing.guest && existing.guest.uid !== guest.uid) {
        throw new Error('이미 정원이 가득 찬 방입니다.');
      }
      const updated: RoomData = { ...existing, guest: guestSlot };
      this.writeLocalRoom(updated);
      this.role = 'guest';
      this.code = code;
      this.lastPeerSeen = now;
      this.attachLocalChannel(code);
      this.broadcastLocal({ type: 'room', code, room: updated });
      this.startHeartbeat();
      this.onRoomUpdate?.(updated);
      return updated;
    }
  }

  public async updateMySlot(patch: Partial<Pick<LobbyPlayerSlot, 'clubId' | 'ready' | 'name'>>): Promise<void> {
    if (!this.code || this.role === 'none') return;
    const slotKey = this.role === 'host' ? 'host' : 'guest';

    if (this.transport === 'firebase') {
      const db = getFirebaseDb()!;
      await update(ref(db, `rooms/${this.code}/${slotKey}`), {
        ...patch,
        lastSeen: Date.now(),
      });
    } else {
      const room = this.readLocalRoom(this.code);
      if (!room) return;
      if (slotKey === 'host') {
        room.host = { ...room.host, ...patch, lastSeen: Date.now() };
      } else if (room.guest) {
        room.guest = { ...room.guest, ...patch, lastSeen: Date.now() };
      }
      this.writeLocalRoom(room);
      this.broadcastLocal({ type: 'room', code: this.code, room });
      this.onRoomUpdate?.(room);
    }
  }

  public async setRoomStatus(status: RoomData['status'], matchDuration?: MatchDurationOption): Promise<void> {
    if (!this.code || this.role !== 'host') return;
    if (this.transport === 'firebase') {
      const db = getFirebaseDb()!;
      const payload: Record<string, unknown> = { status };
      if (matchDuration) payload.matchDuration = matchDuration;
      await update(ref(db, `rooms/${this.code}`), payload);
    } else {
      const room = this.readLocalRoom(this.code);
      if (!room) return;
      room.status = status;
      if (matchDuration) room.matchDuration = matchDuration;
      this.writeLocalRoom(room);
      this.broadcastLocal({ type: 'room', code: this.code, room });
      this.onRoomUpdate?.(room);
    }
  }

  public sendGuestInput(input: RemoteInputState): void {
    if (!this.code || this.role !== 'guest') return;
    if (this.transport === 'firebase') {
      const db = getFirebaseDb()!;
      void set(ref(db, `rooms/${this.code}/guestInput`), input);
    } else {
      this.broadcastLocal({ type: 'guestInput', code: this.code, input });
    }
  }

  public sendHostState(state: NetSyncState): void {
    if (!this.code || this.role !== 'host') return;
    if (this.transport === 'firebase') {
      const db = getFirebaseDb()!;
      void set(ref(db, `rooms/${this.code}/state`), state);
    } else {
      this.broadcastLocal({ type: 'state', code: this.code, state });
    }
  }

  public async leaveRoom(): Promise<void> {
    const prevCode = this.code;
    const prevRole = this.role;

    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.disconnectCheckTimer !== null) {
      window.clearInterval(this.disconnectCheckTimer);
      this.disconnectCheckTimer = null;
    }

    for (const unsub of this.unsubs) unsub();
    this.unsubs = [];

    if (prevCode && prevRole !== 'none') {
      if (this.transport === 'firebase') {
        const db = getFirebaseDb();
        if (db) {
          try {
            if (prevRole === 'host') {
              await remove(ref(db, `rooms/${prevCode}`));
            } else {
              await remove(ref(db, `rooms/${prevCode}/guest`));
            }
          } catch {
            // Ignore cleanup errors
          }
        }
      } else {
        if (prevRole === 'host') {
          try {
            window.localStorage.removeItem(LOCAL_ROOM_PREFIX + prevCode);
          } catch {
            // Ignore
          }
          this.broadcastLocal({ type: 'leave', code: prevCode, role: 'host' });
        } else {
          const room = this.readLocalRoom(prevCode);
          if (room) {
            room.guest = null;
            this.writeLocalRoom(room);
            this.broadcastLocal({ type: 'room', code: prevCode, room });
          }
          this.broadcastLocal({ type: 'leave', code: prevCode, role: 'guest' });
        }
      }
    }

    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }

    this.role = 'none';
    this.code = null;
  }

  private attachFirebaseListeners(code: string): void {
    const db = getFirebaseDb()!;
    const roomUnsub = onValue(ref(db, `rooms/${code}`), (snap) => {
      if (!snap.exists()) {
        if (this.role === 'guest') {
          this.onPeerDisconnected?.();
        }
        this.onRoomUpdate?.(null);
        return;
      }
      const room = snap.val() as RoomData;
      const peer = this.role === 'host' ? room.guest : room.host;
      if (peer) {
        this.lastPeerSeen = Date.now();
      } else if (this.role === 'host' && room.status === 'playing') {
        this.onPeerDisconnected?.();
      }
      this.onRoomUpdate?.(room);
    });
    this.unsubs.push(roomUnsub);

    if (this.role === 'host') {
      const inputUnsub = onValue(ref(db, `rooms/${code}/guestInput`), (snap) => {
        if (snap.exists()) {
          this.lastPeerSeen = Date.now();
          this.onGuestInput?.(snap.val() as RemoteInputState);
        }
      });
      this.unsubs.push(inputUnsub);
    } else {
      const stateUnsub = onValue(ref(db, `rooms/${code}/state`), (snap) => {
        if (snap.exists()) {
          this.lastPeerSeen = Date.now();
          this.onStateSync?.(snap.val() as NetSyncState);
        }
      });
      this.unsubs.push(stateUnsub);
    }
  }

  private attachLocalChannel(code: string): void {
    if (typeof BroadcastChannel === 'undefined') return;
    this.channel = new BroadcastChannel(CHANNEL_NAME);
    this.channel.onmessage = (ev: MessageEvent) => {
      const msg = ev.data as {
        type: string;
        code: string;
        room?: RoomData;
        input?: RemoteInputState;
        state?: NetSyncState;
        role?: MultiplayerRole;
      };
      if (!msg || msg.code !== code) return;

      if (msg.type === 'room' && msg.room) {
        this.lastPeerSeen = Date.now();
        this.onRoomUpdate?.(msg.room);
      } else if (msg.type === 'guestInput' && msg.input && this.role === 'host') {
        this.lastPeerSeen = Date.now();
        this.onGuestInput?.(msg.input);
      } else if (msg.type === 'state' && msg.state && this.role === 'guest') {
        this.lastPeerSeen = Date.now();
        this.onStateSync?.(msg.state);
      } else if (msg.type === 'leave' && msg.role !== this.role) {
        this.onPeerDisconnected?.();
      } else if (msg.type === 'ping' && msg.role !== this.role) {
        this.lastPeerSeen = Date.now();
      }
    };
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.code || this.role === 'none') return;
      if (this.transport === 'firebase') {
        const db = getFirebaseDb();
        if (db) {
          const slotKey = this.role === 'host' ? 'host' : 'guest';
          void update(ref(db, `rooms/${this.code}/${slotKey}`), { lastSeen: Date.now() });
        }
      } else {
        this.broadcastLocal({ type: 'ping', code: this.code, role: this.role });
      }
    }, 2000);

    this.disconnectCheckTimer = window.setInterval(() => {
      if (!this.code || this.role === 'none') return;
      const room = this.transport === 'local' ? this.readLocalRoom(this.code) : null;
      const inActiveMatch = room ? room.status === 'playing' : false;
      if (inActiveMatch && Date.now() - this.lastPeerSeen > 7500) {
        this.onPeerDisconnected?.();
      }
    }, 2500);
  }

  private broadcastLocal(payload: unknown): void {
    this.channel?.postMessage(payload);
  }

  private writeLocalRoom(room: RoomData): void {
    try {
      window.localStorage.setItem(LOCAL_ROOM_PREFIX + room.code, JSON.stringify(room));
    } catch {
      // Ignore quota
    }
  }

  private readLocalRoom(code: string): RoomData | null {
    try {
      const raw = window.localStorage.getItem(LOCAL_ROOM_PREFIX + code);
      return raw ? (JSON.parse(raw) as RoomData) : null;
    } catch {
      return null;
    }
  }
}
