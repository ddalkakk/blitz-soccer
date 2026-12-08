import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  LogOut,
  PlusCircle,
  Radio,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { ClubCrest } from './ClubCrest';
import { CLUB_PRESETS, MatchDurationOption } from '../game/types';
import { UserProfile } from '../services/firebase';
import { MultiplayerRole, RoomData } from '../services/multiplayer';

interface MultiplayerModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile | null;
  onGoogleLogin: () => Promise<void>;
  transport: 'firebase' | 'local';
  role: MultiplayerRole;
  room: RoomData | null;
  errorMsg: string | null;
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (code: string) => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onCycleClub: (delta: number) => void;
  onToggleReady: () => void;
  onChangeDuration: (dur: MatchDurationOption) => void;
}

const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 540, damping: 32, mass: 0.68 };

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  open,
  onClose,
  user,
  onGoogleLogin,
  transport,
  role,
  room,
  errorMsg,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onCycleClub,
  onToggleReady,
  onChangeDuration,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleCopy = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
    } catch {
      // Fallback for non-HTTPS contexts
      const el = document.createElement('textarea');
      el.value = room.code;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleCreate = async () => {
    setBusy(true);
    try {
      await onCreateRoom();
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    try {
      await onJoinRoom(joinCode.trim().toUpperCase());
    } finally {
      setBusy(false);
    }
  };

  const mySlot = room ? (role === 'host' ? room.host : room.guest) : null;
  const hostClub = CLUB_PRESETS.find((c) => c.id === room?.host.clubId) ?? CLUB_PRESETS[0];
  const guestClub = CLUB_PRESETS.find((c) => c.id === room?.guest?.clubId) ?? CLUB_PRESETS[1];

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="mp-modal"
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
            <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-400 via-sky-400 to-blue-500" />
            {/* Header */}
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-400">
                  <Radio className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="sport-skew font-sport-display text-xl font-bold text-white">
                      친구와 실시간 멀티플레이
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        transport === 'firebase'
                          ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                          : 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/40'
                      }`}
                    >
                      <Wifi className="h-3 w-3" />
                      {transport === 'firebase' ? '실시간 온라인 서버' : '로컬 멀티 탭 모드'}
                    </span>
                  </div>
                  <p className="text-[11px] font-medium text-slate-400">
                    방 초대 코드를 친구에게 공유하고 1대1 실시간 3D 대결을 펼쳐보세요.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="닫기"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400 transition-colors hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Profile Banner */}
            <div className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/80 px-4 py-2.5">
              {user ? (
                <div className="flex items-center gap-2.5">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName}
                      className="h-8 w-8 rounded-full ring-2 ring-sky-400/60"
                    />
                  ) : (
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-600 text-xs font-bold">
                      {user.displayName.charAt(0)}
                    </div>
                  )}
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      {user.displayName}
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-sky-300">
                        {user.isDemo ? '데모 계정' : 'Google 인증됨'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      멀티플레이 닉네임으로 자동 연동됩니다.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="text-xs text-slate-300">
                    구글 로그인 시 내 프로필 이름과 사진이 멀티플레이 로비에 표시됩니다.
                  </div>
                  <button
                    type="button"
                    onClick={() => void onGoogleLogin()}
                    className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-slate-900 shadow hover:bg-slate-100"
                  >
                    Google 로그인
                  </button>
                </div>
              )}
            </div>

            {errorMsg ? (
              <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-300">
                {errorMsg}
              </div>
            ) : null}

            {/* Step 1 / Step 2 Animated Content */}
            <AnimatePresence mode="wait">
            {!room ? (
              <motion.div
                key="mp-step-entry"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={SPRING_SNAPPY}
                className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
              >
                {/* Create Room Card */}
                <div className="ds-card flex flex-col justify-between rounded-xl border-sky-400/25 p-5">
                  <div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                      <PlusCircle className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 font-sport-display text-lg font-bold text-white">
                      방 만들기 (호스트)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      4자리 초대 코드를 발급받아 친구에게 공유하세요. 호스트가 홈팀(블루)을 조종합니다.
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    disabled={busy}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => void handleCreate()}
                    className="cta-sheen mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 font-sport-display text-sm font-bold text-white shadow-lg disabled:opacity-50"
                  >
                    <PlusCircle className="h-4 w-4" />
                    초대 코드 생성하기
                  </motion.button>
                </div>

                {/* Join Room Card */}
                <form
                  onSubmit={(e) => void handleJoin(e)}
                  className="ds-card flex flex-col justify-between rounded-xl border-emerald-400/25 p-5"
                >
                  <div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                      <Users className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 font-sport-display text-lg font-bold text-white">
                      방 참여하기 (게스트)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      친구에게 받은 4자리 초대 코드를 입력해 대기실에 합류하세요. 어웨이팀(레드)을 조종합니다.
                    </p>
                    <input
                      type="text"
                      value={joinCode}
                      maxLength={6}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      placeholder="초대 코드 (예: A7K9)"
                      aria-label="방 초대 코드 입력"
                      className="ds-input font-sport-num mt-3 h-11 w-full rounded-xl px-4 text-center text-xl font-black tracking-[0.22em] text-emerald-300 uppercase placeholder:font-sport-ui placeholder:text-xs placeholder:font-medium placeholder:tracking-normal placeholder:text-slate-500"
                    />
                  </div>
                  <motion.button
                    type="submit"
                    disabled={busy || joinCode.trim().length < 4}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.97 }}
                    className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 font-sport-display text-sm font-bold text-slate-950 shadow-lg disabled:opacity-45"
                  >
                    방 입장하기
                  </motion.button>
                </form>
              </motion.div>
            ) : (
              /* Step 2: Live Room Waiting Lobby */
              <motion.div
                key="mp-step-lobby"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={SPRING_SNAPPY}
                className="mt-4 space-y-4"
              >
                {/* Cleanly Separated Invite Code Banner & Match Time Row */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-gradient-to-r from-amber-500/15 via-slate-900 to-slate-900 px-4 py-3">
                    <div>
                      <div className="text-[10px] font-bold tracking-wider text-amber-300">
                        방 초대 코드
                      </div>
                      <div className="font-sport-num text-3xl font-black leading-none tracking-[0.24em] text-white">
                        {room.code}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="flex h-10 items-center gap-1.5 rounded-xl bg-amber-400 px-4 text-xs font-extrabold text-slate-950 shadow transition-colors hover:bg-amber-300"
                    >
                      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copied ? '복사 완료!' : '코드 복사'}
                    </button>
                  </div>

                  <div className="ds-card flex flex-col justify-center rounded-xl px-4 py-2.5">
                    <div className="text-[10px] font-bold text-slate-400">경기 시간</div>
                    {role === 'host' ? (
                      <div className="mt-1 flex items-center gap-1">
                        {([90, 30] as MatchDurationOption[]).map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => onChangeDuration(sec)}
                            className={`h-8 rounded-lg px-3 text-xs font-bold transition-colors ${
                              room.matchDuration === sec
                                ? 'bg-sky-600 text-white'
                                : 'bg-white/5 text-slate-400 hover:text-white'
                            }`}
                          >
                            {sec}초
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-1 font-sport-num text-lg font-extrabold text-white">
                        {room.matchDuration}초
                      </div>
                    )}
                  </div>
                </div>

                {/* Host vs Guest Live Slots */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Host Slot */}
                  <div className="rounded-xl border border-sky-400/30 bg-slate-900/90 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-sky-400">홈팀 · 방장</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                          room.host.ready
                            ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/50'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {room.host.ready ? '준비 완료' : '대기 중'}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center gap-2.5">
                      {room.host.photoURL ? (
                        <img
                          src={room.host.photoURL}
                          alt={room.host.name}
                          className="h-9 w-9 rounded-full ring-2 ring-sky-400/60"
                        />
                      ) : (
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-600 text-sm font-bold">
                          {room.host.name.charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-white">{room.host.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {role === 'host' ? '나 (조작: 방향키 + E/S/W/A/D)' : '상대방'}
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/80 px-2.5 py-2">
                      {role === 'host' ? (
                        <button
                          type="button"
                          onClick={() => onCycleClub(-1)}
                          aria-label="이전 홈팀 클럽"
                          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                      ) : (
                        <div className="w-6" />
                      )}
                      <div className="flex items-center gap-2">
                        <ClubCrest
                          clubId={hostClub.id}
                          primaryColor={hostClub.homeKit.badgeColor}
                          size={26}
                        />
                        <span className="text-xs font-bold text-white">{hostClub.name}</span>
                      </div>
                      {role === 'host' ? (
                        <button
                          type="button"
                          onClick={() => onCycleClub(1)}
                          aria-label="다음 홈팀 클럽"
                          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      ) : (
                        <div className="w-6" />
                      )}
                    </div>
                  </div>

                  {/* Guest Slot */}
                  <div className="rounded-xl border border-rose-400/30 bg-slate-900/90 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-rose-400">어웨이팀 · 친구</span>
                      {room.guest ? (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                            room.guest.ready
                              ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/50'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {room.guest.ready ? '준비 완료' : '대기 중'}
                        </span>
                      ) : (
                        <span className="animate-pulse rounded-md bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          친구 입장 대기 중...
                        </span>
                      )}
                    </div>

                    {room.guest ? (
                      <>
                        <div className="mt-2.5 flex items-center gap-2.5">
                          {room.guest.photoURL ? (
                            <img
                              src={room.guest.photoURL}
                              alt={room.guest.name}
                              className="h-9 w-9 rounded-full ring-2 ring-rose-400/60"
                            />
                          ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-600 text-sm font-bold">
                              {room.guest.name.charAt(0)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-sm font-bold text-white">
                              {room.guest.name}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {role === 'guest' ? '나 (조작: 방향키 + E/S/W/A/D)' : '참가 완료!'}
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/80 px-2.5 py-2">
                          {role === 'guest' ? (
                            <button
                              type="button"
                              onClick={() => onCycleClub(-1)}
                              aria-label="이전 어웨이팀 클럽"
                              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                            >
                              <ChevronLeft className="h-4 w-4" />
                            </button>
                          ) : (
                            <div className="w-6" />
                          )}
                          <div className="flex items-center gap-2">
                            <ClubCrest
                              clubId={guestClub.id}
                              primaryColor={guestClub.homeKit.badgeColor}
                              size={26}
                            />
                            <span className="text-xs font-bold text-white">{guestClub.name}</span>
                          </div>
                          {role === 'guest' ? (
                            <button
                              type="button"
                              onClick={() => onCycleClub(1)}
                              aria-label="다음 어웨이팀 클럽"
                              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          ) : (
                            <div className="w-6" />
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="mt-5 flex flex-col items-center justify-center py-4 text-center text-slate-400">
                        <Wifi className="h-6 w-6 animate-pulse text-slate-500" />
                        <p className="mt-2 text-xs font-medium">
                          친구가 코드 <span className="font-bold text-amber-300">{room.code}</span>를
                          입력하면 바로 합류합니다.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Lobby Footer Controls (Matched h-11 Heights!) */}
                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => void onLeaveRoom()}
                    className="flex h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-slate-200 transition-colors hover:bg-white/15 hover:text-white"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    방 나가기
                  </button>

                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={onToggleReady}
                    className={`flex h-11 items-center gap-2 rounded-xl px-7 font-sport-display text-sm font-bold shadow-lg ${
                      mySlot?.ready
                        ? 'border border-white/15 bg-slate-800 text-slate-200'
                        : 'cta-sheen bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950'
                    }`}
                  >
                    <Check className="h-4 w-4" />
                    {mySlot?.ready ? '준비 취소' : '준비 완료 (READY)'}
                  </motion.button>
                </div>
              </motion.div>
            )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};

export const DisconnectModal: React.FC<{
  open: boolean;
  onReturnLobby: () => void;
}> = ({ open, onReturnLobby }) => (
  <AnimatePresence>
    {open ? (
      <motion.div
        key="disconnect-modal"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      >
        <motion.div
          initial={{ scale: 0.9, y: 16, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          exit={{ scale: 0.92, opacity: 0 }}
          transition={SPRING_SNAPPY}
          className="w-full max-w-sm rounded-2xl border border-rose-500/35 bg-slate-950/96 p-6 text-center text-white shadow-2xl"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-500/20 text-rose-400">
            <WifiOff className="h-6 w-6" />
          </div>
          <h3 className="sport-skew mt-3 font-sport-display text-xl font-bold text-white">
            연결이 끊어졌습니다
          </h3>
          <p className="mt-1.5 text-xs text-slate-400">
            상대방과의 멀티플레이 연결이 종료되었습니다. 로비로 돌아가 새 경기를 시작하세요.
          </p>
          <button
            type="button"
            onClick={onReturnLobby}
            className="sport-skew mt-5 w-full rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 py-3 font-sport-display text-sm font-bold text-white shadow-lg"
          >
            로비로 돌아가기
          </button>
        </motion.div>
      </motion.div>
    ) : null}
  </AnimatePresence>
);
