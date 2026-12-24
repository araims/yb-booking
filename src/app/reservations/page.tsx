"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth, db } from "@/lib/firebase";

type Reservation = {
  id: string;
  startDate: string;
  endDate: string;
  guestName: string;
  guestsCount: number;
  isPaid: boolean;
};

export default function ReservationsPage() {
  const [user, setUser] = useState<User | null>(null);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestsCount, setGuestsCount] = useState(1);
  const [isPaid, setIsPaid] = useState(false);

  const adminUid = process.env.NEXT_PUBLIC_ADMIN_UID;
  const isAdmin = Boolean(user && adminUid && user.uid === adminUid);

  const fetchReservations = async () => {
    const q = query(collection(db, "reservations"), orderBy("startDate", "asc"));
    const snap = await getDocs(q);
    setReservations(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reservation, "id">) }))
    );
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setUser(u));
    return () => unsub();
  }, []);

  useEffect(() => {
    fetchReservations();
    const params = new URLSearchParams(window.location.search);
    const startParam = params.get("start");
    if (startParam) setStartDate(startParam);
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setStartDate("");
    setEndDate("");
    setGuestName("");
    setGuestsCount(1);
    setIsPaid(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    const payload = {
      startDate,
      endDate,
      guestName,
      guestsCount: Number(guestsCount),
      isPaid,
    };

    if (editingId) {
      await updateDoc(doc(db, "reservations", editingId), payload);
    } else {
      await addDoc(collection(db, "reservations"), payload);
    }
    resetForm();
    await fetchReservations();
  };

  const handleEdit = (r: Reservation) => {
    setEditingId(r.id);
    setStartDate(r.startDate);
    setEndDate(r.endDate);
    setGuestName(r.guestName);
    setGuestsCount(r.guestsCount);
    setIsPaid(r.isPaid);
  };

  const handleDelete = async (id: string) => {
    if (!isAdmin) return;
    if (!window.confirm("この予約を削除しますか？")) return;
    await deleteDoc(doc(db, "reservations", id));
    if (editingId === id) resetForm();
    await fetchReservations();
  };

  return (
    <main className="mx-auto max-w-4xl p-4">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-lg font-bold">予約登録・一覧管理</h1>
        <Link href="/" className="text-sm text-sky-600 underline">
          ← カレンダーに戻る
        </Link>
      </div>

      {!isAdmin && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          編集・登録には管理者アカウントでのログインが必要です。カレンダー画面からログインしてください。
        </div>
      )}

      {/* 入力フォーム */}
      {isAdmin && (
        <form onSubmit={handleSubmit} className="mb-6 rounded border bg-slate-50 p-4">
          <h2 className="mb-3 text-sm font-bold text-slate-700">
            {editingId ? "予約を編集" : "新規予約を登録"}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-xs text-slate-600">チェックイン</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded border bg-white px-2 py-1.5 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-600">チェックアウト</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded border bg-white px-2 py-1.5 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-600">予約者名</label>
              <input
                type="text"
                placeholder="例: 山田 太郎"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="w-full rounded border bg-white px-2 py-1.5 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-600">人数</label>
              <input
                type="number"
                min={1}
                value={guestsCount}
                onChange={(e) => setGuestsCount(Number(e.target.value))}
                className="w-full rounded border bg-white px-2 py-1.5 text-sm"
                required
              />
            </div>
            <div className="flex items-end gap-2">
              <label className="flex items-center gap-1.5 pb-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={isPaid}
                  onChange={(e) => setIsPaid(e.target.checked)}
                />
                支払済
              </label>
            </div>
          </div>

          <div className="mt-4 flex gap-2">
            <button
              type="submit"
              className="rounded bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white"
            >
              {editingId ? "更新する" : "登録する"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded border bg-white px-4 py-1.5 text-sm text-slate-700"
              >
                キャンセル
              </button>
            )}
          </div>
        </form>
      )}

      {/* 予約一覧テーブル */}
      <div className="overflow-x-auto rounded border">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-100 text-xs font-semibold text-slate-700">
            <tr>
              <th className="border-b px-3 py-2">チェックイン</th>
              <th className="border-b px-3 py-2">チェックアウト</th>
              <th className="border-b px-3 py-2">予約者名</th>
              <th className="border-b px-3 py-2 text-right">人数</th>
              <th className="border-b px-3 py-2 text-center">支払</th>
              {isAdmin && <th className="border-b px-3 py-2 text-center">操作</th>}
            </tr>
          </thead>
          <tbody>
            {reservations.length === 0 ? (
              <tr>
                <td
                  colSpan={isAdmin ? 6 : 5}
                  className="px-3 py-6 text-center text-slate-500"
                >
                  登録されている予約はありません
                </td>
              </tr>
            ) : (
              reservations.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="border-b px-3 py-2 whitespace-nowrap">{r.startDate}</td>
                  <td className="border-b px-3 py-2 whitespace-nowrap">{r.endDate}</td>
                  <td className="border-b px-3 py-2">{r.guestName}</td>
                  <td className="border-b px-3 py-2 text-right">{r.guestsCount}名</td>
                  <td className="border-b px-3 py-2 text-center">
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${
                        r.isPaid
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      {r.isPaid ? "済" : "未"}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="border-b px-3 py-2 text-center whitespace-nowrap">
                      <button
                        onClick={() => handleEdit(r)}
                        className="mr-2 text-xs text-sky-600 underline"
                      >
                        編集
                      </button>
                      <button
                        onClick={() => handleDelete(r.id)}
                        className="text-xs text-rose-600 underline"
                      >
                        削除
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}