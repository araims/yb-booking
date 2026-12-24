"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  User,
} from "firebase/auth";
import { collection, onSnapshot, query } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";

const ADMIN_UID =
  process.env.NEXT_PUBLIC_ADMIN_UID || "CHy9gLTHRucQ67czMMYjtDvqNm03";

type ReservationDoc = {
  id: string;
  checkIn?: string;
  checkOut?: string;
  bookedDates?: string[];
};

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseLocalDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3) return null;
  const [y, m, d] = parts;
  if (!y || !m || !d) return null;
  const date = new Date(y, m - 1, d);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    return null;
  }
  return date;
}

function buildMonthCells(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  const lastDay = new Date(year, monthIndex + 1, 0);
  const startWeekday = firstDay.getDay();
  const totalDays = lastDay.getDate();

  const cells: Array<{ day: number | null; key: string | null }> = [];
  for (let i = 0; i < startWeekday; i += 1) {
    cells.push({ day: null, key: null });
  }
  for (let d = 1; d <= totalDays; d += 1) {
    const dt = new Date(year, monthIndex, d);
    cells.push({ day: d, key: toDateKey(dt) });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, key: null });
  }
  return cells;
}

export default function HomePage() {
  const [reservations, setReservations] = useState<ReservationDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [monthOffset, setMonthOffset] = useState(0);

  const [user, setUser] = useState<User | null>(null);
  const [showLogin, setShowLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const isAdmin = Boolean(user && user.uid === ADMIN_UID);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const q = query(collection(db, "reservations"));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ReservationDoc[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            checkIn: typeof data.checkIn === "string" ? data.checkIn : undefined,
            checkOut:
              typeof data.checkOut === "string" ? data.checkOut : undefined,
            bookedDates: Array.isArray(data.bookedDates)
              ? data.bookedDates.filter((x): x is string => typeof x === "string")
              : undefined,
          };
        });
        setReservations(list);
        setErrorMsg(null);
        setLoading(false);
      },
      (err) => {
        console.error(err);
        setErrorMsg("予約状況の読み込みに失敗しました。");
        setLoading(false);
      }
    );

    return () => unsub();
  }, []);

  // チェックイン日〜チェックアウト日（両端含む）を満室（✗）として集約
  const bookedDateSet = useMemo(() => {
    const set = new Set<string>();

    for (const r of reservations) {
      if (r.bookedDates && r.bookedDates.length > 0) {
        for (const key of r.bookedDates) {
          set.add(key);
        }
      }

      const start = parseLocalDate(r.checkIn);
      const end = parseLocalDate(r.checkOut);
      if (start && end && end >= start) {
        const cursor = new Date(start);
        while (cursor <= end) {
          set.add(toDateKey(cursor));
          cursor.setDate(cursor.getDate() + 1);
        }
      }
    }

    return set;
  }, [reservations]);

  const { todayKey, bookingLimitKey } = useMemo(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const limit = new Date(
      now.getFullYear(),
      now.getMonth() + 2,
      now.getDate()
    );
    return {
      todayKey: toDateKey(today),
      bookingLimitKey: toDateKey(limit),
    };
  }, []);

  const currentMonth = useMemo(() => {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const year = target.getFullYear();
    const monthIndex = target.getMonth();
    return {
      key: `${year}-${monthIndex + 1}`,
      label: `${year}年${monthIndex + 1}月`,
      cells: buildMonthCells(year, monthIndex),
    };
  }, [monthOffset]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setShowLogin(false);
      setEmail("");
      setPassword("");
    } catch (err) {
      console.error(err);
      setAuthError("メールアドレスまたはパスワードが正しくありません。");
    } finally {
      setSigningIn(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];

  return (
    <main className="min-h-screen bg-[#f5f3ee] px-4 py-8 text-[#1f2925]">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#d6d1c7] bg-white px-6 py-4 shadow-sm">
          <div>
            <h1 className="text-xl font-bold text-[#1f2925]">
              湯沢Base 予約カレンダー
            </h1>
            <p className="mt-1 text-sm font-medium text-[#526059]">
              ◯：空き ✗：満室 ー：予約不可
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMonthOffset((prev) => prev - 1)}
              className="rounded-lg border border-[#d6d1c7] bg-[#f5f3ee] px-3 py-2 text-xs font-medium text-[#1f2925] hover:bg-[#ebe7df]"
            >
              前の月へ
            </button>
            <button
              type="button"
              onClick={() => setMonthOffset(0)}
              className="rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-xs font-medium text-[#526059] hover:bg-[#f5f3ee]"
            >
              今月へ
            </button>
            <button
              type="button"
              onClick={() => setMonthOffset((prev) => prev + 1)}
              className="rounded-lg border border-[#d6d1c7] bg-[#f5f3ee] px-3 py-2 text-xs font-medium text-[#1f2925] hover:bg-[#ebe7df]"
            >
              次の月へ
            </button>

            {isAdmin ? (
              <>
                <Link
                  href="/reservations"
                  className="rounded-lg bg-[#2c5e4f] px-4 py-2 text-xs font-medium text-white hover:bg-[#21483c]"
                >
                  予約管理画面
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-xs font-medium text-[#526059] hover:bg-[#f5f3ee]"
                >
                  ログアウト
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setShowLogin((prev) => !prev)}
                className="rounded-lg bg-[#2c5e4f] px-4 py-2 text-xs font-medium text-white hover:bg-[#21483c]"
              >
                管理者ログイン
              </button>
            )}
          </div>
        </header>

        {showLogin && !isAdmin && (
          <section className="rounded-xl border border-[#d6d1c7] bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-[#1f2925]">管理者ログイン</h2>
            <form
              onSubmit={handleLogin}
              className="mt-3 flex flex-wrap items-end gap-3"
            >
              <div className="min-w-[200px] flex-1">
                <label className="block text-xs text-[#526059]">
                  メールアドレス
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-sm text-[#1f2925]"
                />
              </div>
              <div className="min-w-[180px] flex-1">
                <label className="block text-xs text-[#526059]">
                  パスワード
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-sm text-[#1f2925]"
                />
              </div>
              <button
                type="submit"
                disabled={signingIn}
                className="rounded-lg bg-[#2c5e4f] px-4 py-2 text-sm font-medium text-white hover:bg-[#21483c] disabled:opacity-50"
              >
                {signingIn ? "ログイン中..." : "ログイン"}
              </button>
            </form>
            {authError && (
              <p className="mt-2 text-xs text-[#9e3b33]">{authError}</p>
            )}
          </section>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-[#9e3b33]/30 bg-[#faeceb] px-4 py-3 text-sm text-[#9e3b33]">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#d6d1c7] bg-white p-6 text-sm text-[#526059]">
            予約状況を読み込んでいます...
          </div>
        ) : (
          <section className="rounded-xl border border-[#d6d1c7] bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-bold text-[#1f2925]">
              {currentMonth.label}
            </h2>
            <div className="grid grid-cols-7 gap-1.5 text-center text-sm font-semibold">
              {weekdays.map((w, idx) => (
                <div
                  key={w}
                  className={`rounded bg-[#ebe7df] py-2 ${
                    idx === 0
                      ? "text-[#9e3b33]"
                      : idx === 6
                      ? "text-[#2c5e4f]"
                      : "text-[#1f2925]"
                  }`}
                >
                  {w}
                </div>
              ))}
            </div>

            <div className="mt-1.5 grid grid-cols-7 gap-1.5 text-center">
              {currentMonth.cells.map((cell, i) => {
                if (!cell.day || !cell.key) {
                  return (
                    <div
                      key={`empty-${i}`}
                      className="h-20 rounded-lg bg-[#f5f3ee]/50 sm:h-24"
                    />
                  );
                }

                const isPast = cell.key < todayKey;
                const isBeyondLimit = cell.key > bookingLimitKey;
                const isBooked = bookedDateSet.has(cell.key);
                const isToday = cell.key === todayKey;

                let mark = "◯";
                let markClass = "text-[#2c5e4f]";
                let boxClass = "bg-[#eef5f2]/70 border-[#d6d1c7]";

                if (isPast || isBeyondLimit) {
                  mark = "ー";
                  markClass = "text-[#7a857f]";
                  boxClass = "bg-[#f5f3ee] border-[#d6d1c7]";
                } else if (isBooked) {
                  mark = "✗";
                  markClass = "text-[#9e3b33]";
                  boxClass = "bg-[#faeceb] border-[#e2b8b4]";
                }

                return (
                  <div
                    key={cell.key}
                    className={`flex h-20 flex-col items-center justify-between rounded-lg border px-1 py-1.5 sm:h-24 sm:py-2 ${boxClass} ${
                      isToday ? "ring-2 ring-[#2c5e4f]" : ""
                    }`}
                  >
                    <span className="self-start pl-1 text-sm font-bold text-[#1f2925] sm:text-base">
                      {cell.day}
                    </span>
                    <span
                      className={`text-2xl font-bold leading-none sm:text-3xl ${markClass}`}
                    >
                      {mark}
                    </span>
                    <span className="h-2" />
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}