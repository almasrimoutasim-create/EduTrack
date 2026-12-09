import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { studentApiFetch } from "@/hooks/useStudentDashboard";

/**
 * Shared runner for teacher exams and assignments.
 * Renders the questions, auto-grades MCQ/checkbox answers and submits the
 * result through POST /api/homework/submit (identity + score are decided
 * server-side from the student JWT).
 *
 * Used by the student dashboard and the student portal quiz card.
 */
export default function ExamRunner({
  item,
  kind = "exam",
  isRTL = true,
  onDone,
  onClose,
}) {
  const tr = (ar, en) => (isRTL ? ar : en);

  const questions = useMemo(() => {
    const q = item?.questions;
    if (Array.isArray(q)) return q;
    if (typeof q === "string") {
      try {
        const parsed = JSON.parse(q);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }, [item]);

  const [answers, setAnswers] = useState({});
  const [submitting, setSubmitting] = useState(false);

  if (!item) return null;

  const setAns = (qid, val) => setAnswers((p) => ({ ...p, [qid]: val }));
  const toggleCheck = (qid, opt) =>
    setAnswers((p) => {
      const cur = p[qid] || [];
      return { ...p, [qid]: cur.includes(opt) ? cur.filter((o) => o !== opt) : [...cur, opt] };
    });

  const handleSubmit = async () => {
    if (questions.length === 0) {
      toast.error(tr("لا توجد أسئلة في هذا الاختبار", "This quiz has no questions yet"));
      return;
    }
    const unanswered = questions.filter((q) => {
      const a = answers[q.id];
      return a === undefined || a === "" || (Array.isArray(a) && a.length === 0);
    });
    if (
      unanswered.length > 0 &&
      !confirm(
        tr(
          `لم تجب عن ${unanswered.length} سؤال — إرسال على أي حال؟`,
          `You left ${unanswered.length} question(s) unanswered — submit anyway?`
        )
      )
    )
      return;

    setSubmitting(true);
    try {
      // Server recomputes the score from the stored questions; the response
      // carries the authoritative score/status.
      const data = await studentApiFetch("/api/homework/submit", {
        method: "POST",
        body: JSON.stringify({
          kind,
          item_id: item.id,
          answers,
        }),
      });
      const sub = data?.submission || {};
      const graded = sub.status === "graded";

      toast.success(
        graded
          ? tr(`تم التصحيح التلقائي: درجتك ${sub.score ?? 0}`, `Auto-graded: your score is ${sub.score ?? 0}`)
          : tr("تم تسليم الإجابات — بانتظار تصحيح المعلم", "Answers submitted — waiting for teacher grading")
      );
      onDone?.(sub.score ?? null);
    } catch (e) {
      toast.error(e.message || tr("فشل إرسال الإجابات", "Failed to submit answers"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5" dir={isRTL ? "rtl" : "ltr"}>
      <div className="bg-stone-900 text-white rounded-2xl p-5">
        <h4 className="font-black">{item.title}</h4>
        <p className="text-xs text-stone-300 mt-1">
          {item.subject} • {tr("الدرجة الكلية", "Total points")}:{" "}
          <span className="num-en">{item.total_points}</span>
        </p>
        {item.description && <p className="text-xs text-stone-300 mt-2">{item.description}</p>}
      </div>

      {questions.length === 0 && (
        <p className="text-sm text-stone-500">
          {tr("لا توجد أسئلة مسجلة لهذا العنصر بعد.", "No questions have been added to this item yet.")}
        </p>
      )}

      {questions.map((q, idx) => (
        <div key={q.id || idx} className="border border-stone-200 rounded-2xl p-4 space-y-3">
          <p className="text-sm font-bold text-stone-900">
            {idx + 1}. {q.text || q.question}{" "}
            <span className="text-[11px] text-stone-400 num-en">({q.points || 1})</span>
          </p>
          {q.type === "mcq" &&
            (q.options || []).map((opt) => (
              <label
                key={opt}
                className="flex items-center gap-2 text-sm cursor-pointer bg-stone-50 rounded-xl px-3 py-2 hover:bg-stone-100"
              >
                <input
                  type="radio"
                  name={`q-${q.id}`}
                  checked={answers[q.id] === opt}
                  onChange={() => setAns(q.id, opt)}
                />
                <span>{opt}</span>
              </label>
            ))}
          {q.type === "checkbox" &&
            (q.options || []).map((opt) => (
              <label
                key={opt}
                className="flex items-center gap-2 text-sm cursor-pointer bg-stone-50 rounded-xl px-3 py-2 hover:bg-stone-100"
              >
                <input
                  type="checkbox"
                  checked={(answers[q.id] || []).includes(opt)}
                  onChange={(e) => toggleCheck(q.id, opt, e.target.checked)}
                />
                <span>{opt}</span>
              </label>
            ))}
          {(!q.type || q.type === "short" || q.type === "paragraph") && (
            <textarea
              value={answers[q.id] || ""}
              onChange={(e) => setAns(q.id, e.target.value)}
              rows={q.type === "paragraph" ? 4 : 2}
              placeholder={tr("اكتب إجابتك هنا...", "Write your answer here...")}
              className="w-full border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-teal-500"
            />
          )}
        </div>
      ))}

      <div className="flex gap-2">
        <button
          onClick={handleSubmit}
          disabled={submitting}
          className="flex-1 bg-stone-900 text-white rounded-2xl py-3 text-sm font-black hover:bg-black disabled:opacity-50 cursor-pointer"
        >
          {submitting ? tr("جارٍ الإرسال والتصحيح...", "Submitting & grading...") : tr("تسليم الإجابات", "Submit answers")}
        </button>
        <button
          onClick={onClose}
          className="px-5 rounded-2xl border border-stone-200 text-sm font-bold hover:bg-stone-50 cursor-pointer"
        >
          {tr("إلغاء", "Cancel")}
        </button>
      </div>
    </div>
  );
}
