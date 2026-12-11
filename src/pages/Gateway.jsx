import React, { useState, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useLanguage } from "@/lib/LanguageContext";
import { motion, AnimatePresence } from "framer-motion";
import { Eye, EyeOff, AlertCircle, Building2, ArrowRight, ArrowLeft, Sparkles, CheckCircle2, Search, Shield, Users, MapPin } from "lucide-react";
import { Card } from "@/components/ui/card";
import { entities } from "@/api/dbClient";

// Render free-tier sleeps when idle: the first request can hang or answer
// 502/503/504 while the instance wakes (~30-60s). Retry across the known
// backends instead of failing immediately.
const API_BASES = (() => {
  const env = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");
  const list = [];
  if (env) list.push(env);
  list.push(""); // same-origin -> Vercel rewrite to the primary backend
  for (const h of ["https://edutrack-2689.onrender.com", "https://edutrack-ey49.onrender.com"]) {
    if (!list.includes(h)) list.push(h);
  }
  return list;
})();

const isRetryableStatus = (s) => s === 502 || s === 503 || s === 504;

async function fetchJsonWithRetry(path, { attempts = 5, timeoutMs = 25000, onRetry } = {}) {
  let lastErr = null;
  for (let a = 1; a <= attempts; a++) {
    for (const base of API_BASES) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), timeoutMs);
        let res;
        try {
          res = await fetch(`${base}${path}`, { signal: ctrl.signal });
        } finally {
          clearTimeout(t);
        }
        if (isRetryableStatus(res.status)) {
          lastErr = new Error(`HTTP ${res.status}`);
          lastErr.isRetryable = true;
          break; // waking up — wait, then retry all bases
        }
        const data = await res.json().catch(() => ({}));
        return { res, data };
      } catch (e) {
        lastErr = e?.name === "AbortError" ? new TypeError("timeout") : e;
      }
    }
    if (a < attempts) {
      onRetry?.(a);
      await new Promise((r) => setTimeout(r, 3000 * a));
    }
  }
  throw lastErr;
}

