import React, { useState } from "react";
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

  const activeCurriculum = CURRICULA.find(c => c.value === curriculum) || CURRICULA[0];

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
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 p-4 rounded-3xl bg-teal-50/70 border-2 border-teal-200 shadow-sm">
        <span className="text-sm font-black text-stone-800 shrink-0">
          {isRTL ? "المنهج الدراسي:" : "Curriculum:"}
        </span>
        <div className="inline-flex flex-wrap p-1.5 rounded-2xl bg-white border border-teal-200 shadow-sm w-fit max-w-full">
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
                  "h-12 px-5 sm:px-7 rounded-xl text-sm sm:text-base font-black flex items-center gap-2 transition-all cursor-pointer border-0",
                  isActive
                    ? "bg-teal-600 text-white shadow-md shadow-teal-600/30"
                    : "bg-transparent text-stone-600 hover:text-stone-900 hover:bg-stone-100"
                )}
              >
                <GraduationCap size={18} />
                <span>{isRTL ? opt.labelAr : opt.labelEn}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs sm:text-sm font-bold text-teal-900/80 lg:ms-2">
          {isRTL
            ? `يتم الآن إدخال وعرض مواد ${activeCurriculum.labelAr} فقط. بوابة الطالب تعرض لكل طالب مواد منهجه المسجَّل في ملفه تلقائياً.`
            : `Now entering and showing ${activeCurriculum.labelEn} materials only. Each student automatically sees only their registered curriculum.`}
        </p>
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
