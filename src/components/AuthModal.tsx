import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, Radio, ShieldCheck, Trophy, User, X } from 'lucide-react';
import { isFirebaseAuthConfigured, UserProfile } from '../services/firebase';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile | null;
  onGoogleLogin: (demoName?: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 540, damping: 32, mass: 0.68 };

export const GoogleGIcon: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  user,
  onGoogleLogin,
  onLogout,
}) => {
  const [guestName, setGuestName] = useState(user?.displayName || '');
  const [loading, setLoading] = useState(false);

  const handleGoogle = async () => {
    setLoading(true);
    try {
      await onGoogleLogin(guestName.trim() || undefined);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleGuestStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await onGoogleLogin(guestName.trim() || '게스트 감독');
      onClose();
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="auth-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="ds-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ scale: 0.92, y: 20, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.94, y: 12, opacity: 0 }}
            transition={SPRING_SNAPPY}
            className="ds-modal relative w-full max-w-md overflow-hidden rounded-2xl p-6 text-white"
          >
            {/* Subtle Championship Top Accent Line */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-sky-500 via-amber-400 to-emerald-400" />

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400 transition-colors hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Sports Title Lockup */}
            <div className="flex flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/40 bg-gradient-to-br from-amber-500/25 to-sky-500/20 text-amber-300 shadow-lg">
                <Trophy className="h-6 w-6" />
              </div>
              <div className="mt-3 text-[11px] font-bold tracking-widest text-amber-300">
                월드 클럽 3대3 챔피언십
              </div>
              <h2 className="sport-skew mt-1 font-sport-display text-2xl font-bold text-white">
                {user ? '내 감독 프로필' : '블리츠 사커 로그인'}
              </h2>
              <p className="mt-1.5 text-xs text-slate-400">
                {user
                  ? '로그인된 프로필이 멀티플레이 대기실과 커리어 기록에 연동됩니다.'
                  : '구글 계정 또는 게스트 닉네임으로 나만의 3D 축구 커리어를 시작하세요.'}
              </p>
            </div>

            {/* Feature Perks Row */}
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="ds-card rounded-xl px-2 py-2">
                <Radio className="mx-auto h-4 w-4 text-emerald-400" />
                <div className="mt-1 text-[10px] font-bold text-slate-200">실시간 대전</div>
              </div>
              <div className="ds-card rounded-xl px-2 py-2">
                <Award className="mx-auto h-4 w-4 text-amber-400" />
                <div className="mt-1 text-[10px] font-bold text-slate-200">커리어 연승</div>
              </div>
              <div className="ds-card rounded-xl px-2 py-2">
                <ShieldCheck className="mx-auto h-4 w-4 text-sky-400" />
                <div className="mt-1 text-[10px] font-bold text-slate-200">프로필 연동</div>
              </div>
            </div>

            {user ? (
              <div className="mt-5 space-y-3">
                <div className="ds-card flex items-center gap-3 rounded-xl p-3.5">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName}
                      className="h-11 w-11 rounded-full ring-2 ring-sky-400/70"
                    />
                  ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-sky-600 text-base font-bold">
                      {user.displayName.charAt(0)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-white">{user.displayName}</div>
                    <div className="text-[11px] text-sky-300">
                      {user.isDemo ? '게스트 · 데모 프로필' : user.email || 'Google 인증 계정'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      await onLogout();
                      onClose();
                    }}
                    className="h-11 rounded-xl border border-rose-500/35 bg-rose-500/15 text-xs font-bold text-rose-300 transition-colors hover:bg-rose-500/25"
                  >
                    로그아웃
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-11 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 text-xs font-bold text-white shadow-lg hover:brightness-110"
                  >
                    로비로 돌아가기
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                {/* Official Google Identity Sign-In Button */}
                <motion.button
                  type="button"
                  disabled={loading}
                  whileHover={{ scale: 1.02, y: -1 }}
                  whileTap={{ scale: 0.97, y: 1 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => void handleGoogle()}
                  className="ds-google-btn flex h-12 w-full items-center justify-center gap-3 rounded-xl px-4 text-sm font-bold disabled:opacity-50"
                >
                  <GoogleGIcon size={20} />
                  <span>Google 계정으로 로그인</span>
                </motion.button>

                {!isFirebaseAuthConfigured ? (
                  <p className="text-center text-[10px] font-medium text-slate-400">
                    로컬 체험 모드: Firebase 키 미설정 시 데모 프로필로 안전하게 즉시 로그인됩니다.
                  </p>
                ) : null}

                <div className="flex items-center gap-3 text-[11px] font-bold text-slate-500">
                  <div className="h-px flex-1 bg-white/10" />
                  <span>또는 게스트로 빠르게 시작</span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>

                <form onSubmit={(e) => void handleGuestStart(e)} className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={guestName}
                      maxLength={12}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="감독 닉네임 (예: 손흥민팬)"
                      aria-label="게스트 닉네임 입력"
                      className="ds-input h-11 w-full rounded-xl pl-9 pr-3 text-xs font-bold placeholder:text-slate-500"
                    />
                  </div>
                  <motion.button
                    type="submit"
                    disabled={loading}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_SNAPPY}
                    className="h-11 shrink-0 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-bold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
                  >
                    게스트 입장
                  </motion.button>
                </form>
              </div>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};