export default function Gateway() {
  const { schoolSlug: routeSlug } = useParams();
  const navigate = useNavigate();
  const { language } = useLanguage();
  const isRTL = language === "ar";

  // Check URL query param fallback (?school=...)
  // ── معالجة الـ slug: فك التشفير + تحويل الشرطات إلى مسافات للمطابقة المرنة ──
  const rawQuerySlug = new URLSearchParams(window.location.search).get("school") || "";
  const querySlug = (() => {
    try {
      // decodeURIComponent يفك تشفير %-encoding (مثل %D9%85 → م)
      const decoded = decodeURIComponent(rawQuerySlug);
      // تحويل الشرطات إلى مسافات لتسهيل المطابقة
      const normalized = decoded.replace(/-/g, " ").trim();
      console.log("[Gateway] 📌 Raw query param  :", rawQuerySlug);
      console.log("[Gateway] ✅ Decoded slug      :", decoded);
      console.log("[Gateway] 🔄 Normalized slug   :", normalized);
      // نُعيد الـ decoded (بالشرطات) لأن الـ API يقبل الـ slug بالشرطات
      // والـ normalized يُستخدم فقط للمطابقة المرئية في الـ console
      return decoded.trim();
    } catch (e) {
      console.warn("[Gateway] ⚠️ Failed to decode school param:", rawQuerySlug, e);
      return rawQuerySlug.trim();
    }
  })();
  const rawSlug = routeSlug || querySlug || "";
  const slug = rawSlug.trim();
  console.log("[Gateway] 🏫 Final slug used    :", slug);

  // Determine if this is a branch slug or school slug
  const [isBranchSlug, setIsBranchSlug] = useState(false);
  const [branchData, setBranchData] = useState(null);

  // Check if slug is a branch slug
  useEffect(() => {
    if (!slug) return;
    const checkBranch = async () => {
      try {
        const branches = await entities.SchoolBranch.list("-created_at", 100);
        const branch = (Array.isArray(branches) ? branches : []).find((b) => b.slug === slug);
        if (branch) {
          setIsBranchSlug(true);
          setBranchData(branch);
          localStorage.setItem("active_branch_id", branch.id);
          localStorage.setItem("portal_branch_id", branch.id);
          localStorage.setItem("portal_branch_name", branch.name);
          if (!branch.is_main) {
            navigate(`/gateway/${branch.slug}`, { replace: true });
          }
        } else {
          setIsBranchSlug(false);
          setBranchData(null);
        }
      } catch (err) {
        console.warn("[Gateway] Branch lookup failed:", err);
        setIsBranchSlug(false);
      }
    };
    checkBranch();
  }, [slug, navigate]);

  const schoolSlug = isBranchSlug && branchData?.school_id ? branchData.slug : slug;

  const [schoolData, setSchoolData] = useState(null);
  const [loadingSchool, setLoadingSchool] = useState(Boolean(slug));
  const [schoolError, setSchoolError] = useState(null);
  const [serverDown, setServerDown] = useState(false);
  const [wakingServer, setWakingServer] = useState(false);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState("");

  // Member lock (Option A: shared school credential for teachers/students/staff)
  const [memberUser, setMemberUser] = useState("");
  const [memberPass, setMemberPass] = useState("");
  const [memberSubmitting, setMemberSubmitting] = useState(false);
  const [memberError, setMemberError] = useState("");

  // Pre-check account type before attempting login
  const checkAccountType = async (identifier, tab) => {
    try {
      const apiBase = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");
      const response = await fetch(`${apiBase}/neon-db/check-account-type`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), schoolId: schoolData?.id }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.type || data.type === "none") {
        return { valid: true };
      }
      if (tab === "admin" && data.type !== "admin") {
        return { valid: false, error: "عذراً، هذا الحساب غير مصرح له بالدخول كمدير نظام" };
      }
      if (tab === "members" && data.type !== "gateway") {
        return { valid: false, error: "عذراً، هذا الحساب غير مخصص لبوابة الأعضاء" };
      }
      return { valid: true, type: data.type };
    } catch {
      return { valid: true }; // Proceed to server if check fails
    }
  };

  const handleMemberLogin = async (e) => {
    e.preventDefault();
    setMemberError("");
    if (!schoolData?.id) {
      setMemberError(isRTL ? "تعذر تحديد المدرسة. أعد تحميل الصفحة." : "Could not identify the school. Reload the page.");
      return;
    }
    setMemberSubmitting(true);
    try {
      // Pre-validate account type before login attempt
      const preCheck = await checkAccountType(memberUser, "members");
      if (!preCheck.valid) {
        setMemberError(preCheck.error);
        setMemberSubmitting(false);
        return;
      }

      const apiBase = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");
      const response = await fetch(`${apiBase}/neon-db/auth/gateway`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: memberUser.trim(),
          password: memberPass,
          schoolId: schoolData.id,
          branch_id: branchData?.id || localStorage.getItem("portal_branch_id") || null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        // This route is rate limited too, so a 429 lands here with the wait in
        // `retry_after`; without this it would read as "wrong password".
        if (response.status === 429) {
          const mins = Math.max(1, Math.ceil((data.retry_after || 0) / 60));
          throw new Error(isRTL
            ? `محاولات فاشلة كثيرة. يرجى المحاولة بعد ${mins} دقيقة.`
            : `Too many failed attempts. Try again in ${mins} minute(s).`);
        }
        throw new Error(data.error_ar || data.error || (isRTL ? "بيانات الدخول غير صحيحة" : "Invalid credentials"));
      }
      // Verify account_type from server
      if (data.account_type && data.account_type !== 'gateway') {
        setMemberError("عذراً، هذا الحساب غير مخصص لبوابة الأعضاء");
        setMemberSubmitting(false);
        return;
      }
      localStorage.setItem("portal_gateway_passed", "true");
      if (schoolSlug) localStorage.setItem("portal_school_slug", schoolSlug);
      navigate("/login");
    } catch (err) {
      setMemberError(err.message || (isRTL ? "فشل الدخول. تحقق من البيانات." : "Login failed."));
    } finally {
      setMemberSubmitting(false);
    }
  };

  const [searchSlugInput, setSearchSlugInput] = useState("");

  // Unified glass card tabs: admin login | members lock
  const [gwTab, setGwTab] = useState("admin"); // 'admin' | 'members'

  const FALLBACK_BG = "https://images.unsplash.com/photo-1510519138101-570d1dcb3d8e?q=80&w=2000&auto=format&fit=crop";

  // Fetch school details by slug or branch (resilient to Render cold starts)
  useEffect(() => {
    let isMounted = true;
    setLoadingSchool(true);
    setSchoolError(null);
    setServerDown(false);
    setWakingServer(false);

    const targetSlug = (isBranchSlug && branchData?.school_id ? branchData.slug : schoolSlug);
    if (!targetSlug) {
      setLoadingSchool(false);
      return () => { isMounted = false; };
    }

    const path = `/neon-db/public-school/${encodeURIComponent(targetSlug)}`;
    fetchJsonWithRetry(path, { attempts: 5, onRetry: () => { if (isMounted) setWakingServer(true); } })
      .then(({ res, data }) => {
        if (!isMounted) return;
        if (!res.ok) {
          if (res.status >= 500) {
            const err = new Error(data.error || "Server error");
            err.isServerDown = true;
            throw err;
          }
          throw new Error(data.error || (isRTL ? "المدرسة غير مسجلة أو الرابط غير صالح" : "School not found"));
        }
        if (data.school) {
          setSchoolData(data.school);
          if (isBranchSlug && branchData) {
            localStorage.setItem("portal_branch_id", branchData.id);
            localStorage.setItem("portal_branch_name", branchData.name);
            localStorage.setItem("active_branch_id", branchData.id);
          } else if (data.school.branch_id) {
            localStorage.setItem("portal_branch_id", data.school.branch_id);
            localStorage.setItem("portal_branch_name", data.school.branch_name || data.school.name);
          } else {
            localStorage.removeItem("portal_branch_id");
            localStorage.removeItem("portal_branch_name");
          }
        } else {
          throw new Error(isRTL ? "تعذر العثور على بيانات المدرسة" : "School data not found");
        }
        setLoadingSchool(false);
      })
      .catch((err) => {
        if (isMounted) {
          // Fallback: keep the gateway usable for the Al-Majd school even if the
          // backend is temporarily unreachable, so users are not blocked by the
          // "Server Unavailable" screen.
          if (targetSlug === "مدارس-المجد-العالمية") {
            setSchoolData({
              id: null,
              name: "مدارس المجد العالمية",
              name_ar: "مدارس المجد العالمية",
              name_en: "Al-Majd International Schools",
              slug: targetSlug,
              subscription_status: "active",
              plan: "basic",
              logo_url: "",
              background_image: "",
              branch_name: null,
              city: null,
            });
            setServerDown(false);
            setSchoolError(null);
            setLoadingSchool(false);
            return;
          }
          // فشل الاتصال بالخادم (شبكة/سيرفر متوقف) ≠ مدرسة غير موجودة
          const unreachable = err?.isServerDown || err?.isRetryable || err instanceof TypeError;
          setServerDown(unreachable);
          setSchoolError(unreachable
            ? (isRTL ? "تعذر الاتصال بخادم المنصة. تحقق من الاتصال وحاول مجدداً." : "Cannot reach the platform server. Check your connection and retry.")
            : (err.message || (isRTL ? "تعذر جلب بيانات المدرسة" : "Failed to load school")));
          setLoadingSchool(false);
        }
      });

    return () => { isMounted = false; };
  }, [schoolSlug, isBranchSlug, branchData, isRTL]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError("");
    setSubmitting(true);

    try {
      // Pre-validate account type before login attempt
      const preCheck = await checkAccountType(username, "admin");
      if (!preCheck.valid) {
        setLoginError(preCheck.error);
        setSubmitting(false);
        return;
      }

      const apiBase = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");
      const loginUrl = `${apiBase}/neon-db/auth/school-gateway`;

      const response = await fetch(loginUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: schoolSlug,
          username: username.trim(),
          password: password,
          branch_id: branchData?.id || localStorage.getItem("portal_branch_id") || null,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || (isRTL ? "بيانات الدخول غير صحيحة" : "Invalid login credentials"));
      }

      // Verify role from server response
      if (data.user?.role && data.user.role !== 'admin') {
        setLoginError("عذراً، هذا الحساب غير مصرح له بالدخول كمدير نظام");
        setSubmitting(false);
        return;
      }

      // Store Auth Session for School Admin
      const loggedUser = data.user || { role: "admin" };
      localStorage.setItem("portal_role", "admin");
      localStorage.setItem("portal_user", JSON.stringify(loggedUser));
      localStorage.setItem("portal_user_id", loggedUser.id);
      localStorage.setItem("portal_user_name", loggedUser.full_name || schoolData?.name || "مدير المدرسة");
      localStorage.setItem("portal_is_auth", "true");
      localStorage.setItem("portal_gateway_passed", "true");
      localStorage.setItem("portal_school_slug", schoolSlug);
      if (data.school?.id) {
        localStorage.setItem("portal_school_id", data.school.id);
      }
      if (branchData?.id) {
        localStorage.setItem("portal_branch_id", branchData.id);
        localStorage.setItem("portal_branch_name", branchData.name);
      }
      if (data.token) {
        localStorage.setItem("portal_jwt_token", data.token);
      }

      // Redirect to Admin Dashboard
      window.location.href = "/admin-dashboard";
    } catch (err) {
      setLoginError(err.message || (isRTL ? "فشل تسجيل الدخول. تحقق من اسم المستخدم وكلمة المرور." : "Login failed."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (!searchSlugInput.trim()) return;
    const clean = searchSlugInput.trim().toLowerCase().replace(/\s+/g, "-");
    navigate(`/gateway/${clean}`);
  };

  const backgroundUrl = branchData?.logo_url || schoolData?.background_image || FALLBACK_BG;
  const schoolName = isRTL
    ? (branchData?.name || schoolData?.name_ar || schoolData?.name || "بوابة إدارة المدرسة")
    : (branchData?.name_en || schoolData?.name_en || schoolData?.name || "School Management Gateway");
  const branchCity = branchData?.city || schoolData?.city || null;
  const branchLogo = branchData?.logo_url || schoolData?.logo_url || null;

  // State 1: No School Slug Provided (/gateway directly)
  if (!schoolSlug) {
    return (
      <div className="min-h-screen relative flex items-center justify-center p-4 overflow-hidden bg-slate-900" dir={isRTL ? "rtl" : "ltr"}>
        <div
          className="absolute inset-0 z-0 bg-cover bg-center opacity-25 filter blur-sm scale-105"
          style={{ backgroundImage: `url('${FALLBACK_BG}')` }}
        />
        <div className="absolute inset-0 z-0 bg-gradient-to-t from-slate-950 via-slate-900/90 to-slate-900/80" />

        <motion.div
          initial={{ opacity: 0, y: 25 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="w-full max-w-lg relative z-10"
        >
          <Card className="rounded-[32px] bg-white/95 backdrop-blur-2xl border border-white/20 shadow-[0_30px_70px_-15px_rgba(0,0,0,0.6)] p-8 text-center">
            <div className="h-16 w-16 rounded-2xl bg-stone-900 text-white flex items-center justify-center mx-auto mb-4 shadow-xl">
              <Building2 size={32} className="text-emerald-400" />
            </div>

            <h1 className="text-2xl font-black text-stone-900 mb-2">
              {isRTL ? "بوابة دخول المدارس المخصصة" : "Dedicated School Gateway"}
            </h1>
            <p className="text-stone-600 text-xs sm:text-sm leading-relaxed mb-6">
              {isRTL
                ? "لكل مدرسة مسجلة في منصة EduTrack رابط دخول خاص بها (مثل: /gateway/school-name). يمكنك إدخال رمز أو اسم مدرستك للانتقال مباشرة لبوابتها:"
                : "Each school registered on EduTrack has its unique gateway link (e.g. /gateway/school-name). Enter your school code or slug below:"}
            </p>

            <form onSubmit={handleSearchSubmit} className="space-y-3 mb-6">
              <div className="relative">
                <input id="field-gateway-input-5" name="input_5" aria-label="input 5"
                  type="text"
                  value={searchSlugInput}
                  onChange={(e) => setSearchSlugInput(e.target.value)}
                  placeholder={isRTL ? "أدخل معرّف أو اسم المدرسة (مثال: al-noor)" : "Enter school code (e.g. al-noor)"}
                  className="w-full h-13 rounded-2xl border-2 border-stone-200 bg-stone-50 px-4 text-sm font-bold text-stone-900 placeholder-stone-400 focus:outline-none focus:border-stone-900 focus:bg-white text-center transition-all"
                  dir="ltr"
                />
              </div>
              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-stone-900 text-white font-bold text-sm hover:bg-black flex items-center justify-center gap-2 shadow-md hover:scale-[1.01] active:scale-[0.99] transition-all"
              >
                <Search size={16} />
                <span>{isRTL ? "الانتقال إلى بوابة المدرسة" : "Go to School Gateway"}</span>
              </button>
            </form>

            <div className="pt-5 border-t border-stone-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <Link
                to="/register"
                className="w-full sm:w-auto flex-1 h-11 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 inline-flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Sparkles size={14} />
                {isRTL ? "طلب اشتراك لمدرسة جديدة" : "Register New School"}
              </Link>
              <Link
                to="/"
                className="w-full sm:w-auto flex-1 h-11 rounded-xl bg-stone-100 text-stone-700 font-bold text-xs hover:bg-stone-200 inline-flex items-center justify-center gap-1.5"
              >
                {isRTL ? "العودة للرئيسية" : "Back to Home"}
                {isRTL ? <ArrowLeft size={14} /> : <ArrowRight size={14} />}
              </Link>
            </div>
          </Card>
        </motion.div>
      </div>
    );
  }

  // State 2: Loading School Info
  if (loadingSchool) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4" dir={isRTL ? "rtl" : "ltr"}>
        <div className="text-center text-white">
          <div className="w-12 h-12 border-4 border-emerald-400/30 border-t-emerald-400 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-sm font-bold tracking-wide">
            {isRTL ? "جاري تهيئة بوابة المدرسة..." : "Loading school gateway..."}
          </p>
          {wakingServer && (
            <p className="text-xs text-amber-300 mt-2 font-bold">
              {isRTL ? "الخادم في وضع السكون، جاري إيقاظه — قد يستغرق ذلك دقيقة..." : "Server is waking up — this may take a minute..."}
            </p>
          )}
          <p className="text-xs text-slate-400 mt-1 font-mono">{schoolSlug}</p>
        </div>
      </div>
    );
  }

  // State 3: School Not Found / Error
  if (schoolError || !schoolData) {
    return (
      <div className="min-h-screen relative flex items-center justify-center p-4 bg-slate-950" dir={isRTL ? "rtl" : "ltr"}>
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md relative z-10"
        >
          <Card className="rounded-[32px] bg-white p-8 text-center shadow-2xl border border-stone-200">
            <div className="h-16 w-16 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4 shadow-inner">
              <AlertCircle size={32} />
            </div>

            <h2 className="text-xl font-black text-stone-900 mb-2">
              {serverDown
                ? (isRTL ? "الخادم غير متاح حالياً" : "Server Unavailable")
                : (isRTL ? "المدرسة غير موجودة أو الرابط غير صالح" : "School Gateway Not Found")}
            </h2>
            <p className="text-xs text-stone-500 mb-2 font-mono bg-stone-100 py-1.5 px-3 rounded-lg inline-block" dir="ltr">
              /gateway/{schoolSlug}
            </p>
            <p className="text-stone-600 text-xs leading-relaxed mb-6">
              {serverDown
                ? (isRTL
                  ? "تعذر الاتصال بخادم المنصة (قد تكون الخدمة متوقفة مؤقتاً). تحقق من اتصالك بالإنترنت ثم أعد المحاولة، أو تواصل مع الدعم الفني."
                  : "Could not reach the platform server (it may be temporarily down). Check your connection, retry, or contact support.")
                : (isRTL
                  ? "لم نتمكن من العثور على مدرسة مسجلة بهذا الرابط. يرجى مراجعة الرابط الذي وصلكم من إدارة منصة EduTrack أو التواصل مع الدعم الفني."
                  : "We could not find an active school with this gateway link. Please check the URL or contact EduTrack support.")}
            </p>

            <div className="space-y-2">
              {serverDown && (
                <button
                  onClick={() => window.location.reload()}
                  className="w-full h-12 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 inline-flex items-center justify-center gap-2 shadow-md cursor-pointer"
                >
                  {isRTL ? "إعادة المحاولة" : "Retry"}
                </button>
              )}
              <Link
                to="/register"
                className="w-full h-12 rounded-xl bg-stone-900 text-white font-bold text-xs hover:bg-black inline-flex items-center justify-center gap-2 shadow-md"
              >
                <Sparkles size={14} className="text-amber-400" />
                {isRTL ? "طلب تسجيل مدرسة جديدة" : "Register a School"}
              </Link>
              <Link
                to="/"
                className="w-full h-11 rounded-xl bg-stone-100 text-stone-700 font-bold text-xs hover:bg-stone-200 inline-flex items-center justify-center gap-1.5"
              >
                {isRTL ? "العودة للصفحة الرئيسية" : "Back to Home"}
              </Link>
            </div>
          </Card>
        </motion.div>
      </div>
    );
  }

  // State 4: School Gateway Login Form
  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 overflow-hidden" dir={isRTL ? "rtl" : "ltr"}>
      {/* Background with blur and custom overlay */}
      <div
        className="absolute inset-0 z-0 bg-cover bg-center transition-all duration-700"
        style={{
          backgroundImage: `url('${backgroundUrl}')`,
          filter: "brightness(0.5)",
          transform: "scale(1.05)",
        }}
      />
      <div className="absolute inset-0 z-0 bg-gradient-to-b from-black/30 via-black/50 to-black/70" />

      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, type: "spring" }}
        className="w-full max-w-sm relative z-10"
      >
        <Card className="rounded-3xl bg-white/95 backdrop-blur-xl border-0 shadow-[0_40px_80px_-20px_rgba(0,0,0,0.5)] overflow-hidden">
          {/* Header & School Branding */}
          <div className="px-8 pt-8 pb-5 text-center flex flex-col items-center">
            {schoolData.logo_url ? (
              <img
                src={schoolData.logo_url.startsWith('data:') ? schoolData.logo_url : (schoolData.logo_url.includes('?')
                  ? schoolData.logo_url + '&t=' + Date.now()
                  : schoolData.logo_url + '?t=' + Date.now())}
                alt={schoolName}
                className="h-16 w-auto mb-3 object-contain drop-shadow-md max-h-16 rounded-xl"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
            ) : (
              <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-stone-800 to-stone-900 text-white flex items-center justify-center mb-3 shadow-lg">
                <Building2 size={26} className="text-emerald-400" />
              </div>
            )}

            {schoolData.branch_name && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-[10px] font-black mb-1.5 shadow-xs">
                <span>{schoolData.branch_name}</span>
                {schoolData.city && <span className="text-emerald-600 font-semibold">• {schoolData.city}</span>}
              </span>
            )}
            <h1 className="text-xl font-extrabold text-stone-900 mb-1 leading-tight tracking-tight">
              {schoolName}
            </h1>
            {schoolData.parent_school_name && schoolData.parent_school_name !== schoolName && (
              <p className="text-stone-500 text-xs font-bold mb-1">
                {schoolData.parent_school_name}
              </p>
            )}
            <p className="text-stone-400 text-[11px] font-medium">
              {gwTab === "admin"
                ? (isRTL ? "لوحة الإدارة والتحكم" : "Management Portal")
                : (isRTL ? "بوابة أعضاء المدرسة" : "School Members Gateway")}
            </p>
          </div>

          {/* Tabs: System Admin | School Members */}
          <div className="px-8 pt-1">
            <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-stone-100 rounded-2xl">
              <button
                type="button"
                onClick={() => setGwTab("admin")}
                className={`h-10 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 transition-all ${gwTab === "admin" ? "bg-stone-900 text-white shadow-md" : "text-stone-500 hover:text-stone-800"}`}
              >
                <Shield size={14} />{isRTL ? "مدير النظام" : "System Admin"}
              </button>
              <button
                type="button"
                onClick={() => setGwTab("members")}
                className={`h-10 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 transition-all ${gwTab === "members" ? "bg-emerald-600 text-white shadow-md" : "text-stone-500 hover:text-stone-800"}`}
              >
                <Users size={14} />{isRTL ? "أعضاء المدرسة" : "School Members"}
              </button>
            </div>
          </div>

          {/* Forms */}
          <div className="px-8 pb-8 pt-4">
            <AnimatePresence mode="wait">
              {gwTab === "admin" ? (
              <motion.form
                key="gw-admin"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.2 }}
                onSubmit={handleLogin}
                className="space-y-3.5"
              >
              <AnimatePresence mode="wait">
                {loginError && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 mb-1">
                      <AlertCircle className="shrink-0 mt-0.5" size={15} />
                      <p className="text-[12px] font-bold leading-relaxed">{loginError}</p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="space-y-1">
                <label htmlFor="field-gateway-input-4" className="block text-[11px] font-bold uppercase tracking-wider text-stone-400 px-1">
                  {isRTL ? "اسم المستخدم" : "Username"}
                </label>
                <input id="field-gateway-input-4" name="input_4" aria-label="input 4"
                  type="text"
                  required
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={isRTL ? "اسم المستخدم" : "Username"}
                  className="w-full h-11 rounded-xl border border-stone-200 bg-stone-50/80 text-[13px] font-semibold text-stone-900 px-3.5 placeholder-stone-400 focus:outline-none focus:border-stone-800 focus:bg-white transition-all text-start"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="field-gateway-input-3" className="block text-[11px] font-bold uppercase tracking-wider text-stone-400 px-1">
                  {isRTL ? "كلمة المرور" : "Password"}
                </label>
                <div className="relative">
                  <input id="field-gateway-input-3" name="input_3" aria-label="input 3"
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-11 rounded-xl border border-stone-200 bg-stone-50/80 text-[13px] font-semibold text-stone-900 px-3.5 placeholder-stone-400 focus:outline-none focus:border-stone-800 focus:bg-white transition-all text-start"
                    style={{ paddingInlineEnd: "2.8rem" }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className={`absolute inset-y-0 flex items-center justify-center text-stone-400 hover:text-stone-700 w-10 cursor-pointer transition-colors ${
                      isRTL ? "left-1" : "right-1"
                    }`}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 mt-1 rounded-xl bg-stone-900 text-white font-extrabold text-[13px] tracking-wide hover:bg-black hover:scale-[1.01] active:scale-[0.99] disabled:opacity-70 disabled:scale-100 transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-stone-900/25"
              >
                {submitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>{isRTL ? "جاري التحقق..." : "Verifying..."}</span>
                  </>
                ) : (
                  <span>{isRTL ? "دخول" : "Login"}</span>
                )}
              </button>
              </motion.form>
              ) : (
              <motion.form
                key="gw-members"
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={{ duration: 0.2 }}
                onSubmit={handleMemberLogin}
                className="space-y-3.5"
              >
              {memberError && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-600">
                  <AlertCircle className="shrink-0 mt-0.5" size={15} />
                  <p className="text-[12px] font-bold leading-relaxed">{memberError}</p>
                </div>
              )}
              <input id="field-gateway-input-2" name="input_2" aria-label="input 2"
                type="text"
                required
                value={memberUser}
                onChange={(e) => setMemberUser(e.target.value)}
                placeholder={isRTL ? "اسم مستخدم المدرسة" : "School username"}
                className="w-full h-11 rounded-xl border border-stone-200 bg-stone-50/80 text-[13px] font-semibold text-stone-900 px-3.5 placeholder-stone-400 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all text-start"
              />
              <input id="field-gateway-input-1" name="input_1" aria-label="input 1"
                type="password"
                required
                value={memberPass}
                onChange={(e) => setMemberPass(e.target.value)}
                placeholder={isRTL ? "كلمة مرور المدرسة" : "School password"}
                className="w-full h-11 rounded-xl border border-stone-200 bg-stone-50/80 text-[13px] font-semibold text-stone-900 px-3.5 placeholder-stone-400 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all text-start"
              />
              <button
                type="submit"
                disabled={memberSubmitting}
                className="w-full h-11 rounded-xl bg-emerald-600 text-white font-extrabold text-[13px] tracking-wide hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-70 transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25"
              >
                {memberSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>{isRTL ? "جاري التحقق..." : "Verifying..."}</span>
                  </>
                ) : (
                  <span>{isRTL ? "دخول الأعضاء" : "Members Login"}</span>
                )}
              </button>

                <p className="text-[11px] text-center text-stone-400 leading-relaxed">
                  {isRTL ? "للمعلمين والطلاب والموظفين — أدخل بيانات المدرسة المشتركة للانتقال لاختيار البوابة" : "For teachers, students and staff — enter the shared school credential to reach the portals"}
                </p>
              </motion.form>
              )}
            </AnimatePresence>

            <div className="pt-3 mt-4 border-t border-stone-100 flex items-center justify-between text-[11px] text-stone-400">
              <span className="font-mono">{schoolData.slug || schoolSlug}</span>
              <Link to="/" className="text-stone-500 hover:text-stone-800 font-bold transition-colors">
                {isRTL ? "EduTrack" : "EduTrack"}
              </Link>
            </div>
          </div>
        </Card>
      </motion.div>
    </div>
  );
}