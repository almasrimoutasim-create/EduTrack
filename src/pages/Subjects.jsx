import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { entities } from "@/api/dbClient";
import { 
  BookOpen, 
  Plus, 
  MoreVertical, 
  Layout,
  Calculator,
  Languages,
  FlaskConical,
  Palette,
  Music,
  Eye,
  Pencil,
  Trash2,
  Power,
  GraduationCap
} from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/lib/LanguageContext";
import { t } from "@/lib/translations";
import PageHeader from "@/components/shared/PageHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import SubjectFormDialog from "@/components/shared/SubjectFormDialog";
import { toast } from "sonner";

const btnOutline = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all border-2 border-stone-300 bg-white text-stone-800 hover:bg-stone-50 hover:border-stone-400 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all bg-primary text-white hover:bg-primary/90 cursor-pointer shadow-lg shadow-primary/20 disabled:opacity-50 disabled:cursor-not-allowed";

const CURRICULA = [
  { value: "sudanese", labelAr: "المنهج السوداني", labelEn: "Sudanese Curriculum", badgeCls: "bg-amber-50 text-amber-700 border-amber-200" },
  { value: "british", labelAr: "المنهج البريطاني", labelEn: "British Curriculum", badgeCls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  { value: "kindergarten_1", labelAr: "الروضة المستوى الأول", labelEn: "Kindergarten Level 1", badgeCls: "bg-pink-50 text-pink-700 border-pink-200" },
  { value: "kindergarten_2", labelAr: "الروضة المستوى الثاني", labelEn: "Kindergarten Level 2", badgeCls: "bg-violet-50 text-violet-700 border-violet-200" },
];

// Subjects saved before the curriculum split have no value — they are Sudanese.
const subjectCurriculum = (subject) => {
  const value = String(subject?.curriculum || "").trim().toLowerCase();
  return CURRICULA.some(c => c.value === value) ? value : "sudanese";
};

const curriculumMeta = (value) =>
  CURRICULA.find(c => c.value === subjectCurriculum({ curriculum: value })) || CURRICULA[0];

const readStoredCurriculum = () => {
  try {
    const stored = localStorage.getItem("mfa-subjects-curriculum");
    return CURRICULA.some(c => c.value === stored) ? stored : "sudanese";
  } catch {
    return "sudanese";
  }
};

export default function Subjects() {
  const { language } = useLanguage();
  const isRTL = language === "ar";
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [curriculum, setCurriculumState] = useState(readStoredCurriculum);
  const qc = useQueryClient();

  const setCurriculum = (value) => {
    setCurriculumState(value);
    try {
      localStorage.setItem("mfa-subjects-curriculum", value);
    } catch {
      /* storage unavailable — selection stays in memory only */
    }
  };

  const { data: subjects = [], isLoading } = useQuery({ 
    queryKey: ["subjects"], 
    queryFn: () => entities.Subject.list() 
  });

  const curriculumCounts = useMemo(() => {
    const counts = { sudanese: 0, british: 0, kindergarten_1: 0, kindergarten_2: 0 };
    for (const s of subjects) counts[subjectCurriculum(s)] += 1;
    return counts;
  }, [subjects]);

  const scopedSubjects = useMemo(
    () => subjects.filter(s => subjectCurriculum(s) === curriculum),
    [subjects, curriculum]
  );

  const activeCurriculum = curriculumMeta(curriculum);

  const handleAdd = () => {
    setSelectedSubject(null);
    setDialogOpen(true);
  };

  const handleEdit = (subject) => {
    setSelectedSubject(subject);
    setDialogOpen(true);
  };

  const handleDelete = async (subject) => {
    try {
      await entities.Subject.delete(subject.id);
      qc.invalidateQueries({ queryKey: ["subjects"] });
      toast.success(isRTL ? "تم حذف المادة" : "Subject deleted");
    } catch (err) {
      toast.error(isRTL ? "فشل الحذف" : "Failed to delete");
    }
  };

  const handleToggleStatus = async (subject) => {
    const newStatus = subject.status === "inactive" ? "active" : "inactive";
    try {
      await entities.Subject.update(subject.id, { 
        ...subject, 
        status: newStatus 
      });
      qc.invalidateQueries({ queryKey: ["subjects"] });
      toast.success(
        isRTL 
          ? `تم ${newStatus === "active" ? "تفعيل" : "تعطيل"} المادة بنجاح` 
          : `Subject successfully ${newStatus === "active" ? "activated" : "deactivated"}`
      );
    } catch (err) {
      console.error(err);
      toast.error(isRTL ? "فشلت العملية" : "Operation failed");
    }
  };

  const getSubjectIcon = (name) => {
    const n = name?.toLowerCase();
    if (n?.includes("math") || n?.includes("رياضيات")) return Calculator;
    if (n?.includes("science") || n?.includes("علوم")) return FlaskConical;
    if (n?.includes("arabic") || n?.includes("عربي") || n?.includes("english") || n?.includes("انجليزي")) return Languages;
    if (n?.includes("art") || n?.includes("فنون")) return Palette;
    if (n?.includes("music") || n?.includes("موسيقى")) return Music;
    return BookOpen;
  };

  const colors = [
    "from-blue-500 to-indigo-600",
    "from-emerald-500 to-teal-600",
    "from-amber-500 to-orange-600",
    "from-rose-500 to-pink-600",
    "from-purple-500 to-violet-600",
    "from-sky-500 to-blue-600"
  ];

  return (
    <div className="space-y-6 pb-20" dir={isRTL ? "rtl" : "ltr"}>
      <PageHeader 
        title={t("common.subjects", language)} 
        subtitle={isRTL ? "المناهج والخطط الدراسية المعتمدة وتفعيلها" : "Approved curricula, study plans, and activation status"}
      >
        <button onClick={handleAdd} className={`${btnPrimary} h-11 px-5`}>
          <Plus size={18} />
          <span>{isRTL ? "إضافة مادة" : "Add Subject"}</span>
        </button>
      </PageHeader>

      {/* Curriculum switch: Sudanese / British / Kindergarten 1 / Kindergarten 2 */}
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
                className={`h-12 px-5 sm:px-6 rounded-xl text-sm sm:text-base font-black flex items-center gap-2 transition-all cursor-pointer border-0 ${
                  isActive
                    ? "bg-teal-600 text-white shadow-md shadow-teal-600/30"
                    : "bg-transparent text-stone-600 hover:text-stone-900 hover:bg-stone-100"
                }`}
              >
                <GraduationCap size={18} />
                <span>{isRTL ? opt.labelAr : opt.labelEn}</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${
                  isActive ? "bg-white/25 text-white" : "bg-stone-200 text-stone-600"
                }`}>
                  {curriculumCounts[opt.value] || 0}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-xs sm:text-sm font-bold text-teal-900/80 lg:ms-2">
          {isRTL
            ? `يتم الآن عرض مواد ${activeCurriculum.labelAr} فقط (${scopedSubjects.length} مادة). أضف المادة من الزر بالأعلى لتُحفظ ضمن هذا المنهج.`
            : `Showing ${activeCurriculum.labelEn} subjects only (${scopedSubjects.length}). Use Add Subject above to save into this curriculum.`}
        </p>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1,2,3,4,5,6].map(i => (
            <div key={i} className="h-48 bg-stone-100 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {scopedSubjects.map((subject, i) => {
            const Icon = getSubjectIcon(subject.name);
            const colorClass = colors[i % colors.length];
            const isActive = subject.status !== "inactive";
            
            return (
              <motion.div
                key={subject.id}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: i * 0.05 }}
                whileHover={{ scale: 1.02 }}
                className="group"
              >
                <Card className={`p-6 border shadow-sm hover:shadow-lg transition-all duration-300 rounded-2xl bg-white relative overflow-hidden h-full flex flex-col ${!isActive ? 'opacity-70 border-stone-200 bg-stone-50/55' : ''}`}>
                  <div className={`absolute top-0 ${isRTL ? 'left-0' : 'right-0'} w-24 h-24 bg-gradient-to-br ${colorClass} opacity-5 group-hover:opacity-10 rounded-full -translate-y-8 translate-x-8 blur-xl transition-opacity`} />
                  
                  <div className="flex justify-between items-start mb-6 relative z-10">
                    <div className={`h-14 w-14 rounded-xl bg-gradient-to-br ${isActive ? colorClass : 'from-stone-400 to-stone-500'} flex items-center justify-center text-white shadow-lg group-hover:scale-110 transition-transform duration-300`}>
                      <Icon size={28} />
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge className={`border-none rounded-lg text-[10px] font-bold px-2 py-0.5 ${isActive ? 'bg-emerald-500 text-white' : 'bg-stone-200 text-stone-500'}`}>
                        {isRTL ? (isActive ? 'نشط' : 'غير نشط') : (isActive ? 'Active' : 'Inactive')}
                      </Badge>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className={`${btnOutline} h-9 px-3 text-xs`}>
                            <MoreVertical size={14} />
                            {t("common.actions", language)}
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align={isRTL ? "start" : "end"} className="rounded-xl">
                          <DropdownMenuItem className="gap-2 text-sm" onClick={() => handleEdit(subject)}>
                            <Eye size={14} className="shrink-0" />
                            <span>{t("common.view", language)}</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem className="gap-2 text-sm" onClick={() => handleEdit(subject)}>
                            <Pencil size={14} className="shrink-0" />
                            <span>{t("common.edit", language)}</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem className="gap-2 text-sm font-semibold" onClick={() => handleToggleStatus(subject)}>
                            <Power size={14} className={`shrink-0 ${isActive ? 'text-amber-600' : 'text-emerald-600'}`} />
                            <span>{isActive ? (isRTL ? "تعطيل المادة" : "Deactivate") : (isRTL ? "تفعيل المادة" : "Activate")}</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem className="text-rose-500 gap-2 text-sm font-semibold" onClick={() => handleDelete(subject)}>
                            <Trash2 size={14} className="shrink-0" />
                            <span>{t("common.delete", language)}</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  <h4 className="text-xl font-bold text-stone-900 mb-3 group-hover:text-primary transition-colors">
                    {subject.name}
                  </h4>

                  <div className="flex flex-wrap gap-2 mb-6">
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-stone-50 rounded-lg text-xs font-semibold text-stone-500">
                      <Layout size={14} className="text-stone-400" />
                      <span className="num-en">{subject.code || 'SUB-101'}</span>
                    </div>
                    {subject.grade && (
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-stone-50 rounded-lg text-xs font-semibold text-stone-500">
                        <span className="text-stone-400">الصف / Grade:</span>
                        <span className="num-en font-bold">{subject.grade}</span>
                      </div>
                    )}
                    <span className={`px-3 py-1.5 rounded-lg border text-xs font-bold ${curriculumMeta(subjectCurriculum(subject)).badgeCls}`}>
                      {isRTL ? curriculumMeta(subjectCurriculum(subject)).labelAr : curriculumMeta(subjectCurriculum(subject)).labelEn}
                    </span>
                  </div>

                  <p className="text-stone-500 text-sm mb-6 flex-grow">
                    {subject.description || (isRTL ? "لا يوجد وصف لهذه المادة" : "No description provided")}
                  </p>

                  <div className="pt-5 border-t border-stone-100 flex items-center justify-between mt-auto">
                    <div className="flex items-center gap-2">
                      <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                        <GraduationCap size={16} />
                      </div>
                      <span className="text-sm font-bold text-stone-700">
                        {subject.teacher_name || (isRTL ? "لم يحدد بعد" : "Not assigned yet")}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-stone-400">
                      {isRTL ? "المعلم المسؤول" : "Responsible Teacher"}
                    </span>
                  </div>
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}

      {subjects.length === 0 && !isLoading && (
        <div className="flex flex-col items-center justify-center py-20 text-stone-300">
          <BookOpen size={64} className="mb-4 opacity-10" />
          <p className="font-bold text-xl">{t("common.noRecords", language)}</p>
          <button onClick={handleAdd} className="text-primary mt-2 font-semibold hover:underline">
            {isRTL ? "أضف مادتك الأولى الآن" : "Add your first subject"}
          </button>
        </div>
      )}
      {!isLoading && subjects.length > 0 && scopedSubjects.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 text-stone-400 border-2 border-dashed border-stone-200 rounded-3xl bg-stone-50/50">
          <BookOpen size={48} className="mb-3 opacity-30" />
          <p className="font-bold text-base text-stone-600">
            {isRTL ? `لا توجد مواد ضمن ${activeCurriculum.labelAr} بعد` : `No subjects under ${activeCurriculum.labelEn} yet`}
          </p>
          <button onClick={handleAdd} className="text-teal-700 mt-2 font-black hover:underline cursor-pointer">
            {isRTL ? "أضف مادة ضمن هذا المنهج" : "Add a subject under this curriculum"}
          </button>
        </div>
      )}

      <SubjectFormDialog open={dialogOpen} onClose={() => setDialogOpen(false)} subject={selectedSubject} defaultCurriculum={curriculum} />
    </div>
  );
}

