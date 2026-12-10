import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { entities } from "@/api/dbClient";
import { useLanguage } from "@/lib/LanguageContext";
import PageHeader from "@/components/shared/PageHeader";
import AdminRecordedVideosManager from "@/components/admin/AdminRecordedVideosManager";
import AdminStudyMaterialsManager from "@/components/admin/AdminStudyMaterialsManager";
import { Video, BookOpen, BookMarked, GraduationCap } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Route: /materials — مدير النظام يدخل هنا المواد الدراسية وكتب المنهج ليراها الطلاب.
 * 1) Curriculum Textbooks (كتب المنهج) → study_materials (type="textbook")
 * 2) Digital study materials (PDF/notes/links) → study_materials
 * 3) Recorded YouTube videos → teacher_youtube_videos
 *
 * The Sudanese/British switch lives at page level (directly under the header,
 * above the tabs) so it is always visible, and applies to both the textbooks
 * and the digital-materials tabs. Materials created under a curriculum are
 * saved with curriculum="sudanese"|"british"|"kindergarten_1"|"kindergarten_2"; each student only sees the
 * materials of the curriculum registered in their own file.
 */
const CURRICULA = [
  { value: "sudanese", labelAr: "المنهج السوداني", labelEn: "Sudanese Curriculum" },
  { value: "british", labelAr: "المنهج البريطاني", labelEn: "British Curriculum" },
  { value: "kindergarten_1", labelAr: "الروضة المستوى الأول", labelEn: "Kindergarten Level 1" },
  { value: "kindergarten_2", labelAr: "الروضة المستوى الثاني", labelEn: "Kindergarten Level 2" },
];

const readStoredCurriculum = () => {
  try {
    const stored = localStorage.getItem("mfa-materials-curriculum");
    if (CURRICULA.some(c => c.value === stored)) return stored;
    // Migrate the older per-tab keys used inside AdminStudyMaterialsManager.
    return localStorage.getItem("mfa-materials-curriculum-textbooks") === "british" ||
      localStorage.getItem("mfa-materials-curriculum-materials") === "british"
      ? "british"
      : "sudanese";
  } catch {
    return "sudanese";
  }
};

export default function Materials() {
  const { language } = useLanguage();
  const isRTL = language === "ar";
  const [tab, setTab] = useState("textbooks");
  const [curriculum, setCurriculumState] = useState(readStoredCurriculum);

  const setCurriculum = (value) => {
    setCurriculumState(value);
    try {
      localStorage.setItem("mfa-materials-curriculum", value);
    } catch {
      /* storage unavailable — selection stays in memory only */
    }
  };

  // Counts for the switch buttons, scoped to the active tab (textbooks vs digital).
  const { data: allMaterials = [] } = useQuery({
    queryKey: ["materials-page-counts"],
    queryFn: () => entities.StudyMaterial.list("-created_date", 500),
  });

  const curriculumCounts = useMemo(() => {
    const counts = { sudanese: 0, british: 0, kindergarten_1: 0, kindergarten_2: 0 };
    const pool = Array.isArray(allMaterials) ? allMaterials : [];
    const scoped = tab === "textbooks"
      ? pool.filter(m => m.type === "textbook")
      : tab === "digital"
        ? pool.filter(m => m.type !== "textbook")
        : pool;
    for (const m of scoped) {
      const value = String(m?.curriculum || "").trim().toLowerCase();
      const key = counts.hasOwnProperty(value) ? value : "sudanese";
      counts[key] += 1;
    }
    return counts;
  }, [allMaterials, tab]);

  const tabs = [
    { id: "textbooks", label: isRTL ? "كتب المنهج الدراسي" : "Curriculum Textbooks", icon: BookMarked },
    { id: "digital", label: isRTL ? "المواد الدراسية الرقمية" : "Digital Materials", icon: BookOpen },
    { id: "videos", label: isRTL ? "المكتبة الرقمية" : "Digital Library", icon: Video },
  ];

  return (
    <div className="space-y-6 pb-20" dir={isRTL ? "rtl" : "ltr"}>
      <PageHeader
        title={isRTL ? "المواد والمناهج التعليمية" : "Learning Materials & Curricula"}
        subtitle={isRTL
          ? "مكتبة المدرسة — كتب المنهج الدراسي والمواد الرقمية والمكتبة الرقمية، تُدار مركزياً لتظهر للمعلمين والطلاب"
          : "School library — curriculum textbooks, digital materials and recorded videos, managed centrally for teachers and students"}
      />

      {/* Curriculum switch (admin): choose which syllabus you are entering materials for.
          The student portal applies the same split automatically from each student's file. */}
      <div className="space-y-3 p-4 rounded-3xl bg-teal-50/70 border-2 border-teal-200 shadow-sm">
        <span className="flex items-center gap-2 text-sm font-black text-stone-800">
          <GraduationCap size={18} className="text-teal-700" />
          {isRTL ? "المنهج الدراسي:" : "Curriculum:"}
        </span>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 p-1.5 rounded-2xl bg-white border border-teal-200 shadow-sm">
          {CURRICULA.map(opt => {
            const isActive = curriculum === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                data-curriculum={opt.value}
                aria-pressed={isActive}
                onClick={() => setCurriculum(opt.value)}
                className={cn(
                  "h-11 px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition-all cursor-pointer border-0 min-w-0",
                  isActive
                    ? "bg-teal-600 text-white shadow-md shadow-teal-600/30"
                    : "bg-transparent text-stone-600 hover:text-stone-900 hover:bg-stone-100"
                )}
              >
                <GraduationCap size={16} className="shrink-0" />
                <span className="truncate">{isRTL ? opt.labelAr : opt.labelEn}</span>
                <span className={`ms-auto shrink-0 text-[10px] px-1.5 py-0.5 rounded-full font-black ${
                  isActive ? "bg-white/25 text-white" : "bg-stone-200 text-stone-600"
                }`}>
                  {curriculumCounts[opt.value] || 0}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 p-1 rounded-2xl bg-stone-100 border border-stone-200 w-fit">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "h-10 px-5 rounded-xl text-sm font-black flex items-center gap-2 transition-all cursor-pointer border-0",
              tab === t.id ? "bg-stone-900 text-white shadow" : "text-stone-500 hover:text-stone-900"
            )}
          >
            <t.icon size={16} />
            {t.label}
          </button>
        ))}
      </div>
      {tab === "textbooks" && (
        <AdminStudyMaterialsManager
          isRTL={isRTL}
          mode="textbooks"
          curriculum={curriculum}
          onCurriculumChange={setCurriculum}
        />
      )}
      {tab === "digital" && (
        <AdminStudyMaterialsManager
          isRTL={isRTL}
          mode="materials"
          curriculum={curriculum}
          onCurriculumChange={setCurriculum}
        />
      )}
      {tab === "videos" && (
        <AdminRecordedVideosManager isRTL={isRTL} />
      )}
    </div>
  );
}
