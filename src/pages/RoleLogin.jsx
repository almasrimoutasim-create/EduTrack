import React, { useState, useEffect } from "react";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/LanguageContext";
import { useNavigate } from "react-router-dom";
import {
  User,
  GraduationCap,
  Users,
  ShieldCheck,
  Settings,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  X
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Card } from "@/components/ui/card";

const btnOutline = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-all border-2 border-stone-200 bg-white/50 backdrop-blur-md text-stone-800 hover:bg-stone-100 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

export default function RoleLogin() {
  const { login, appPublicSettings } = useAuth();
  const { language, setLanguage } = useLanguage();
  const navigate = useNavigate();
  const isRTL = language === "ar";

  // Popup state
  const [selectedRole, setSelectedRole] = useState(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // School branding (Option A: members arriving via /gateway/:slug see their school)
  const getCachedBrand = () => {
    try {
      const storedSlug = (localStorage.getItem("portal_school_slug") || "").trim();
      // فك تشفير الـ query param بأمان قبل المقارنة مع الـ cache
      const rawParam = new URLSearchParams(window.location.search).get("school") || "";
      let querySlug = "";
      try {
        querySlug = decodeURIComponent(rawParam).trim();
      } catch {
        querySlug = rawParam.trim();
      }
      const slug = querySlug || storedSlug;
      const cached = localStorage.getItem("portal_cached_school_brand");
      if (cached) {
        const parsed = JSON.parse(cached);
        // مطابقة مرنة: تجاهل الفرق بين المسافات والشرطات
        const normalize = (s) => (s || "").replace(/-/g, " ").toLowerCase().trim();
        if (!slug || !parsed.slug || normalize(parsed.slug) === normalize(slug) || parsed.id === slug) {
          return parsed;
        }
      }
    } catch { /* ignore */ }
    return null;
  };

  const [schoolBrand, setSchoolBrand] = useState(getCachedBrand);
  useEffect(() => {
    // ── مصدر بيانات المدرسة: localStorage أولاً، ثم معامل ?school= ──
    // ── مع فك التشفير ومعالجة الشرطات للمطابقة المرنة ──
    const storedSlug = (localStorage.getItem("portal_school_slug") || "").trim();

    // فك تشفير الـ query param بأمان
    const rawQueryParam = new URLSearchParams(window.location.search).get("school") || "";
    const querySlug = (() => {
      try {
        const decoded = decodeURIComponent(rawQueryParam);
        const normalized = decoded.replace(/-/g, " ").trim();
        console.log("[RoleLogin] 📌 Raw school param  :", rawQueryParam);
        console.log("[RoleLogin] ✅ Decoded slug       :", decoded);
        console.log("[RoleLogin] 🔄 Normalized (spaces):", normalized);
        // نُعيد الـ decoded (بالشرطات) — الـ API يقبله
        return decoded.trim();
      } catch (e) {
        console.warn("[RoleLogin] ⚠️ Failed to decode school param:", rawQueryParam, e);
        return rawQueryParam.trim();
      }
    })();

    const slug = storedSlug || querySlug;
    console.log("[RoleLogin] 🏫 Stored slug      :", storedSlug || "(none)");
    console.log("[RoleLogin] 🏫 Final slug used   :", slug || "(none)");

    if (!slug) return;
    let alive = true;
    const apiBase = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");

    // مطابقة مرنة: نحاول الـ slug أولاً، ثم النسخة بالمسافات إذا فشل الأول
    const tryFetch = (s) =>
      fetch(`${apiBase}/neon-db/public-school/${encodeURIComponent(s)}`)
        .then(r => r.json().catch(() => ({})));

    const slugWithSpaces = slug.replace(/-/g, " ").trim();
    const slugWithDashes = slug.replace(/\s+/g, "-").trim();

    console.log("[RoleLogin] 🔍 Trying slug variants:", { slugWithDashes, slugWithSpaces });

    // نُحاول الـ slug الأصلي أولاً، ثم البديل إذا لم تُوجد نتيجة
    tryFetch(slugWithDashes)
      .then(d => {
        if (alive && d?.school) {
          console.log("[RoleLogin] ✅ Matched school (dash slug):", d.school.name || d.school.name_ar);
          return d;
        }
        // جرب الـ slug بالمسافات
        console.log("[RoleLogin] 🔄 Retrying with space slug:", slugWithSpaces);
        return tryFetch(slugWithSpaces);
      })
      .then(d => {
        if (alive && d?.school) {
          console.log("[RoleLogin] ✅ Final matched school:", d.school.name || d.school.name_ar);
          setSchoolBrand(d.school);
          try {
            localStorage.setItem("portal_cached_school_brand", JSON.stringify(d.school));
          } catch { /* ignore */ }
          if (!storedSlug) {
            try { localStorage.setItem("portal_school_slug", slug); } catch { /* ignore */ }
          }
          if (d.school.branch_id) {
            localStorage.setItem("portal_branch_id", d.school.branch_id);
            localStorage.setItem("portal_branch_name", d.school.branch_name || d.school.name);
          }
        } else if (alive) {
          console.warn("[RoleLogin] ❌ No school matched for slug:", slug);
        }
      })
      .catch(() => {})
      .finally(() => { /* brand is optional — the screen renders without it */ });
    return () => { alive = false; };
  }, []);

  const roles = [
    { id: "admin", icon: Settings, label: { ar: "مدير النظام", en: "System Admin" }, color: "bg-stone-900 text-white", desc: { ar: "لوحة التحكم الرئيسية والإعدادات العامة.", en: "Main dashboard and system settings." }, path: "/admin-dashboard" },
    { id: "teacher", icon: GraduationCap, label: { ar: "بوابة المعلم", en: "Teacher Portal" }, color: "bg-indigo-600 text-white", desc: { ar: "إدارة الفصول والحضور والدرجات.", en: "Manage classes, attendance, and grades." }, path: "/teacher-portal" },
    { id: "student", icon: User, label: { ar: "بوابة الطالب", en: "Student Portal" }, color: "bg-teal-600 text-white", desc: { ar: "الجدول الدراسي والنتائج والأنشطة.", en: "Schedule, results, and activities." }, path: "/student-portal" },
    { id: "parent", icon: Users, label: { ar: "بوابة ولي الأمر", en: "Parent Portal" }, color: "bg-rose-600 text-white", desc: { ar: "متابعة تقدم أبنائك الأكاديمي.", en: "Track your children's academic progress." }, path: "/parent-portal" },
    { id: "staff", icon: ShieldCheck, label: { ar: "بوابة الموظف", en: "Staff Portal" }, color: "bg-blue-600 text-white", desc: { ar: "الأنظمة المساندة والأقسام الإدارية.", en: "Support systems and departments." }, path: "/staff-portal" }
  ];

  const toggleLanguage = () => {
    setLanguage(language === "ar" ? "en" : "ar");
  };

  const openLoginPopup = (role) => {
    setSelectedRole(role);
    setIdentifier("");
    setPassword("");
    setShowPassword(false);
    setErrorMsg("");
  };

  const closeLoginPopup = () => {
    setSelectedRole(null);
    setIdentifier("");
    setPassword("");
    setShowPassword(false);
    setErrorMsg("");
    setLoading(false);
  };

  const getPlaceholder = (roleId) => {
    if (roleId === "student") return isRTL ? "أدخل اسم المستخدم أو البريد الإلكتروني أو الرقم الأكاديمي" : "Enter username, Student ID, or Email";
    if (roleId === "teacher") return isRTL ? "أدخل البريد الإلكتروني أو الرقم الوظيفي" : "Enter Teacher ID or Email";
    if (roleId === "parent") return isRTL ? "أدخل البريد الإلكتروني المسجل لولي الأمر" : "Enter Parent Email";
    if (roleId === "bus") return isRTL ? "أدخل البريد الإلكتروني لمشرف الحافلة" : "Enter Supervisor Email";
    if (roleId === "admin") return isRTL ? "أدخل بريد المدير الإلكتروني" : "Enter Admin Email";
    return isRTL ? "أدخل البريد الإلكتروني أو الرقم الوظيفي" : "Enter Email or Employee ID";
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setLoading(true);
    const resolvedRole = selectedRole.id;

    try {
      // School context: the brand loaded for this gateway link, or the last
      // school this browser authenticated against. The server also resolves the
      // admin's own school when neither is present.
      const schoolContextId = schoolBrand?.id || localStorage.getItem("portal_school_id") || null;

      // Security: when selecting admin, verify the account isn't a school-member / gateway account
      if (resolvedRole === "admin") {
        try {
          const apiBase = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");
          const checkUrl = apiBase ? `${apiBase}/neon-db/check-account-type` : '/neon-db/check-account-type';
          const chk = await fetch(checkUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: identifier.trim(), schoolId: schoolContextId })
          }).then(r => r.json()).catch(() => null);
          if (chk && chk.type && chk.type !== 'admin' && chk.type !== 'none') {
            const typeLabels = {
              gateway: isRTL ? "حساب أعضاء المدرسة" : "School member account",
              teacher: isRTL ? "حساب معلم" : "Teacher account",
              student: isRTL ? "حساب طالب" : "Student account",
              staff: isRTL ? "حساب موظف" : "Staff account"
            };
            setErrorMsg(isRTL
              ? `هذا الحساب من نوع "${typeLabels[chk.type] || chk.type}" — استخدم البوابة المناسبة.`
              : `This is a "${typeLabels[chk.type] || chk.type}" — use the correct portal.`);
            setLoading(false);
            return;
          }
        } catch {
          // If check fails, log but still proceed with login
          console.warn('check-account-type failed, proceeding with login...');
        }
      }

      await login(resolvedRole, identifier.trim(), password, schoolContextId);
      window.location.href = selectedRole.path || "/";
    } catch (err) {
      console.error("Login failed:", err);
      let message = err.message || 'فشل تسجيل الدخول';
      // A 429 is the rate limiter, not a wrong password — and it is not the
      // moment to spend another request on the wrong-portal hint. The answer
      // is "wait", not "try a different portal".
      if (err.status === 429) {
        const mins = Math.max(1, Math.ceil((err.retryAfter || 0) / 60));
        setErrorMsg(isRTL
          ? `تم إيقاف محاولات الدخول مؤقتاً بعد محاولات فاشلة كثيرة. أعد المحاولة بعد ${mins} دقيقة.`
          : `Login paused after too many failed attempts. Try again in ${mins} minute(s).`);
        return;
      }
      if (err.message.includes("Failed to fetch")) {
        message = isRTL ? "عذراً، تعذر الاتصال بالخادم. يرجى التحقق من الشبكة." : "Connection failed. Please check your network.";
      } else if (err.message.includes("Admin account not found") || (resolvedRole === 'admin' && err.message.includes("account not found"))) {
        message = isRTL ? "لم يتم العثور على حسابك كمدير نظام. تأكد من أنك تستخدم البريد الصحيح." : "Admin account not found. Make sure you're using the correct admin email.";
      } else if (err.message.includes("Teacher account not found") || (resolvedRole === 'teacher' && err.message.includes("account not found"))) {
        message = isRTL ? "لم يتم العثور على حساب المعلم أو أن الحساب غير نشط حالياً. تأكد من استخدام البريد أو الرقم الوظيفي الصحيح." : "Teacher account not found or inactive. Make sure you're using the correct email or ID.";
      } else if (err.message.includes("Student account not found") || (resolvedRole === 'student' && err.message.includes("account not found"))) {
        message = isRTL ? "لم يتم العثور على حساب الطالب أو أن الحساب غير نشط حالياً. تأكد من استخدام البريد أو الرقم الأكاديمي الصحيح." : "Student account not found or inactive.";
      } else if (err.message.includes("Staff account not found") || (resolvedRole === 'staff' && err.message.includes("account not found"))) {
        message = isRTL ? "لم يتم العثور على حساب الموظف أو أن الحساب غير نشط حالياً." : "Staff account not found or inactive.";
      } else if (err.message.includes("Bus supervisor account not found") || (resolvedRole === 'bus' && err.message.includes("account not found"))) {
        message = isRTL ? "لم يتم العثور على حساب مشرف الحافلة أو أن الحساب غير نشط حالياً." : "Bus supervisor account not found or inactive.";
      } else if (err.message.includes("No student accounts found") || (resolvedRole === 'parent' && err.message.includes("account not found"))) {
        message = isRTL ? "لم يتم العثور على حساب ولي الأمر المرتبط بهذا البريد." : "No student accounts found linked to this parent email.";
      } else if (err.message.toLowerCase().includes("invalid password") || err.message.toLowerCase().includes("credentials")) {
        message = isRTL ? "كلمة المرور غير صحيحة، يرجى المحاولة مرة أخرى." : "Incorrect password. Please try again.";
      } else if (err.message.toLowerCase().includes("not found")) {
        message = isRTL ? "الحساب غير مسجل في النظام أو غير نشط حالياً." : "Account not registered or inactive.";
      }

      // The credentials were rejected — it is usually because the person
      // opened the wrong portal, so ask the server which one owns the account
      // and turn a generic failure into an actionable pointer.
      const isNetworkError = err.message?.includes("Failed to fetch");
      if (!isNetworkError && identifier.trim()) {
        try {
          const apiBase = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");
          const checkUrl = apiBase ? `${apiBase}/neon-db/check-account-type` : "/neon-db/check-account-type";
          const chk = await fetch(checkUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ identifier: identifier.trim(), schoolId: schoolBrand?.id || null })
          }).then((r) => r.json()).catch(() => null);

          const typeLabels = {
            gateway: isRTL ? "حساب أعضاء المدرسة" : "School member account",
            admin: isRTL ? "حساب مدير النظام" : "System admin account",
            teacher: isRTL ? "حساب معلم" : "Teacher account",
            student: isRTL ? "حساب طالب" : "Student account",
            staff: isRTL ? "حساب موظف" : "Staff account"
          };
          const portalLabel = {
            admin: isRTL ? "مدير النظام" : "System Admin",
            teacher: isRTL ? "المعلم" : "Teacher",
            student: isRTL ? "الطالب" : "Student",
            staff: isRTL ? "الموظف" : "Staff"
          };
          if (chk?.type && chk.type !== "none" && chk.type !== selectedRole.id && typeLabels[chk.type]) {
            message = isRTL
              ? `بيانات الدخول صحيحة لكنها تخص «${typeLabels[chk.type]}» — افتح بوابة ${portalLabel[chk.type] || chk.type} بدلاً من هذه.`
              : `Those credentials belong to a "${typeLabels[chk.type]}" — open the ${portalLabel[chk.type] || chk.type} portal instead.`;
          }
        } catch {
          // A failed hint lookup must never replace the real error.
        }
      }

      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  };

  // ── Deep link: /login?role=student&sid=<id|email>[&school=<slug>] ──
  // The admin shares a personal link with each student/teacher. `role` picks
  // the portal and `sid` pre-fills the identifier, so the recipient only
  // types their password instead of hunting for the right card.
  // Read once at mount: the params are consumed below, then stripped from the
  // URL so a refresh (or Back) doesn't reopen the popup behind the user.
  const [deepLink] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return {
        roleId: (params.get("role") || "").trim().toLowerCase(),
        identifier: (params.get("sid") || "").trim(),
      };
    } catch {
      return { roleId: "", identifier: "" };
    }
  });
  const [deepLinkApplied, setDeepLinkApplied] = useState(false);

  useEffect(() => {
    // Every role has its own popup now, so a shared link opens straight away —
    // there is no gateway lock left to clear first.
    if (deepLinkApplied || !deepLink.roleId) return;
    const role = roles.find((r) => r.id === deepLink.roleId);
    if (!role) return;

    setDeepLinkApplied(true);
    // openLoginPopup clears the field, so the prefill goes after it.
    openLoginPopup(role);
    if (deepLink.identifier) setIdentifier(deepLink.identifier);

    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("role");
      url.searchParams.delete("sid");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    } catch { /* history unavailable — the link is simply re-consumed on reload */ }
  }, [deepLink, deepLinkApplied, roles]);

  const brandName = schoolBrand?.name_ar || schoolBrand?.name
    || appPublicSettings?.public_settings?.school_name_ar || "EduTrack";
  // Branding assets can be stored as absolute URLs / data URIs or as relative
  // paths served by the backend. Normalise both (same rule as the sidebars).
  const resolveAssetUrl = (url) => {
    const trimmed = String(url || "").trim();
    if (!trimmed) return "";
    if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
    const apiBase = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");
    return `${apiBase}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
  };
  const FALLBACK_BG = "https://images.unsplash.com/photo-1510519138101-570d1dcb3d8e?q=80&w=2000&auto=format&fit=crop";
  // Prefer the school resolved from `/public-school/:slug`: unlike
  // `public-settings` it needs no session/JWT, so it still resolves after the
  // teacher logs out (when `portal_school_id`/`portal_jwt_token` are wiped).
  const brandLogo = resolveAssetUrl(
    schoolBrand?.logo_url || appPublicSettings?.public_settings?.school_logo
  ) || null;
  const brandBg = resolveAssetUrl(schoolBrand?.background_image)
    || appPublicSettings?.public_settings?.school_background_image
    || FALLBACK_BG;

  // background-image can't report load failures, so preload it and fall back
  // to the default gradient image when the stored URL is broken/empty.
  const [bgUrl, setBgUrl] = useState(brandBg || FALLBACK_BG);
  useEffect(() => {
    let alive = true;
    const img = new Image();
    img.onload = () => { if (alive) setBgUrl(brandBg); };
    img.onerror = () => { if (alive) setBgUrl(FALLBACK_BG); };
    img.src = brandBg;
    return () => { alive = false; };
  }, [brandBg]);

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col items-center justify-center p-4 md:p-8 relative overflow-hidden" dir={isRTL ? "rtl" : "ltr"}>
      {/* Decorative Background Elements */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden">
        {/* School cover art — a faint wash behind the cards keeps each school's
            branding on this screen without hurting text contrast. */}
        {schoolBrand?.background_image && (
          <div
            className="absolute inset-0 bg-cover bg-center opacity-[0.07]"
            style={{ backgroundImage: `url('${bgUrl}')` }}
          />
        )}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-primary/5 rounded-full blur-[100px]" />
        <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-indigo-500/5 rounded-full blur-[100px]" />
      </div>

      {/* Language Switcher */}
      <div className="absolute top-4 end-4 z-50">
        <button
          onClick={toggleLanguage}
          className={`${btnOutline} h-10 px-4 font-bold text-[10px] gap-1.5 shadow-sm`}
        >
          {language === "ar" ? "English" : "العربية"}
          <Sparkles size={14} className="text-primary" />
        </button>
      </div>

      <div className="max-w-6xl w-full relative z-10 mx-auto px-4">
        {/* Header - Always LTR for proper centering */}
        <header className="text-center mb-8 space-y-2 flex flex-col items-center justify-center w-full" dir="ltr">
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="flex items-center justify-center h-14 w-14 rounded-xl bg-white text-stone-900 shadow-xl mb-4 border border-stone-200 overflow-hidden"
          >
            {brandLogo ? (
              <img src={brandLogo} alt={brandName} className="h-full w-full object-contain p-1.5" onError={(e) => { e.currentTarget.style.display = "none"; }} />
            ) : (
              <div className="w-full h-full bg-stone-900 flex items-center justify-center text-white">
                <Lock size={26} />
              </div>
            )}
          </motion.div>
          <motion.h1
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="text-3xl md:text-4xl font-serif font-black text-stone-900 tracking-tight"
          >
            Edu<span className="text-primary">Track</span>
          </motion.h1>
          <motion.p
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.1 }}
            className="text-stone-400 text-sm font-medium max-w-lg"
          >
            {isRTL ? "نظام إدارة التعليم الذكي. اختر بوابتك للمتابعة." : "Smart Education Management System. Choose your portal to continue."}
          </motion.p>
          {schoolBrand && (
            <motion.div
              initial={{ y: 10, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="inline-flex items-center gap-2 bg-emerald-50 border border-emerald-100 text-emerald-800 rounded-full px-4 py-1.5 text-xs font-black shadow-sm"
            >
              {brandLogo ? (
                <img src={brandLogo} alt="" className="h-5 w-5 rounded-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
              ) : null}
              {isRTL ? `بوابة ${schoolBrand.name_ar || schoolBrand.name || ""}` : `${schoolBrand.name_en || schoolBrand.name || ""} Portal`}
            </motion.div>
          )}
        </header>

        <motion.div
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          initial="hidden"
          animate="visible"
          variants={{
            visible: { transition: { staggerChildren: 0.1 } }
          }}
        >
          {roles.map((role) => (
            <motion.div
              key={role.id}
              variants={{
                hidden: { y: 20, opacity: 0 },
                visible: { y: 0, opacity: 1 }
              }}
              whileHover={{ y: -5 }}
              onClick={() => role.id === "staff" ? navigate("/staff-portal") : openLoginPopup(role)}
              className="group cursor-pointer"
            >
              <Card className="p-8 border-none shadow-sm hover:shadow-2xl transition-all duration-500 rounded-[24px] bg-white relative overflow-hidden h-full flex flex-col !items-center text-center-keep">
                <div className="flex-1 flex flex-col !items-center justify-center text-center-keep w-full">
                  <div className={`h-16 w-16 rounded-[20px] ${role.color} flex items-center justify-center mb-4 shadow-xl group-hover:scale-110 transition-transform duration-500`}>
                    <role.icon size={32} />
                  </div>

                  <h3 className="w-full !text-center text-center-keep text-lg font-['Cairo'] font-black text-stone-900 mb-1.5 group-hover:text-primary transition-colors">
                    {isRTL ? role.label.ar : role.label.en}
                  </h3>
                  <p className="w-full !text-center text-center-keep text-stone-400 text-xs font-medium font-['Cairo']">
                    {isRTL ? role.desc.ar : role.desc.en}
                  </p>
                </div>

                <div className="pt-4 flex justify-center w-full">
                  <div className={`h-8 w-8 rounded-full border-2 border-stone-50 flex items-center justify-center text-stone-200 group-hover:border-primary group-hover:text-primary transition-all duration-500`}>
                    {isRTL ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
                  </div>
                </div>

                {/* Hover Background Pattern */}
                <div className="absolute top-0 right-0 p-4 opacity-0 group-hover:opacity-5 transition-opacity pointer-events-none">
                  <role.icon size={60} />
                </div>
              </Card>
            </motion.div>
          ))}
        </motion.div>

        <footer className="mt-12 text-center">
          <p className="text-stone-400 text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2">
            {isRTL ? "مدعوم من" : "Powered by"}
            <span className="text-stone-900 font-black">EduTrack Advanced Engine</span>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            V 2.0.4
          </p>
        </footer>
      </div>

      {/* ============================================ */}
      {/*   LOGIN POPUP MODAL (OVERLAY)                */}
      {/* ============================================ */}
      <AnimatePresence>
        {selectedRole && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm"
              onClick={closeLoginPopup}
            />

            {/* Modal */}
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 30 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 30 }}
              transition={{ type: "spring", stiffness: 400, damping: 30 }}
              className="fixed inset-0 z-[101] flex items-center justify-center p-4"
              onClick={(e) => { if (e.target === e.currentTarget) closeLoginPopup(); }}
            >
              <div
                className="w-full max-w-md rounded-[28px] bg-white shadow-[0_25px_80px_rgba(0,0,0,0.25)] border border-stone-100 overflow-hidden relative"
                dir={isRTL ? "rtl" : "ltr"}
              >
                {/* Modal Header */}
                <div className="relative p-6 pb-4">
                  {/* Close Button */}
                  <button
                    onClick={closeLoginPopup}
                    className="absolute top-4 end-4 h-8 w-8 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-stone-400 hover:text-stone-700 transition-all cursor-pointer z-10"
                  >
                    <X size={16} />
                  </button>

                  <div className="flex items-center gap-4">
                    <div className={`h-14 w-14 rounded-[16px] ${selectedRole.color} flex items-center justify-center shadow-lg shrink-0`}>
                      <selectedRole.icon size={28} />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-lg font-black text-stone-900 font-sans leading-tight">
                        {isRTL ? selectedRole.label.ar : selectedRole.label.en}
                      </h2>
                      <p className="text-stone-400 text-xs font-medium mt-0.5">
                        {isRTL ? "أدخل بيانات الاعتماد الآمنة للدخول" : "Enter your secure credentials to sign in"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Divider */}
                <div className="h-px bg-stone-100 mx-6" />

                {/* Login Form */}
                <form onSubmit={handleLogin} className="p-6 space-y-5">

                  {/* Error Alert */}
                  <AnimatePresence mode="wait">
                    {errorMsg && (
                      <motion.div
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-rose-50 border border-rose-100 text-rose-600"
                      >
                        <AlertCircle className="shrink-0 mt-0.5" size={15} />
                        <p className="text-xs font-bold leading-relaxed">{errorMsg}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Identifier Field */}
                  <div className="space-y-2">
                    <label htmlFor="field-rolelogin-input-2" className="block text-[11px] font-black uppercase tracking-wider text-stone-500">
                      {selectedRole.id === "student"
                        ? (isRTL ? "اسم المستخدم / البريد / الرقم الأكاديمي" : "Username / Email / Student ID")
                        : (isRTL ? "البريد الإلكتروني / المعرف" : "Email / Identifier")}
                    </label>
                    <input id="field-rolelogin-input-2" name="input_2" aria-label="input 2"
                      type="text"
                      required
                      autoFocus
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={getPlaceholder(selectedRole.id)}
                      className="w-full h-12 rounded-xl border border-stone-200 bg-stone-50 text-sm font-semibold text-stone-900 px-4 placeholder-stone-300 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-sans text-start"
                    />
                  </div>

                  {/* Password Field */}
                  <div className="space-y-2">
                    <label htmlFor="field-rolelogin-input-1" className="block text-[11px] font-black uppercase tracking-wider text-stone-500">
                      {isRTL ? "كلمة المرور" : "Password"}
                    </label>
                    <div className="relative">
                      <input id="field-rolelogin-input-1" name="input_1" aria-label="input 1"
                        type={showPassword ? "text" : "password"}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full h-12 rounded-xl border border-stone-200 bg-stone-50 text-sm font-semibold text-stone-900 px-4 placeholder-stone-300 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-sans text-start"
                        style={{
                          paddingInlineEnd: '3rem'
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className={`absolute inset-y-0 flex items-center justify-center text-stone-400 hover:text-stone-600 w-10 h-10 my-auto cursor-pointer ${isRTL ? "left-1" : "right-1"
                          }`}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 rounded-xl bg-primary text-white font-black text-sm tracking-wide shadow-lg shadow-primary/20 hover:bg-primary/90 hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50 disabled:scale-100 transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    {loading ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                        <span>{isRTL ? "جاري التحقق..." : "Verifying..."}</span>
                      </>
                    ) : (
                      <>
                        <Lock size={15} />
                        <span>{isRTL ? "تسجيل دخول آمن" : "Secure Sign In"}</span>
                      </>
                    )}
                  </button>

                  {/* Security Badge */}
                  <div className="text-center pt-2">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-stone-300 flex items-center justify-center gap-1.5">
                      <Lock size={9} />
                      {isRTL ? "اتصال مشفر وآمن" : "Encrypted & Secure Connection"}
                    </p>
                  </div>
                </form>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
