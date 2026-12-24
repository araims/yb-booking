"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";

const ADMIN_UID =
  process.env.NEXT_PUBLIC_ADMIN_UID || "CHy9gLTHRucQ67czMMYjtDvqNm03";

type Reservation = {
  id: string;
  guestName: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  guests: number;
  paid: boolean;
  memo?: string;
};

type FeeBreakdown = {
  totalFee: number;
  nights: number;
  winterNights: number;
};

function parseLocalDate(dateStr: string): Date | null {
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

/**
 * 宿泊費用算出ルール
 * - 12/1〜3/31 の宿泊日: 3,000円 × 宿泊者数 × 宿泊数 + 500円 × 宿泊数
 * - 4/1〜11/30 の宿泊日: 3,000円 × 宿泊者数 × 宿泊数
 */
function calculateStayFee(
  checkIn: string,
  checkOut: string,
  guests: number
): FeeBreakdown {
  if (!guests || guests <= 0) {
    return { totalFee: 0, nights: 0, winterNights: 0 };
  }

  const start = parseLocalDate(checkIn);
  const end = parseLocalDate(checkOut);
  if (!start || !end || end <= start) {
    return { totalFee: 0, nights: 0, winterNights: 0 };
  }

  let nights = 0;
  let winterNights = 0;
  const cursor = new Date(start);

  while (cursor < end) {
    const month = cursor.getMonth() + 1;
    if (month === 12 || month <= 3) {
      winterNights += 1;
    }
    nights += 1;
    cursor.setDate(cursor.getDate() + 1);
  }

  const totalFee = 3000 * guests * nights + 500 * winterNights;
  return { totalFee, nights, winterNights };
}

function toDateKeyList(checkIn: string, checkOut: string): string[] {
  const start = parseLocalDate(checkIn);
  const end = parseLocalDate(checkOut);
  if (!start || !end || end <= start) return [];

  const keys: string[] = [];
  const cursor = new Date(start);
  while (cursor < end) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, "0");
    const d = String(cursor.getDate()).padStart(2, "0");
    keys.push(`${y}-${m}-${d}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

export default function ReservationsPage() {
  const router = useRouter();
  const formSectionRef = useRef<HTMLElement | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  // 新規登録・編集 共通フォーム状態
  const [editingId, setEditingId] = useState<string | null>(null);
  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [guests, setGuests] = useState(1);
  const [paid, setPaid] = useState(false);
  const [memo, setMemo] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isAdmin = Boolean(user && user.uid === ADMIN_UID);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!isAdmin) {
      setLoadingList(false);
      return;
    }

    const q = query(
      collection(db, "reservations"),
      orderBy("checkIn", "asc")
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: Reservation[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            guestName: String(data.guestName ?? ""),
            checkIn: String(data.checkIn ?? ""),
            checkOut: String(data.checkOut ?? ""),
            guests: Number(data.guests ?? 1),
            paid: Boolean(data.paid ?? false),
            memo: data.memo ? String(data.memo) : "",
          };
        });
        setReservations(rows);
        setLoadingList(false);
      },
      (err) => {
        console.error(err);
        setErrorMsg("予約一覧の取得に失敗しました。");
        setLoadingList(false);
      }
    );

    return () => unsub();
  }, [authLoading, isAdmin]);

  const previewFee = useMemo(
    () => calculateStayFee(checkIn, checkOut, guests),
    [checkIn, checkOut, guests]
  );

  const resetForm = () => {
    setEditingId(null);
    setGuestName("");
    setCheckIn("");
    setCheckOut("");
    setGuests(1);
    setPaid(false);
    setMemo("");
  };

  const startEdit = (item: Reservation) => {
    setMessage(null);
    setErrorMsg(null);
    setEditingId(item.id);
    setGuestName(item.guestName);
    setCheckIn(item.checkIn);
    setCheckOut(item.checkOut);
    setGuests(Math.max(1, item.guests || 1));
    setPaid(item.paid);
    setMemo(item.memo ?? "");
    formSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setErrorMsg(null);

    if (!isAdmin) {
      setErrorMsg("管理者アカウントでログインしてください。");
      return;
    }
    if (!guestName.trim() || !checkIn || !checkOut) {
      setErrorMsg("代表者名、チェックイン日、チェックアウト日を入力してください。");
      return;
    }
    if (checkOut <= checkIn) {
      setErrorMsg("チェックアウト日はチェックイン日より後の日付を指定してください。");
      return;
    }

    const normalizedGuests = Math.max(1, Number(guests) || 1);
    const bookedDates = toDateKeyList(checkIn, checkOut);
    const fee = calculateStayFee(checkIn, checkOut, normalizedGuests);

    setSubmitting(true);
    try {
      if (editingId) {
        await updateDoc(doc(db, "reservations", editingId), {
          guestName: guestName.trim(),
          checkIn,
          checkOut,
          bookedDates,
          guests: normalizedGuests,
          totalFee: fee.totalFee,
          paid,
          memo: memo.trim(),
          updatedAt: serverTimestamp(),
        });
        setMessage("予約内容を更新しました。");
      } else {
        await addDoc(collection(db, "reservations"), {
          guestName: guestName.trim(),
          checkIn,
          checkOut,
          bookedDates,
          guests: normalizedGuests,
          totalFee: fee.totalFee,
          paid,
          memo: memo.trim(),
          createdAt: serverTimestamp(),
        });
        setMessage("予約を登録しました。公開カレンダーにも反映されます。");
      }
      resetForm();
      router.refresh();
    } catch (err) {
      console.error(err);
      setErrorMsg(
        editingId ? "予約の更新に失敗しました。" : "予約の登録に失敗しました。"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePaid = async (item: Reservation) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, "reservations", item.id), {
        paid: !item.paid,
      });
      router.refresh();
    } catch (err) {
      console.error(err);
      setErrorMsg("支払い状態の更新に失敗しました。");
    }
  };

  const handleDelete = async (id: string) => {
    if (!isAdmin) return;
    if (!window.confirm("この予約を削除しますか？")) return;
    try {
      await deleteDoc(doc(db, "reservations", id));
      if (editingId === id) {
        resetForm();
      }
      setMessage("予約を削除しました。");
      router.refresh();
    } catch (err) {
      console.error(err);
      setErrorMsg("予約の削除に失敗しました。");
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    router.push("/");
  };

  if (authLoading) {
    return (
      <main className="min-h-screen bg-[#f5f3ee] px-4 py-10 text-[#1f2925]">
        <div className="mx-auto max-w-5xl rounded-xl border border-[#d6d1c7] bg-white p-6">
          認証状態を確認しています...
        </div>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="min-h-screen bg-[#f5f3ee] px-4 py-10 text-[#1f2925]">
        <div className="mx-auto max-w-xl rounded-xl border border-[#d6d1c7] bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold text-[#1f2925]">
            湯沢Base 予約管理画面
          </h1>
          <p className="mt-3 text-sm text-[#526059]">
            予約の登録・一覧管理には管理者ログインが必要です。
          </p>
          <div className="mt-6 flex gap-3">
            <Link
              href="/"
              className="rounded-lg bg-[#2c5e4f] px-4 py-2 text-sm font-medium text-white hover:bg-[#21483c]"
            >
              カレンダーへ戻る
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f5f3ee] px-4 py-8 text-[#1f2925]">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#d6d1c7] bg-white px-6 py-4 shadow-sm">
          <div>
            <h1 className="text-xl font-bold text-[#1f2925]">
              湯沢Base 予約登録・一覧管理
            </h1>
            <p className="text-xs text-[#526059]">
              12/1〜3/31 は 1泊あたり +500円（冬季加算）が自動計算されます。
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="rounded-lg border border-[#d6d1c7] bg-[#f5f3ee] px-4 py-2 text-sm font-medium text-[#1f2925] hover:bg-[#ebe7df]"
            >
              公開カレンダー
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-[#d6d1c7] bg-white px-4 py-2 text-sm font-medium text-[#526059] hover:bg-[#f5f3ee]"
            >
              ログアウト
            </button>
          </div>
        </header>

        {message && (
          <div className="rounded-lg border border-[#2c5e4f]/30 bg-[#eef5f2] px-4 py-3 text-sm text-[#2c5e4f]">
            {message}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-lg border border-[#9e3b33]/30 bg-[#faeceb] px-4 py-3 text-sm text-[#9e3b33]">
            {errorMsg}
          </div>
        )}

        {/* 新規登録・編集 統合フォーム */}
        <section
          ref={formSectionRef}
          className={`rounded-xl bg-white p-6 shadow-sm ${
            editingId
              ? "border-2 border-[#2c5e4f]/50"
              : "border border-[#d6d1c7]"
          }`}
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-bold text-[#1f2925]">
              {editingId ? "予約の編集" : "新規予約登録"}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-[#d6d1c7] px-3 py-1.5 text-xs font-medium text-[#526059] hover:bg-[#f5f3ee]"
              >
                編集をキャンセル
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-medium text-[#526059]">
                  代表者名
                </label>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="例: 山田 太郎"
                  required
                  className="mt-1 w-full rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-sm text-[#1f2925]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#526059]">
                  チェックイン
                </label>
                <input
                  type="date"
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-sm text-[#1f2925]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#526059]">
                  チェックアウト
                </label>
                <input
                  type="date"
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-sm text-[#1f2925]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#526059]">
                  宿泊者数
                </label>
                <input
                  type="number"
                  min={1}
                  value={guests}
                  onChange={(e) =>
                    setGuests(Math.max(1, Number(e.target.value) || 1))
                  }
                  required
                  className="mt-1 w-full rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-sm text-[#1f2925]"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#526059]">
                  メモ
                </label>
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="到着予定時刻や連絡事項など"
                  className="mt-1 w-full rounded-lg border border-[#d6d1c7] bg-white px-3 py-2 text-sm text-[#1f2925]"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[#1f2925]">
                  <input
                    type="checkbox"
                    checked={paid}
                    onChange={(e) => setPaid(e.target.checked)}
                    className="h-4 w-4 rounded border-[#d6d1c7]"
                  />
                  入金済み
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-[#f5f3ee] px-4 py-3">
              <div className="text-sm text-[#1f2925]">
                {editingId ? "更新後の宿泊費用:" : "見積もり宿泊費用:"}{" "}
                <span className="text-lg font-bold text-[#2c5e4f]">
                  {previewFee.totalFee.toLocaleString("ja-JP")}円
                </span>
                <span className="ml-2 text-xs text-[#526059]">
                  （{previewFee.nights}泊
                  {previewFee.winterNights > 0
                    ? ` / 冬季${previewFee.winterNights}泊`
                    : ""}
                  ）
                </span>
              </div>
              <div className="flex gap-2">
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-lg border border-[#d6d1c7] bg-white px-4 py-2.5 text-sm font-medium text-[#526059] hover:bg-[#ebe7df]"
                  >
                    キャンセル
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#2c5e4f] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#21483c] disabled:opacity-50"
                >
                  {submitting
                    ? editingId
                      ? "更新中..."
                      : "登録中..."
                    : editingId
                    ? "変更を保存"
                    : "予約登録"}
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* 予約一覧テーブル */}
        <section className="rounded-xl border border-[#d6d1c7] bg-white shadow-sm">
          <div className="border-b border-[#d6d1c7] px-6 py-4">
            <h2 className="text-base font-bold text-[#1f2925]">
              予約一覧（{reservations.length}件）
            </h2>
          </div>

          {loadingList ? (
            <div className="p-6 text-sm text-[#526059]">読み込み中...</div>
          ) : reservations.length === 0 ? (
            <div className="p-6 text-sm text-[#526059]">
              登録済みの予約はありません。
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="bg-[#ebe7df] text-[#1f2925]">
                    <th className="px-4 py-3 font-semibold">代表者名</th>
                    <th className="px-4 py-3 font-semibold">期間</th>
                    <th className="px-4 py-3 text-right font-semibold">人数</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      宿泊費用
                    </th>
                    <th className="px-4 py-3 font-semibold">入金</th>
                    <th className="px-4 py-3 font-semibold">メモ</th>
                    <th className="px-4 py-3 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {reservations.map((r) => {
                    const fee = calculateStayFee(r.checkIn, r.checkOut, r.guests);
                    const isEditingRow = editingId === r.id;
                    return (
                      <tr
                        key={r.id}
                        className={`border-t border-[#d6d1c7] text-[#1f2925] ${
                          isEditingRow
                            ? "bg-[#eef5f2]"
                            : "hover:bg-[#f5f3ee]/60"
                        }`}
                      >
                        <td className="px-4 py-3 font-medium whitespace-nowrap">
                          {r.guestName}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {r.checkIn} 〜 {r.checkOut}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {r.guests}名
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="font-semibold">
                            {fee.totalFee.toLocaleString("ja-JP")}円
                          </div>
                          <div className="text-xs text-[#526059]">
                            {fee.nights}泊
                            {fee.winterNights > 0
                              ? `（冬季${fee.winterNights}泊）`
                              : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleTogglePaid(r)}
                            className={`rounded-full px-3 py-1 text-xs font-medium ${
                              r.paid
                                ? "bg-[#eef5f2] text-[#2c5e4f]"
                                : "bg-[#faeceb] text-[#9e3b33]"
                            }`}
                          >
                            {r.paid ? "入金済" : "未入金"}
                          </button>
                        </td>
                        <td className="max-w-xs truncate px-4 py-3 text-[#526059]">
                          {r.memo || "—"}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => startEdit(r)}
                              className="rounded-md border border-[#2c5e4f]/40 px-2.5 py-1 text-xs font-medium text-[#2c5e4f] hover:bg-[#eef5f2]"
                            >
                              {isEditingRow ? "編集中" : "編集"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(r.id)}
                              className="rounded-md border border-[#9e3b33]/40 px-2.5 py-1 text-xs font-medium text-[#9e3b33] hover:bg-[#faeceb]"
                            >
                              削除
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}