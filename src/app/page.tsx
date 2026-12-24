"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, User } from "firebase/auth";
import { auth, db } from "@/lib/firebase";

type Reservation = {
  id: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  guestName: string;
  guestsCount: number;
  isPaid: boolean;
};

function formatYMD(year: number, monthIndex: number, day: number) {
  const m = String(monthIndex + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function getTwoMonthsLaterYMD(base: Date) {
  const d = new Date(base.getFullYear(), base.getMonth() + 2, base.getDate());
  return formatYMD(d.getFullYear(), d.getMonth(), d.getDate());
}

export default function CalendarPage() {
  const today = new Date();
  const todayYMD = formatYMD(today.getFullYear(), today.getMonth(), today.getDate());
  const maxBookableYMD = getTwoMonthsLaterYMD(today);

  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth()); // 0-11
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showLogin, setShowLogin] = useState(false);

  const adminUid = process.env.NEXT_PUBLIC_ADMIN_UID;
  const isAdmin = Boolean(user && adminUid && user.uid === adminUid);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setUser(u));
    return () => unsub();
  }, []);

  useEffect(() => {
    (async () => {
      const q = query(collection(db, "reservations"), orderBy("startDate", "asc"));
      const snap = await getDocs(q);
      setReservations(
        snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<Reservation, "id">) }))
      );
    })();
  }, []);

  const cells = useMemo(() => {
    const firstDow = new Date(year, month, 1).getDay(); // 0=日
    const lastDay = new Date(year, month + 1, 0).getDate();
    const list: Array<{ day: number | null; ymd: string | null }> = [];
    for (let i = 0; i < firstDow; i++) list.push({ day: null, ymd: null });
    for (let d = 1; d <= lastDay; d++) list.push({ day: d, ymd: formatYMD(year, month, d) });
    while (list.length % 7 !== 0) list.push({ day: null, ymd: null });
    return list;
  }, [year, month]);

  const moveMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    await signInWithEmailAndPassword(auth, email, password);
    setShowLogin(false);
    setEmail("");
    setPassword("");
  };

  const weekLabels = [
    { label: "日", cls: "bg-rose-500 text-white" },
    { label: "月", cls: "bg-slate-500 text-white" },
    { label: "火", cls: "bg-slate-500 text-white" },
    { label: "水", cls: "bg-slate-500 text-white" },
    { label: "木", cls: "bg-slate-500 text-white" },
    { label: "金", cls: "bg-slate-500 text-white" },
    { label: "土", cls: "bg-sky-600 text-white" },
  ];

  return (
    <main className="mx-auto max-w-md p-4">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-lg font-bold">湯沢Base 予約カレンダー</h1>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <Link
              href="/reservations"
              className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
            >
              予約登録・管理
            </Link>
          )}
          {user ? (
            <button onClick={() => signOut(auth)} className="text-xs text-slate-600 underline">
              ログアウト
            </button>
          ) : (
            <button onClick={() => setShowLogin((v) => !v)} className="text-xs text-slate-600 underline">
              管理者ログイン
            </button>
          )}
        </div>
      </div>

      {showLogin && !user && (
        <form onSubmit={handleLogin} className="mb-4 space-y-2 rounded border bg-slate-50 p-3">
          <input
            type="email"
            placeholder="管理者メール"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded border px-2 py-1 text-sm"
            required
          />
          <input
            type="password"
            placeholder="パスワード"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded border px-2 py-1 text-sm"
            required
          />
          <button className="w-full rounded bg-slate-800 py-1.5 text-sm text-white">ログイン</button>
        </form>
      )}

      {/* 年月ナビゲーション */}
      <div className="mb-3 flex items-center justify-between">
        <button onClick={() => moveMonth(-1)} className="h-9 w-9 rounded-full border text-lg">
          &lt;
        </button>
        <div className="text-xl font-bold">
          {year}. <span className="text-2xl">{month + 1}</span>月
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => moveMonth(1)} className="h-9 w-9 rounded-full border text-lg">
            &gt;
          </button>
          <button
            onClick={() => {
              setYear(today.getFullYear());
              setMonth(today.getMonth());
            }}
            className="text-sm text-sky-600 underline"
          >
            今月
          </button>
        </div>
      </div>

      {/* 曜日ヘッダー */}
      <div className="grid grid-cols-7 text-center text-sm font-semibold">
        {weekLabels.map((w) => (
          <div key={w.label} className={`py-1.5 ${w.cls}`}>
            {w.label}
          </div>
        ))}
      </div>

      {/* カレンダー本体 */}
      <div className="grid grid-cols-7 border-l border-t">
        {cells.map((cell, idx) => {
          if (!cell.day || !cell.ymd) {
            return <div key={idx} className="h-20 border-b border-r bg-slate-50" />;
          }

          const matched = reservations.find(
            (r) => r.startDate <= cell.ymd! && cell.ymd! <= r.endDate
          );
          const isOutOfRange = cell.ymd > maxBookableYMD || cell.ymd < todayYMD;

          let mark = "◯";
          let markColor = "text-amber-500";
          if (matched) {
            mark = "×";
            markColor = "text-slate-500";
          } else if (isOutOfRange) {
            mark = "ー";
            markColor = "text-slate-300";
          }

          const content = (
            <div className="flex h-20 flex-col border-b border-r p-1">
              <div className="text-xs text-slate-600">{cell.day}</div>
              <div className={`flex flex-1 items-center justify-center text-3xl font-bold leading-none ${markColor}`}>
                {mark}
              </div>
            </div>
          );

          return isAdmin ? (
            <Link
              key={cell.ymd}
              href={matched ? `/reservations?id=${matched.id}` : `/reservations?start=${cell.ymd}`}
              className="hover:bg-amber-50/50"
            >
              {content}
            </Link>
          ) : (
            <div key={cell.ymd}>{content}</div>
          );
        })}
      </div>

      {/* 凡例 */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-4 rounded border bg-slate-50 px-3 py-2 text-sm text-slate-700">
        <div className="flex items-center gap-1.5">
          <span className="text-lg font-bold text-amber-500">◯</span>
          <span>空き</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-lg font-bold text-slate-500">×</span>
          <span>満室</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-lg font-bold text-slate-300">ー</span>
          <span>予約不可（2ヶ月先より未来）</span>
        </div>
      </div>
    </main>
  );
}