import React, { useState, useEffect, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { entities } from "@/api/dbClient";
import { toast } from "sonner";
import { 
  Sparkles, 
  Trophy, 
  Clock, 
  Star, 
  Zap, 
  Rocket,
  ChevronLeft,
  PlayCircle,
  FileText,
  Award,
  ArrowUpRight,
  Calendar,
  CalendarCheck,
  GraduationCap,
  MapPin,
  BookOpen,
  CheckCircle2,
  Megaphone,
  ClipboardCheck,
  BookMarked,
  ExternalLink,
  Download,
  Video,
  Radio
} from "lucide-react";
import { formatDrivePreviewUrl } from "@/utils/driveUrlHelper";
import PortalGrades from "@/components/portal/PortalGrades";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { motion } from "framer-motion";
import { useLanguage } from "@/lib/LanguageContext";
import { t } from "@/lib/translations";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import StudentSidebar from "@/components/layout/StudentSidebar";
import SupportWidget from "@/components/shared/SupportWidget";
import StudentIDCard from "@/components/student-dashboard/StudentIDCard";
import VisualSchedule from "@/components/schedule/VisualSchedule";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import PageHeader from "@/components/shared/PageHeader";
import StudentLevelsXP from "@/components/student-dashboard/StudentLevelsXP";
import StudentRecordedVideos from "@/components/student/StudentRecordedVideos";
import ExamRunner from "@/components/student/ExamRunner";
import { studentApiFetch } from "@/hooks/useStudentDashboard";
import { resolveFileUrl } from "@/lib/materialFile";
import { formatMeetingUrl } from "@/utils/meetingHelper";

const btnOutline = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-2xl text-sm font-semibold transition-all border-2 border-stone-300 bg-white text-stone-800 hover:bg-stone-50 hover:border-stone-400 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-2xl text-sm font-semibold transition-all bg-stone-900 text-white hover:bg-black cursor-pointer shadow-lg shadow-stone-200 disabled:opacity-50 disabled:cursor-not-allowed";

/** Single fallback identity so XP and submission lookups never diverge. */
const FALLBACK_STUDENT_ID = "STU-882";

/** Parse JSON without ever throwing (corrupted localStorage must not blank the page). */
const safeJsonParse = (raw, fallback) => {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

const readStoredJson = (key, fallback) => safeJsonParse(localStorage.getItem(key), fallback);

const readStoredArray = (key) => {
  const value = readStoredJson(key, []);
  return Array.isArray(value) ? value : [];
};

const readStoredObject = (key) => {
  const value = readStoredJson(key, {});
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
};

/** Uploaded files live on the API host; Drive links must become /preview URLs. */
const buildFilePreviewUrl = (url) => formatDrivePreviewUrl(resolveFileUrl(url));

/** Some legacy assignments were saved without a questions array. */
const getAssignmentQuestions = (asm) => (Array.isArray(asm?.questions) ? asm.questions : []);

const decodeUrlParam = (value) => {
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * The syllabus is stored on the student profile as free text from the admin form
 * ("المنهج البريطاني") or as a slug from the public registration form ("british").
 * Anything unrecognized returns "" so we never hide the library by accident.
 */
const normalizeCurriculumValue = (value) => {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  if (raw === "british" || raw.includes("بريطان") || raw.includes("british")) return "british";
  if (raw === "sudanese" || raw.includes("سودان") || raw.includes("sudan")) return "sudanese";
  return "";
};

/** Materials saved before the curriculum split all belong to the Sudanese syllabus. */
const materialCurriculum = (material) =>
  String(material?.curriculum || "").trim().toLowerCase() === "british" ? "british" : "sudanese";

const DAY_PRESENT_STATUSES = ["present", "late", "left"];

/**
 * Collapse raw attendance rows into one status per day, using the same rule as
 * AttendanceSummary: daily attendance comes from gate_in / daily rows, and a
 * day counts as present if any of its rows says present/late/left.
 */
const summarizeAttendanceDays = (logs) => {
  const rows = Array.isArray(logs) ? logs : [];
  const byDay = new Map();

  for (const log of rows) {
    const type = log?.type || "daily";
    if (type !== "gate_in" && type !== "daily") continue;
    const rawDate = log?.date || log?.created_at;
    if (!rawDate) continue;
    const dayKey = String(rawDate).slice(0, 10);
    const status = String(log?.status || "").toLowerCase();

    if (DAY_PRESENT_STATUSES.includes(status)) {
      byDay.set(dayKey, "present");
    } else if (status === "absent" && byDay.get(dayKey) !== "present") {
      byDay.set(dayKey, "absent");
    } else if (!byDay.has(dayKey)) {
      byDay.set(dayKey, "");
    }
  }

  // Legacy rows without a type: treat each status row as its own day.
  if (byDay.size === 0) {
    rows.forEach((log, index) => {
      const status = String(log?.status || "").toLowerCase();
      if (!status) return;
      const dayKey = String(log?.date || log?.id || index).slice(0, 10);
      byDay.set(
        dayKey,
        DAY_PRESENT_STATUSES.includes(status) ? "present" : status === "absent" ? "absent" : ""
      );
    });
  }

  return [...byDay.values()];
};

export default function StudentPortal() {
  const { language } = useLanguage();
  const isRTL = language === "ar";
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const view = searchParams.get("view");
  const subjectIdParam = searchParams.get("subjectId");
  const [activeSubjectTab, setActiveSubjectTab] = useState("lessons"); // 'lessons' | 'assignments' | 'exams' | 'textbook'
  const [selectedBookIdx, setSelectedBookIdx] = useState(0);
  const [readyExam, setReadyExam] = useState(null);
  // The materials view exposes the same Sudanese/British switch as the admin
  // library and defaults to the student's own curriculum (null = follow file).
  const [materialsCurriculumView, setMaterialsCurriculumView] = useState(null);
  // Mock student data
  const studentId = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
  
  const { data: student = {} } = useQuery({ 
    queryKey: ["student-profile", studentId], 
    queryFn: () => entities.Student.get(studentId) 
  });

  const { data: attendanceLogs = [] } = useQuery({
    queryKey: ["student-attendance", studentId],
    queryFn: () => entities.Attendance.filter({ student_id: studentId }, "-date")
  });

  const { data: allStudyMaterials = [], isLoading: isStudyMaterialsLoading, error: studyMaterialsError } = useQuery({
    queryKey: ["student-all-study-materials"],
    queryFn: () => entities.StudyMaterial.list("-created_date", 500)
  });

  // Teacher-created exams (same endpoint the student dashboard uses).
  // Failing here must not break the portal: the quiz card falls back to an
  // informational state instead of throwing.
  const { data: homeworkData, isLoading: isHomeworkLoading } = useQuery({
    queryKey: ["student-portal-homework", studentId],
    queryFn: () => studentApiFetch("/api/homework/student"),
    retry: false,
    staleTime: 60_000
  });

  const scienceExam = useMemo(() => {
    const exams = homeworkData?.exams || [];
    const isScience = (s) => /علوم|science|فيزياء|كيمياء|أحياء/i.test(String(s || ""));
    return exams.find((e) => isScience(e.subject)) || exams[0] || null;
  }, [homeworkData]);

  const { data: studentGrades = [] } = useQuery({
    queryKey: ["student-portal-grades", student?.student_id || studentId],
    queryFn: () => entities.StudentGrade.filter({ student_id: student?.student_id || studentId }),
    enabled: !!(student?.student_id || studentId)
  });

  const { data: studentSubjects = [] } = useQuery({
    queryKey: ["student-subjects", student?.grade],
    queryFn: () => entities.Subject.filter({ grade: student?.grade }),
    enabled: !!student?.grade
  });

  const { data: studentAwards = [] } = useQuery({
    queryKey: ["student-awards", student?.student_id],
    queryFn: () => entities.StudentAward.filter({ student_id: student?.student_id }, "-date"),
    enabled: !!student?.student_id
  });

  // The legacy library_books table is optional (some deployments never created
  // it). The real curriculum library lives in study_materials, so a failure here
  // must never blank out the digital library. Fail fast and treat it as empty.
  const { data: allLibraryBooks = [], isLoading: isLibraryBooksLoading } = useQuery({
    queryKey: ["student-library-books"],
    queryFn: () => entities.LibraryBook.list("-created_at", 500),
    retry: false
  });

  const { data: classStudents = [] } = useQuery({
    queryKey: ["class-students", student?.grade],
    queryFn: () => entities.Student.filter({ grade: student?.grade }),
    enabled: !!student?.grade
  });

  // Helper to normalize grade strings (e.g., 'الصف 1', 'Grade 1', '1' -> '1')
  const normalizeGradeVal = (g) => {
    if (!g) return "";
    const str = String(g).trim().toLowerCase();
    const match = str.match(/\d+/);
    if (match) return match[0];
    if (str.includes("اول") || str.includes("أول")) return "1";
    if (str.includes("ثاني") || str.includes("ثانى")) return "2";
    if (str.includes("ثالث")) return str.includes("ثانوي") ? "12" : "3";
    if (str.includes("رابع")) return "4";
    if (str.includes("خامس")) return "5";
    if (str.includes("سادس")) return "6";
    return str;
  };

  // Student's own syllabus: materials are split per curriculum, so a student
  // registered under "British" must never see Sudanese textbooks (and vice versa).
  // An empty/unknown value keeps the old behaviour and shows everything.
  const studentCurriculum = normalizeCurriculumValue(student?.section);
  // Students land on their own syllabus; the switch below lets them preview the
  // other one instead of being stuck if their file has no curriculum set.
  const viewingCurriculum = materialsCurriculumView || studentCurriculum;
  const matchesStudentCurriculum = (material) =>
    !viewingCurriculum || materialCurriculum(material) === viewingCurriculum;
  const studentCurriculumLabel = studentCurriculum === "british"
    ? (isRTL ? "المنهج البريطاني" : "British Curriculum")
    : studentCurriculum === "sudanese"
      ? (isRTL ? "المنهج السوداني" : "Sudanese Curriculum")
      : "";

  // Sidebar study materials: only published items for this student's grade.
  const sidebarMaterials = (allStudyMaterials || [])
    .filter((m) =>
      m.is_published !== false &&
      matchesStudentCurriculum(m) &&
      (!student?.grade || !m.grade || normalizeGradeVal(m.grade) === normalizeGradeVal(student.grade))
    )
    .slice(0, 4);

  const studentGradeLibraryBooks = student?.grade
    ? allLibraryBooks.filter(book => normalizeGradeVal(book.grade) === normalizeGradeVal(student.grade))
    : [];
  const studentGradeTextbooks = student?.grade
    ? allStudyMaterials
      .filter(material =>
        material.type === "textbook" &&
        material.is_published !== false &&
        matchesStudentCurriculum(material) &&
        normalizeGradeVal(material.grade) === normalizeGradeVal(student.grade)
      )
      .map(material => ({
        ...material,
        bookKey: `study-material-${material.id}`,
        file_url: material.file_url || material.external_url,
        thumbnail_url: material.cover_image_url || material.thumbnail_url
      }))
    : [];
  const studentGradeBooks = [
    ...studentGradeLibraryBooks.map(book => ({ ...book, bookKey: `library-${book.id}` })),
    ...studentGradeTextbooks
  ];

  const matchesStudentGrade = (sessionGrade, studentGrade, targetStudents, studentId) => {
    if (targetStudents && studentId && targetStudents.includes(studentId)) return true;
    if (!sessionGrade) return true; // sessions without specific grade are visible to all students
    if (!studentGrade) return true;
    const sNorm = normalizeGradeVal(sessionGrade);
    const stNorm = normalizeGradeVal(studentGrade);
    return sNorm === stNorm || String(sessionGrade).trim() === String(studentGrade).trim();
  };

  // Fetch active virtual sessions for student's grade
  const { data: myVirtualSessions = [] } = useQuery({
    queryKey: ["student-virtual-sessions", student?.grade, student?.id],
    queryFn: async () => {
      const sessions = await entities.VirtualSession.list("-created_at");
      return (sessions || []).filter(s => 
        s.status === "active" && 
        matchesStudentGrade(s.grade, student?.grade, s.target_students, student?.id)
      );
    },
    enabled: !!student?.id,
    refetchInterval: 8000, // Refresh every 8 seconds for fast live detection
  });

  // Fetch all virtual sessions (scheduled/active/ended) for student's grade — unified "Classes" page
  const { data: allVirtualSessionsRaw = [], isLoading: loadingAllSessions, error: allSessionsError, refetch: refetchAllSessions } = useQuery({
    queryKey: ["student-all-virtual-sessions", student?.grade],
    queryFn: () => entities.VirtualSession.list("-created_at", 50),
    enabled: !!student?.id,
    refetchInterval: 10000,
  });
  const allVirtualSessions = React.useMemo(() => {
    return (allVirtualSessionsRaw || []).filter((s) => 
      matchesStudentGrade(s.grade, student?.grade, s.target_students, student?.id)
    );
  }, [allVirtualSessionsRaw, student?.grade, student?.id]);

  // Tab state for unified Classes page
  const [classesTab, setClassesTab] = useState("live"); // 'live' | 'upcoming' | 'recorded'

  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [assignments, setAssignments] = useState([]);
  const [selectedAsm, setSelectedAsm] = useState(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [answers, setAnswers] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isViewOnly, setIsViewOnly] = useState(false);

  // Helper: check if an assignment is targeted to a specific student grade/section
  const isAssignmentForStudent = (asm, studentGrade, studentSection) => {
    if (!studentGrade) return true; // If no grade info, show all (fallback)
    const sGrade = String(studentGrade).trim();
    const sSection = studentSection ? String(studentSection).trim() : "";

    // 1. Check target_classes array (new system)
    if (Array.isArray(asm.target_classes) && asm.target_classes.length > 0) {
      return asm.target_classes.some(tc => {
        const tcGrade = String(tc.grade || "").trim();
        const tcSection = String(tc.section || "").trim();
        if (tcGrade !== sGrade) return false;
        // If teacher didn't specify a section, or student has no section, match on grade only
        if (!tcSection || !sSection) return true;
        return tcSection === sSection;
      });
    }

    // 2. Fallback: check legacy grade/section fields
    if (asm.grade) {
      const asmGrades = String(asm.grade).split(",").map(g => g.trim());
      if (!asmGrades.includes(sGrade)) return false;
      if (asm.section && sSection) {
        const asmSections = String(asm.section).split(",").map(s => s.trim());
        return asmSections.includes(sSection);
      }
      return true;
    }

    // 3. No targeting info at all → show to everyone (legacy assignments)
    return true;
  };

  const loadAssignments = (e) => {
    const parsed = readStoredArray("edu_assignments");
    if (localStorage.getItem("edu_assignments")) {
      const studentGrade = student?.grade;
      const studentSection = student?.section || student?.class_section || "";

      // Filter to only assignments targeted to this student's class
      const relevant = parsed.filter(asm => isAssignmentForStudent(asm, studentGrade, studentSection));

      if (e && e.key === "edu_assignments") {
        const oldVal = safeJsonParse(e.oldValue, []);
        const oldList = Array.isArray(oldVal) ? oldVal : [];
        const oldRelevant = oldList.filter(asm => isAssignmentForStudent(asm, studentGrade, studentSection));
        if (relevant.length > oldRelevant.length) {
          const newAsm = relevant[0];
          if (newAsm) {
            toast.success(
              isRTL 
                ? `🔔 واجب جديد مضاف: ${newAsm.title} لمادة ${newAsm.subject}` 
                : `🔔 New Assignment Added: ${newAsm.title} for ${newAsm.subject}`,
              { duration: 6000 }
            );
          }
        }
      }
      setAssignments(relevant);
    }
  };

  useEffect(() => {
    loadAssignments();
    window.addEventListener("storage", loadAssignments);
    return () => window.removeEventListener("storage", loadAssignments);
  }, [student?.grade, student?.section]);

  const handleStartTask = (asm) => {
    const submissions = readStoredObject("edu_submissions");
    const asmSubs = Array.isArray(submissions[asm.id]) ? submissions[asm.id] : [];
    const currentStudentId = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
    const existingSub = asmSubs.find(s => s.studentId === currentStudentId);

    setSelectedAsm(asm);
    if (existingSub) {
      setAnswers(existingSub.answers || {});
      setIsViewOnly(true);
    } else {
      const initialAnswers = {};
      getAssignmentQuestions(asm).forEach(q => {
        initialAnswers[q.id] = q.type === "checkbox" ? [] : "";
      });
      setAnswers(initialAnswers);
      setIsViewOnly(false);
    }
    setShowFormModal(true);
  };

  const openStudyMaterial = (material) => {
    const rawUrl = material?.file_url || material?.external_url;
    const url = buildFilePreviewUrl(rawUrl);
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    if (material?.subject_id || material?.subject_name) {
      const subjectKey = material.subject_id || encodeURIComponent(material.subject_name);
      navigate(`/student-portal?view=materials&subjectId=${subjectKey}`);
      return;
    }
    toast.info(isRTL ? "لا يوجد محتوى مرفق بهذه المادة بعد." : "No content attached to this material yet.");
  };

  const startReadyQuiz = () => {
    if (!scienceExam) {
      toast.info(
        isRTL
          ? "لا يوجد اختبار متاح حالياً — تصفح واجباتك واختباراتك."
          : "No quiz is available right now — browse your homework and exams."
      );
      navigate("/student-portal?view=homework");
      return;
    }
    if (scienceExam.is_submitted) {
      const score = scienceExam.submission?.score ?? (isRTL ? "بانتظار التصحيح" : "pending grading");
      toast.info(
        isRTL
          ? `تم تسليم هذا الاختبار مسبقاً — الدرجة: ${score}`
          : `This quiz was already submitted — score: ${score}`
      );
      return;
    }
    if (!scienceExam.teacher_id) {
      toast.error(
        isRTL
          ? "تعذر فتح الاختبار: بيانات المعلم غير متوفرة."
          : "Cannot open the quiz: teacher data is missing."
      );
      return;
    }
    setReadyExam(scienceExam);
  };

  const handleCheckboxChange = (qId, option, checked) => {
    setAnswers(prev => {
      const current = prev[qId] || [];
      const updated = checked 
        ? [...current, option]
        : current.filter(o => o !== option);
      return { ...prev, [qId]: updated };
    });
  };

  const handleSubmitAnswers = () => {
    setIsSubmitting(true);
    try {
      const studentName = localStorage.getItem("portal_user_name") || "أحمد علي الخطيب";
      const studentId = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
      const questions = getAssignmentQuestions(selectedAsm);
      
      let autoScore = 0;
      const grades = {};
      
      questions.forEach(q => {
        const studentAns = answers[q.id];
        if (q.type === "mcq") {
          const isCorrect = studentAns === q.correctAnswer;
          grades[q.id] = isCorrect ? q.points : 0;
          autoScore += grades[q.id];
        } else if (q.type === "checkbox") {
          const correct = q.correctAnswer || [];
          const ans = studentAns || [];
          const isCorrect = correct.length === ans.length && correct.every(val => ans.includes(val));
          grades[q.id] = isCorrect ? q.points : 0;
          autoScore += grades[q.id];
        } else {
          grades[q.id] = null;
        }
      });

      const newSubmission = {
        id: `sub-${Date.now()}`,
        studentName,
        studentId,
        submittedAt: new Date().toISOString().replace("T", " ").substring(0, 16),
        status: questions.some(q => q.type === "short" || q.type === "paragraph") ? "pending" : "graded",
        score: autoScore,
        answers,
        grades,
        feedback: ""
      };

      const submissions = readStoredObject("edu_submissions");
      const asmSubs = Array.isArray(submissions[selectedAsm.id]) ? submissions[selectedAsm.id] : [];
      
      const filteredSubs = asmSubs.filter(s => s.studentId !== studentId);
      submissions[selectedAsm.id] = [...filteredSubs, newSubmission];
      localStorage.setItem("edu_submissions", JSON.stringify(submissions));

      const savedAssignments = localStorage.getItem("edu_assignments");
      if (savedAssignments) {
        const asms = readStoredArray("edu_assignments");
        const updatedAsms = asms.map(asm => {
          if (asm.id === selectedAsm.id) {
            const currentSubs = submissions[asm.id] || [];
            const gradedSubs = currentSubs.filter(s => s.status === "graded");
            const totalScore = gradedSubs.reduce((sum, s) => sum + s.score, 0);
            return {
              ...asm,
              submissionsCount: currentSubs.length,
              gradedCount: gradedSubs.length,
              averageScore: gradedSubs.length > 0 ? parseFloat((totalScore / gradedSubs.length).toFixed(1)) : asm.averageScore
            };
          }
          return asm;
        });
        localStorage.setItem("edu_assignments", JSON.stringify(updatedAsms));
        setAssignments(updatedAsms);
      }

      toast.success(isRTL ? "تم تسليم الواجب بنجاح!" : "Assignment submitted successfully!");
      setShowFormModal(false);
      loadAssignments();
    } catch (e) {
      console.error(e);
      toast.error(isRTL ? "حدث خطأ أثناء إرسال الواجب" : "Failed to submit assignment");
    }
    setIsSubmitting(false);
  };

  const { data: studentSchedules = [] } = useQuery({
    queryKey: ["student-schedules", student?.grade],
    queryFn: () => entities.ClassSchedule.filter({ grade: student?.grade }),
    enabled: !!student?.grade,
    staleTime: 1000 * 60 * 10
  });

  const { data: studentTasks = [] } = useQuery({
    queryKey: ["student-tasks", student?.grade],
    queryFn: () => entities.TeacherTask.filter({ grade: student?.grade }),
    enabled: !!student?.grade,
    staleTime: 1000 * 60 * 10
  });

  const { data: officialAnnouncements = [] } = useQuery({
    queryKey: ["official-announcements-student"],
    queryFn: () => entities.OfficialAnnouncement.list("-created_at", 50),
    staleTime: 1000 * 60 * 10
  });

  const studentAnnouncements = React.useMemo(() => {
    return officialAnnouncements.filter(a => a.target_audience === "students" || a.target_audience === "all");
  }, [officialAnnouncements]);

  const activeHighPriorityAnnouncements = React.useMemo(() => {
    return studentAnnouncements.filter(a => a.priority === "high");
  }, [studentAnnouncements]);

  // Calculate dynamic XP and Level
  const baseXP = 500;
  const awardsXP = studentAwards.reduce((sum, a) => sum + (Number(a.points) || 0), 0);
  
  // Homework XP
  const savedSubmissionsForXP = readStoredObject("edu_submissions");
  const studentIdForXP = student.student_id || studentId;
  let homeworkXP = 0;
  assignments.forEach(task => {
    const asmSubs = Array.isArray(savedSubmissionsForXP[task.id]) ? savedSubmissionsForXP[task.id] : [];
    const sub = asmSubs.find(s => s.studentId === studentIdForXP || s.studentId === student.id);
    if (sub && sub.score) {
      homeworkXP += Number(sub.score) || 0;
    }
  });

  // Attendance snapshot card (replaces the old EduWallet card).
  // Only real school days count, so gate_out/bus/class rows cannot dilute the rate.
  const attendanceDayStatuses = summarizeAttendanceDays(attendanceLogs);
  const attendancePresentDays = attendanceDayStatuses.filter(status => status === "present").length;
  const attendanceAbsentDays = attendanceDayStatuses.filter(status => status === "absent").length;
  const attendanceTrackedDays = attendancePresentDays + attendanceAbsentDays;
  const attendanceRate = attendanceTrackedDays > 0
    ? Math.min(100, Math.round((attendancePresentDays / attendanceTrackedDays) * 100))
    : null;

  // Attendance XP (50 XP per present day)
  const attendanceXP = attendancePresentDays * 50;

  const totalXP = baseXP + awardsXP + homeworkXP + attendanceXP;
  const studentLevel = Math.floor(totalXP / 500) + 1;

  const _unusedContainerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.1 } }
  };

  return (
    <div className={`min-h-screen bg-stone-50 text-stone-900 ${isRTL ? 'font-cairo' : 'font-sans'}`} dir={isRTL ? "rtl" : "ltr"}>
      <StudentSidebar />
      <SupportWidget />
      <main className={`transition-all duration-300 min-h-screen pt-16 lg:pt-0 ${isRTL ? "lg:mr-64" : "lg:ml-64"}`}>
        <div className="p-6 md:p-10 lg:p-12 max-w-7xl mx-auto space-y-10 pb-24">
          {view === "schedule" ? (
            <div className="space-y-6">
              <PageHeader 
                title={isRTL ? "الجدول الدراسي الأسبوعي" : "Weekly Class Schedule"} 
                subtitle={isRTL ? `عرض الجدول الكامل والمواد المسجلة - الصف ${student.grade || ""}` : `View full schedule and registered subjects - Grade ${student.grade || ""}`}
              >
                <button onClick={() => window.location.href = "/student-portal"} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                  {isRTL ? "العودة للوحة التحكم" : "Back to Dashboard"}
                </button>
              </PageHeader>
              <Card className="p-6 md:p-8 bg-white border-none shadow-sm rounded-[32px]">
                <VisualSchedule classes={studentSchedules} tasks={studentTasks} />
              </Card>
            </div>
          ) : view === "levels" ? (
            <div className="space-y-6">
              <PageHeader 
                title={isRTL ? "نظام المستويات ونقاط الخبرة" : "Levels & XP System"} 
                subtitle={isRTL ? "متابعة تقدمك ونقاطك التي كسبتها خلال الفصل الدراسي الحالي." : "Track your progress and XP earned during the current term."}
              />
              <StudentLevelsXP 
                student={student}
                studentAwards={studentAwards}
                assignments={assignments}
                attendanceLogs={attendanceLogs}
                classStudents={classStudents}
                isRTL={isRTL}
              />
            </div>
          ) : view === "notifications" ? (
            <div className="space-y-6">
              <PageHeader 
                title={isRTL ? "التعاميم والقرارات الرسمية" : "Official Announcements"} 
                subtitle={isRTL ? "جميع القرارات والتعاميم الموجهة لك من قبل الإدارة المدرسية." : "All decisions and announcements directed to you by school administration."}
              >
                <button onClick={() => window.location.href = "/student-portal"} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                  {isRTL ? "العودة للوحة التحكم" : "Back to Dashboard"}
                </button>
              </PageHeader>
              
              <div className="space-y-4 max-w-4xl mx-auto pt-4">
                {studentAnnouncements.length === 0 ? (
                  <Card className="p-16 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-400 rounded-[40px]">
                    <Megaphone size={48} className="mb-4 opacity-20 mx-auto" />
                    <p className="font-bold text-lg">{isRTL ? "لا توجد تعاميم منشورة حالياً" : "No official announcements published yet"}</p>
                  </Card>
                ) : (
                  studentAnnouncements.map(ann => {
                    const isRead = readStoredArray("read_announcements").includes(ann.id);
                    return (
                      <Card key={ann.id} className="p-6 bg-white border-none shadow-sm rounded-[30px] relative overflow-hidden">
                        {ann.priority === "high" && (
                          <div className="absolute top-0 right-0 left-0 h-1.5 bg-rose-500" />
                        )}
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-base font-bold text-stone-900">{ann.title}</h4>
                            {ann.priority === "high" && (
                              <Badge className="bg-rose-50 text-rose-600 border-none rounded-lg text-[9px] font-black px-2 py-0.5">
                                {isRTL ? "هام جداً" : "Urgent"}
                              </Badge>
                            )}
                          </div>
                          <p className="text-stone-600 text-sm whitespace-pre-line leading-relaxed">
                            {ann.content}
                          </p>
                          <div className="flex justify-between items-center text-[10px] text-stone-400 font-bold uppercase tracking-wider pt-2">
                            <span>{ann.created_at ? new Date(ann.created_at).toLocaleDateString(isRTL ? "ar-EG" : "en-US") : ""}</span>
                            {!isRead && (
                              <button
                                onClick={() => {
                                  const read = readStoredArray("read_announcements");
                                  if (!read.includes(ann.id)) {
                                    localStorage.setItem("read_announcements", JSON.stringify([...read, ann.id]));
                                    window.location.reload();
                                  }
                                }}
                                className="text-xs font-bold text-rose-500 hover:underline border-none bg-transparent cursor-pointer"
                              >
                                {isRTL ? "تحديد كمقروء" : "Mark as read"}
                              </button>
                            )}
                          </div>
                        </div>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          ) : view === "materials" ? (
            <div className="space-y-6">
              {/* Curriculum switch: defaults to the student's own syllabus */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-3xl bg-white border border-stone-200 shadow-sm">
                <div className="inline-flex p-1 rounded-2xl bg-stone-100 border border-stone-200 w-fit">
                  {[
                    { value: "sudanese", labelAr: "المنهج السوداني", labelEn: "Sudanese" },
                    { value: "british", labelAr: "المنهج البريطاني", labelEn: "British" },
                  ].map(opt => {
                    const isActive = viewingCurriculum === opt.value;
                    const isOwn = studentCurriculum === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setMaterialsCurriculumView(opt.value)}
                        className={`h-10 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition-all cursor-pointer border-0 ${
                          isActive
                            ? "bg-teal-600 text-white shadow-sm shadow-teal-600/25"
                            : "bg-transparent text-stone-600 hover:text-stone-900"
                        }`}
                      >
                        <GraduationCap size={15} />
                        <span>{isRTL ? opt.labelAr : opt.labelEn}</span>
                        {isOwn && (
                          <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-black ${
                            isActive ? "bg-white/25 text-white" : "bg-teal-50 text-teal-700"
                          }`}>
                            {isRTL ? "منهجك" : "Yours"}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {!studentCurriculum && (
                    <button
                      type="button"
                      onClick={() => setMaterialsCurriculumView(null)}
                      className={`h-10 px-4 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer border-0 ${
                        viewingCurriculum ? "bg-transparent text-stone-600 hover:text-stone-900" : "bg-teal-600 text-white shadow-sm"
                      }`}
                    >
                      {isRTL ? "الكل" : "All"}
                    </button>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs font-semibold text-stone-500">
                  {studentCurriculum
                    ? (isRTL
                      ? `منهجك المسجل: ${studentCurriculumLabel}. يمكنك استعراض المنهج الآخر.`
                      : `Your curriculum: ${studentCurriculumLabel}. You can preview the other one.`)
                    : (isRTL
                      ? "لم يُحدد منهجك في ملفك بعد — يتم عرض مواد المنهجين."
                      : "Your curriculum is not set yet — showing both syllabi.")}
                </p>
              </div>

              {subjectIdParam ? (() => {
                const decodedName = decodeUrlParam(subjectIdParam);
                const selectedSubject = studentSubjects.find(s => s.id === subjectIdParam || s.name === decodedName);
                
                if (!selectedSubject) {
                  return (
                    <div className="text-center py-12">
                      <p className="text-stone-500 font-bold">{isRTL ? "لم يتم العثور على المادة الدراسية." : "Subject not found."}</p>
                      <button onClick={() => navigate("/student-portal?view=materials")} className={`${btnOutline} mt-4 px-4 h-10`}>
                        {isRTL ? "العودة للمواد الدراسية" : "Back to Subjects"}
                      </button>
                    </div>
                  );
                }

                // Filter data
                const subjectMaterials = allStudyMaterials.filter(m => 
                  m.is_published !== false &&
                  matchesStudentCurriculum(m) && (
                    m.subject_id === selectedSubject.id || 
                    m.subject_name?.toLowerCase() === selectedSubject.name?.toLowerCase()
                  )
                );

                const subjectTasks = studentTasks.filter(t => 
                  t.subject_id === selectedSubject.id || 
                  t.subject_name?.toLowerCase() === selectedSubject.name?.toLowerCase()
                );

                const subjectLocalStorageAsms = assignments.filter(a => 
                  a.subject?.toLowerCase() === selectedSubject.name?.toLowerCase()
                );

                const subjectGradesList = studentGrades.filter(g => 
                  g.subject_name?.toLowerCase().includes(selectedSubject.name?.toLowerCase())
                );

                const getFileIcon = (type) => {
                  const t = type?.toLowerCase();
                  if (t?.includes("pdf") || t?.includes("doc")) return { icon: FileText, color: "text-rose-500", bg: "bg-rose-50" };
                  if (t?.includes("video") || t?.includes("mp4")) return { icon: PlayCircle, color: "text-blue-500", bg: "bg-blue-50" };
                  return { icon: BookOpen, color: "text-teal-600", bg: "bg-teal-50" };
                };

                // --- Textbook: filter LibraryBooks and StudyMaterials (type="textbook") linked to this subject ---
                const textbooksFromMaterials = allStudyMaterials
                  .filter(m =>
                    m.type === 'textbook' &&
                    m.is_published !== false &&
                    matchesStudentCurriculum(m) &&
                    (
                      (m.subject_id && m.subject_id === selectedSubject.id) ||
                      (m.subject_name && selectedSubject.name && m.subject_name.trim().toLowerCase() === selectedSubject.name.trim().toLowerCase())
                    )
                  )
                  .map(m => ({
                    id: m.id,
                    title: m.title,
                    author: m.teacher_name || m.author || (isRTL ? "منهج دراسي رسمي" : "Official Curriculum"),
                    description: m.description,
                    file_url: buildFilePreviewUrl(m.file_url || m.external_url),
                    thumbnail_url: m.cover_image_url || m.thumbnail_url || null,
                    subject_code: selectedSubject.code,
                    subject_name: m.subject_name || selectedSubject.name,
                    isStudyMaterial: true
                  }));

                const libraryBooksForSubject = studentGradeLibraryBooks.filter(b =>
                  b.subject_id === selectedSubject.id ||
                  b.subject_name?.toLowerCase() === selectedSubject.name?.toLowerCase()
                );

                const subjectBooks = [...libraryBooksForSubject, ...textbooksFromMaterials];

                return (
                  <div className="space-y-6">
                    {/* Header */}
                    <div className="flex items-center justify-between">
                      <button 
                        onClick={() => navigate("/student-portal?view=materials")} 
                        className={`${btnOutline} h-10 px-4 rounded-xl flex items-center gap-1.5`}
                      >
                        <ChevronLeft size={16} className={isRTL ? "rotate-180" : ""} />
                        <span>{isRTL ? "العودة للمواد" : "Back to Subjects"}</span>
                      </button>
                      
                      <Badge className="bg-teal-50 text-teal-600 border-none font-bold text-xs px-3 py-1 rounded-xl">
                        {isRTL ? "الصف" : "Grade"} {selectedSubject.grade}
                      </Badge>
                    </div>

                    {/* Subject Card Banner */}
                    <div className="relative p-8 bg-gradient-to-br from-teal-600 via-teal-700 to-emerald-700 text-white rounded-[32px] shadow-xl overflow-hidden">
                      <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/2 blur-2xl" />
                      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                        <div className="flex items-center gap-5">
                          <div className="h-16 w-16 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/10 shrink-0">
                            <BookOpen size={32} className="text-white" />
                          </div>
                          <div>
                            <h2 className="text-2xl md:text-3xl font-serif font-black tracking-tight">{selectedSubject.name}</h2>
                            <p className="text-teal-100 text-xs font-semibold mt-1">
                              {isRTL ? `كود المادة: ${selectedSubject.code || "—"}` : `Subject Code: ${selectedSubject.code || "—"}`}
                            </p>
                          </div>
                        </div>
                        <div className="text-left md:text-right">
                          <p className="text-teal-200 font-bold uppercase tracking-widest text-[9px]">{isRTL ? "معلم المادة" : "Responsible Teacher"}</p>
                          <p className="text-lg font-serif font-black mt-0.5">{selectedSubject.teacher_name || (isRTL ? "لم يتم التحديد" : "Not Assigned")}</p>
                        </div>
                      </div>
                    </div>

                    {/* Tab Navigation */}
                    <div className="flex border-b border-stone-200">
                      {[
                        { id: "lessons", label: isRTL ? "📚 الدروس اليومية" : "📚 Daily Lessons", count: subjectMaterials.length },
                        { id: "assignments", label: isRTL ? "📝 الواجبات" : "📝 Assignments", count: subjectTasks.length + subjectLocalStorageAsms.length },
                        { id: "exams", label: isRTL ? "🏆 الاختبارات والدرجات" : "🏆 Exams & Grades", count: subjectGradesList.length },
                        { id: "textbook", label: isRTL ? "📖 كتاب المادة" : "📖 Textbook", count: subjectBooks.length }
                      ].map(tab => (
                        <button
                          key={tab.id}
                          onClick={() => setActiveSubjectTab(tab.id)}
                          className={`py-3 px-6 text-sm font-bold border-b-2 transition-all relative ${
                            activeSubjectTab === tab.id 
                              ? "border-teal-600 text-teal-600" 
                              : "border-transparent text-stone-500 hover:text-stone-800"
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            {tab.label}
                            <Badge className={`border-none rounded-lg text-[9px] px-1.5 py-0.5 leading-none ${
                              activeSubjectTab === tab.id ? "bg-teal-100 text-teal-700" : "bg-stone-100 text-stone-500"
                            }`}>
                              {tab.count}
                            </Badge>
                          </span>
                        </button>
                      ))}
                    </div>

                    {/* Tab Content */}
                    <div className="pt-2">
                      {activeSubjectTab === "lessons" && (
                        <div className="space-y-4">
                          {subjectMaterials.length === 0 ? (
                            <Card className="p-16 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-400 rounded-[30px]">
                              <BookOpen size={40} className="mb-3 opacity-20 mx-auto" />
                              <p className="font-bold text-sm">{isRTL ? "لا توجد مواد أو دروس مرفوعة حالياً." : "No study materials or daily lessons uploaded yet."}</p>
                            </Card>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {subjectMaterials.map(mat => {
                                const style = getFileIcon(mat.type);
                                const materialUrl = buildFilePreviewUrl(mat.file_url || mat.external_url);
                                return (
                                  <Card key={mat.id} className="p-5 bg-white border-none shadow-sm rounded-2xl flex items-center justify-between hover:shadow-md transition-shadow">
                                    <div className="flex items-center gap-4 min-w-0">
                                      <div className={`h-11 w-11 rounded-xl ${style.bg} ${style.color} flex items-center justify-center shrink-0`}>
                                        <style.icon size={20} />
                                      </div>
                                      <div className="min-w-0">
                                        <h4 className="font-bold text-stone-800 text-sm truncate">{mat.title}</h4>
                                        <p className="text-[10px] text-stone-400 font-bold mt-0.5">
                                          {isRTL ? "تم الرفع بتاريخ: " : "Uploaded: "}
                                          <span className="num-en">{mat.created_date ? new Date(mat.created_date).toLocaleDateString(isRTL ? "ar-EG" : "en-US") : ""}</span>
                                        </p>
                                      </div>
                                    </div>
                                    {materialUrl ? (
                                      <a 
                                        href={materialUrl} 
                                        target="_blank" 
                                        rel="noopener noreferrer"
                                        className={`${btnOutline} h-9 px-4 rounded-xl text-xs gap-1.5`}
                                      >
                                        {isRTL ? "عرض الملف 📥" : "View File 📥"}
                                      </a>
                                    ) : (
                                      <span className={`${btnOutline} h-9 px-4 rounded-xl text-xs gap-1.5 opacity-50 pointer-events-none`}>
                                        {isRTL ? "لا ملف" : "No file"}
                                      </span>
                                    )}
                                  </Card>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {activeSubjectTab === "assignments" && (
                        <div className="space-y-4">
                          {/* Live/Database Tasks */}
                          {subjectTasks.length > 0 && (
                            <div className="space-y-3">
                              <h4 className="text-xs font-bold text-stone-400 uppercase tracking-widest px-1">
                                {isRTL ? "المهام والأنشطة المقررة" : "Scheduled Tasks & Assignments"}
                              </h4>
                              {subjectTasks.map(task => (
                                <Card key={task.id} className="p-5 bg-white border-none shadow-sm rounded-2xl flex items-center justify-between hover:shadow-md transition-shadow">
                                  <div className="flex items-center gap-4">
                                    <div className="h-11 w-11 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                                      <FileText size={20} />
                                    </div>
                                    <div>
                                      <h5 className="font-bold text-stone-800 text-sm">{task.title}</h5>
                                      <p className="text-[10px] text-rose-500 font-bold mt-0.5 flex items-center gap-1">
                                        <Clock size={10} /> {isRTL ? "تاريخ التسليم:" : "Due Date:"} <span className="num-en">{task.due_date}</span>
                                      </p>
                                    </div>
                                  </div>
                                  <Badge className="bg-stone-50 border-none text-stone-500 font-bold text-[10px] px-2.5 py-1 rounded-lg">
                                    {task.points || 10} {isRTL ? "درجات" : "points"}
                                  </Badge>
                                </Card>
                              ))}
                            </div>
                          )}

                          {/* Local Storage Interactive Assignments */}
                          <div className="space-y-3">
                            <h4 className="text-xs font-bold text-stone-400 uppercase tracking-widest px-1">
                              {isRTL ? "الواجبات التفاعلية والمنزلية" : "Interactive Homework"}
                            </h4>
                            
                            {(() => {
                              const savedSubmissions = readStoredObject("edu_submissions");
                              const studentIdVal = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
                              const totalSubjHomeworkCount = subjectLocalStorageAsms.length;
                              const completedSubjCount = subjectLocalStorageAsms.filter(task => {
                                const asmSubs = savedSubmissions[task.id] || [];
                                return asmSubs.some(s => s.studentId === studentIdVal);
                              }).length;
                              const subjProgressPct = totalSubjHomeworkCount > 0 ? Math.round((completedSubjCount / totalSubjHomeworkCount) * 100) : 0;

                              return totalSubjHomeworkCount > 0 && (
                                <Card className="p-5 bg-gradient-to-r from-teal-50 to-emerald-50 border border-teal-100 rounded-2xl mb-4">
                                  <div className="flex justify-between items-center mb-2">
                                    <div>
                                      <h5 className="text-xs font-bold text-teal-800">{isRTL ? "معدل إنجاز الواجبات التفاعلية للمادة" : "Subject Homework Progress"}</h5>
                                      <p className="text-[10px] text-stone-500 mt-0.5">{isRTL ? `تم تسليم ${completedSubjCount} من أصل ${totalSubjHomeworkCount} واجب` : `Submitted ${completedSubjCount} of ${totalSubjHomeworkCount} homeworks`}</p>
                                    </div>
                                    <span className="text-sm font-black text-teal-600 num-en">{subjProgressPct}%</span>
                                  </div>
                                  <div className="h-2 bg-stone-200/60 rounded-full overflow-hidden">
                                    <div className="h-full bg-teal-600 rounded-full transition-all duration-500" style={{ width: `${subjProgressPct}%` }} />
                                  </div>
                                </Card>
                              );
                            })()}

                            {subjectLocalStorageAsms.length === 0 && subjectTasks.length === 0 ? (
                              <Card className="p-16 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-400 rounded-[30px]">
                                <FileText size={40} className="mb-3 opacity-20 mx-auto" />
                                <p className="font-bold text-sm">{isRTL ? "لا توجد واجبات للمادة حالياً." : "No homework set for this subject yet."}</p>
                              </Card>
                            ) : (
                              subjectLocalStorageAsms.map(task => {
                                const submissions = readStoredObject("edu_submissions");
                                const asmSubs = submissions[task.id] || [];
                                const studentIdVal = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
                                const isDone = asmSubs.some(s => s.studentId === studentIdVal);
                                const submission = asmSubs.find(s => s.studentId === studentIdVal);

                                return (
                                  <Card key={task.id} className="p-5 bg-white border-none shadow-sm rounded-2xl flex items-center justify-between hover:shadow-md transition-shadow">
                                    <div className="flex items-center gap-4">
                                      <div className={`h-11 w-11 rounded-xl ${isDone ? "bg-emerald-50 text-emerald-600" : "bg-teal-50 text-teal-600"} flex items-center justify-center shrink-0`}>
                                        <FileText size={20} />
                                      </div>
                                      <div>
                                        <h5 className="font-bold text-stone-800 text-sm">{task.title}</h5>
                                        <p className="text-[10px] text-rose-500 font-bold mt-0.5 flex items-center gap-1">
                                          <Clock size={10} /> {isRTL ? "تاريخ التسليم:" : "Due Date:"} <span className="num-en">{task.dueDate}</span>
                                          {isDone && (
                                            <>
                                              <span className="h-1 w-1 rounded-full bg-stone-200 mx-1.5" />
                                              <span className="text-emerald-600 font-bold">
                                                {isRTL ? "تم التسليم" : "Submitted"}
                                                {submission?.status === "graded" && ` (${submission.score}/${task.points})`}
                                              </span>
                                            </>
                                          )}
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      onClick={() => handleStartTask(task)}
                                      className={`rounded-xl h-9 px-4 text-xs font-bold transition-all border-none cursor-pointer ${
                                        isDone 
                                          ? "bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                                          : "bg-stone-50 text-stone-900 hover:bg-stone-900 hover:text-white"
                                      }`}
                                    >
                                      {isDone ? (isRTL ? "عرض الواجب" : "View") : (isRTL ? "حل الواجب" : "Solve")}
                                    </button>
                                  </Card>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}

                      {activeSubjectTab === "exams" && (
                        <div className="space-y-4">
                          {subjectGradesList.length === 0 ? (
                            <Card className="p-16 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-400 rounded-[30px]">
                              <Trophy size={40} className="mb-3 opacity-20 mx-auto" />
                              <p className="font-bold text-sm">{isRTL ? "لا توجد نتائج اختبارات مرصودة بعد." : "No exam grades recorded yet."}</p>
                            </Card>
                          ) : (
                            <div className="space-y-3">
                              {subjectGradesList.map(g => {
                                const pct = Math.round((g.score / (g.max_score || 100)) * 100);
                                return (
                                  <Card key={g.id} className="p-5 bg-white border-none shadow-sm rounded-2xl">
                                    <div className="flex items-center justify-between mb-3">
                                      <div>
                                        <h5 className="font-serif font-black text-stone-800 text-sm">{g.subject_name}</h5>
                                        <p className="text-[10px] text-stone-400 font-bold mt-0.5 uppercase tracking-wide">{g.term}</p>
                                      </div>
                                      <div className="text-right">
                                        <span className="font-mono font-bold text-sm text-stone-800 num-en">{g.score} / {g.max_score || 100}</span>
                                        <Badge className={`mx-2 ${
                                          pct >= 85 ? "bg-emerald-50 text-emerald-600" :
                                          pct >= 70 ? "bg-blue-50 text-blue-600" :
                                          pct >= 50 ? "bg-amber-50 text-amber-600" :
                                          "bg-rose-50 text-rose-600"
                                        } border-none font-black text-[9px] rounded-lg`}>
                                          {g.grade_label || `${pct}%`}
                                        </Badge>
                                      </div>
                                    </div>
                                    <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                                      <div className={`h-full rounded-full transition-all ${
                                        pct >= 85 ? "bg-emerald-500" : pct >= 70 ? "bg-blue-500" : pct >= 50 ? "bg-amber-500" : "bg-rose-500"
                                      }`} style={{ width: `${pct}%` }} />
                                    </div>
                                    {g.notes && <p className="text-[10px] text-stone-500 mt-2.5 italic bg-stone-50 p-2.5 rounded-lg font-medium">{g.notes}</p>}
                                  </Card>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {activeSubjectTab === "textbook" && (
                        <div className="space-y-5">
                          {subjectBooks.length === 0 ? (
                            <Card className="p-16 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-400 rounded-[30px]">
                              <BookMarked size={48} className="mb-4 opacity-15 mx-auto" />
                              <p className="font-bold text-sm">{isRTL ? "لم يتم ربط كتاب مدرسي بهذه المادة بعد." : "No textbook linked to this subject yet."}</p>
                              <p className="text-[11px] mt-1.5 text-stone-400">{isRTL ? "يمكن للمشرف إضافة كتاب المادة من صفحة المكتبة الإلكترونية." : "The admin can link a textbook from the Library page."}</p>
                            </Card>
                          ) : (
                            <>
                              {/* Book Selector (if multiple books) */}
                              {subjectBooks.length > 1 && (
                                <div className="flex items-center gap-3 flex-wrap">
                                  <span className="text-xs font-bold text-stone-500">{isRTL ? "اختر الكتاب:" : "Select Book:"}</span>
                                  <div className="flex gap-2 flex-wrap">
                                    {subjectBooks.map((bk, bkIdx) => (
                                      <button
                                        key={bk.id}
                                        onClick={() => setSelectedBookIdx(bkIdx)}
                                        className={`h-9 px-4 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                                          selectedBookIdx === bkIdx
                                            ? "bg-teal-600 text-white border-teal-600 shadow-lg shadow-teal-600/20"
                                            : "bg-white text-stone-600 border-stone-200 hover:border-teal-300"
                                        }`}
                                      >
                                        {bk.title}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {(() => {
                                const activeBook = subjectBooks[selectedBookIdx] || subjectBooks[0];
                                if (!activeBook) return null;

                                return (
                                  <div className="space-y-5">
                                    {/* Book Info Card */}
                                    <Card className="p-5 bg-gradient-to-br from-amber-50/60 via-white to-orange-50/40 border border-amber-100/60 rounded-2xl">
                                      <div className="flex items-start gap-5">
                                        {/* Thumbnail */}
                                        <div className="w-20 h-28 rounded-xl bg-stone-100 overflow-hidden border border-stone-200 shadow-md shrink-0">
                                          {activeBook.thumbnail_url ? (
                                            <img src={activeBook.thumbnail_url} alt={activeBook.title} className="w-full h-full object-cover" />
                                          ) : (
                                            <div className="w-full h-full flex items-center justify-center text-stone-300">
                                              <BookMarked size={28} />
                                            </div>
                                          )}
                                        </div>
                                        {/* Details */}
                                        <div className="flex-1 min-w-0">
                                          <h4 className="font-serif font-black text-stone-900 text-lg leading-tight">{activeBook.title}</h4>
                                          {activeBook.author && (
                                            <p className="text-xs text-stone-500 font-semibold mt-1 flex items-center gap-1">
                                              <span className="text-stone-400">{isRTL ? "المؤلف:" : "Author:"}</span> {activeBook.author}
                                            </p>
                                          )}
                                          {activeBook.description && (
                                            <p className="text-[11px] text-stone-500 mt-2 leading-relaxed line-clamp-2">{activeBook.description}</p>
                                          )}
                                          <div className="flex items-center gap-2 mt-3 flex-wrap">
                                            <Badge className="bg-amber-100 text-amber-700 border-none font-bold text-[9px] rounded-lg px-2 py-0.5">
                                              PDF
                                            </Badge>
                                            {activeBook.subject_code && (
                                              <Badge className="bg-stone-100 text-stone-600 border-none font-bold text-[9px] rounded-lg px-2 py-0.5 num-en">
                                                {activeBook.subject_code}
                                              </Badge>
                                            )}
                                            <a
                                              href={resolveFileUrl(activeBook.file_url)}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="inline-flex items-center gap-1 text-[10px] font-bold text-teal-600 hover:text-teal-700 hover:underline transition-colors"
                                            >
                                              <ExternalLink size={10} />
                                              {isRTL ? "فتح في نافذة جديدة" : "Open in new tab"}
                                            </a>
                                          </div>
                                        </div>
                                      </div>
                                    </Card>

                                    {/* Embedded PDF Viewer */}
                                    <Card className="overflow-hidden rounded-2xl border border-stone-200 shadow-sm bg-white">
                                      <div className="bg-stone-800 px-5 py-3 flex items-center justify-between">
                                        <div className="flex items-center gap-2.5">
                                          <div className="h-8 w-8 rounded-lg bg-white/10 flex items-center justify-center">
                                            <BookMarked size={16} className="text-white" />
                                          </div>
                                          <div>
                                            <p className="text-white text-xs font-bold truncate max-w-[200px] md:max-w-md">{activeBook.title}</p>
                                            <p className="text-stone-400 text-[9px] font-semibold">{isRTL ? "عارض الكتاب المدرسي المضمّن" : "Embedded Textbook Viewer"}</p>
                                          </div>
                                        </div>
                                        <a
                                          href={resolveFileUrl(activeBook.file_url)}
                                          download
                                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold transition-colors cursor-pointer border-none"
                                        >
                                          <Download size={12} />
                                          {isRTL ? "تحميل" : "Download"}
                                        </a>
                                      </div>
                                      <div className="relative w-full" style={{ height: "75vh", minHeight: "500px" }}>
                                        <iframe
                                          src={resolveFileUrl(activeBook.file_url)}
                                          title={activeBook.title}
                                          className="absolute inset-0 w-full h-full border-none"
                                          style={{ background: "#f5f5f4" }}
                                        />
                                      </div>
                                    </Card>
                                  </div>
                                );
                              })()}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })() : (
                <div className="space-y-8">
                  {/* Dedicated Prominent Curriculum Textbooks Section */}
                  {(() => {
                    const gradeTextbooks = allStudyMaterials.filter(m =>
                      m.type === 'textbook' &&
                      m.is_published !== false &&
                      matchesStudentCurriculum(m) &&
                      student?.grade &&
                      normalizeGradeVal(m.grade) === normalizeGradeVal(student.grade)
                    );

                    if (gradeTextbooks.length === 0) return null;

                    return (
                      <div className="space-y-4 p-6 rounded-[32px] bg-gradient-to-br from-amber-500/10 via-teal-500/5 to-transparent border border-amber-200/60 shadow-sm">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-amber-500 to-teal-600 text-white flex items-center justify-center shadow-lg shadow-teal-500/20 shrink-0">
                              <BookMarked size={24} />
                            </div>
                            <div>
                              <h3 className="text-xl font-serif font-black text-stone-900 flex items-center gap-2">
                                {isRTL
                                  ? `كتب المنهج — الصف ${student.grade}`
                                  : `Curriculum Textbooks — Grade ${student.grade}`}
                              </h3>
                              <p className="text-xs text-stone-500 font-semibold mt-0.5">
                                {isRTL
                                  ? "الكتب المدرسية والمناهج المعتمدة لصفك الدراسي — متاحة للقراءة والتحميل المباشر"
                                  : "Prescribed curriculum textbooks and syllabus for your grade — ready for online reading and download"}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                            {studentCurriculumLabel && (
                              <Badge className="bg-teal-50 text-teal-700 border border-teal-200 font-black text-xs px-3 py-1.5 rounded-xl">
                                {studentCurriculumLabel}
                              </Badge>
                            )}
                            <Badge className="bg-amber-100 text-amber-800 border-none font-black text-xs px-3.5 py-1.5 rounded-xl">
                              {isRTL ? `${gradeTextbooks.length} كتاب منهج` : `${gradeTextbooks.length} Textbooks`}
                            </Badge>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
                          {gradeTextbooks.map((book) => {
                            const rawUrl = book.file_url || book.external_url;
                            const bookUrl = buildFilePreviewUrl(rawUrl);
                            const coverImg = book.cover_image_url || book.thumbnail_url;
                            return (
                              <Card
                                key={book.id}
                                className="bg-white border border-stone-200/90 rounded-[24px] shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all flex flex-col justify-between overflow-hidden group"
                              >
                                {coverImg && (
                                  <div className="relative aspect-[16/10] w-full bg-stone-100 overflow-hidden border-b border-stone-100">
                                    <img
                                      src={coverImg}
                                      alt={book.title}
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                    />
                                    <div className="absolute top-2.5 start-2.5">
                                      <Badge className="bg-stone-900/80 backdrop-blur-md text-white border-white/20 text-[10px] font-black px-2.5 py-1 rounded-lg">
                                        {isRTL ? `الصف ${book.grade}` : `Grade ${book.grade}`}
                                      </Badge>
                                    </div>
                                  </div>
                                )}
                                <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                                  <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                      {!coverImg && (
                                        <div className="h-10 w-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                                          <BookMarked size={20} />
                                        </div>
                                      )}
                                      <div className="flex flex-wrap items-center gap-1.5 justify-end">
                                        {book.subject_name && (
                                          <Badge className="bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-bold px-2 py-0.5 rounded-lg">
                                            {book.subject_name}
                                          </Badge>
                                        )}
                                        {!coverImg && (
                                          <Badge className="bg-stone-100 text-stone-600 border-none text-[9px] font-bold px-2 py-0.5 rounded-md num-en">
                                            {isRTL ? "الصف" : "Grade"} {book.grade}
                                          </Badge>
                                        )}
                                      </div>
                                    </div>
                                    <h4 className="font-serif font-black text-stone-900 text-base leading-snug group-hover:text-teal-700 transition-colors line-clamp-2">
                                      {book.title}
                                    </h4>
                                    <p className="text-xs text-stone-500 line-clamp-2 leading-relaxed">
                                      {book.description || (book.teacher_name
                                        ? (isRTL ? `المشرف/المعلم: ${book.teacher_name}` : `Teacher: ${book.teacher_name}`)
                                        : (isRTL ? "كتاب منهجي رسمي معتمد" : "Official curriculum textbook"))}
                                    </p>
                                  </div>

                                  <div className="mt-4 pt-3 border-t border-stone-100">
                                    {bookUrl ? (
                                      <a
                                        href={bookUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="w-full h-10 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black transition-all shadow-md shadow-teal-600/20 flex items-center justify-center gap-2 cursor-pointer"
                                      >
                                        <BookOpen size={15} />
                                        <span>{isRTL ? "قراءة الكتاب" : "Read Book"}</span>
                                        <ExternalLink size={12} className="opacity-75" />
                                      </a>
                                    ) : (
                                      <span className="text-[11px] text-stone-400 font-semibold text-center block w-full py-2">
                                        {isRTL ? "غير متاح للقراءة" : "Unavailable"}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </Card>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Enrolled Subjects Header */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                      <h3 className="text-lg font-serif font-black text-stone-900">
                        {isRTL ? "المواد الدراسية المقررة" : "Enrolled Subjects"}
                      </h3>
                      {studentCurriculumLabel && (
                        <Badge className="bg-teal-50 text-teal-700 border border-teal-200 text-[11px] font-bold px-2.5 py-1 rounded-lg">
                          <GraduationCap size={12} className="me-1" />
                          {studentCurriculumLabel}
                        </Badge>
                      )}
                    </div>
                    {studentSubjects.length === 0 ? (
                      <Card className="p-12 text-center bg-stone-50 border border-dashed border-stone-200 rounded-3xl">
                        <BookOpen className="h-8 w-8 text-stone-300 mx-auto mb-2" />
                        <p className="text-stone-400 text-xs font-bold">{isRTL ? "لا توجد مواد مخصصة لصفك الدراسي حالياً." : "No subjects assigned for your grade currently."}</p>
                      </Card>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {studentSubjects.map((subject, idx) => (
                        <motion.div
                          key={subject.id || idx}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.05 * idx }}
                          onClick={() => navigate(`/student-portal?view=materials&subjectId=${subject.id || encodeURIComponent(subject.name)}`)}
                        >
                          <Card className="p-6 bg-white border-none shadow-sm rounded-3xl hover:shadow-md transition-shadow relative overflow-hidden group cursor-pointer hover:border-teal-500 border border-transparent">
                            <div className="flex items-center gap-4">
                              <div className="h-12 w-12 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                                <BookOpen size={24} />
                              </div>
                              <div>
                                <h4 className="font-bold text-stone-900 text-lg leading-tight group-hover:text-teal-600 transition-colors">{subject.name}</h4>
                                <p className="text-stone-400 text-xs font-semibold mt-1">
                                  {isRTL ? `كود المادة: ${subject.code || "—"}` : `Code: ${subject.code || "—"}`}
                                </p>
                              </div>
                            </div>

                            <div className="mt-6 pt-4 border-t border-stone-50 flex justify-between items-center text-xs">
                              <div>
                                <p className="text-stone-400 font-bold uppercase tracking-wider text-[9px]">
                                  {isRTL ? "معلم المادة" : "Teacher"}
                                </p>
                                <p className="text-stone-700 font-bold mt-0.5">
                                  {subject.teacher_name || (isRTL ? "غير محدد" : "Not Assigned")}
                                </p>
                              </div>
                              <Badge className="bg-stone-50 border-none text-stone-500 font-black px-2 py-0.5 rounded-lg text-[9px] uppercase tracking-wider num-en">
                                {isRTL ? "الصف" : "Grade"} {subject.grade}
                              </Badge>
                            </div>
                          </Card>
                        </motion.div>
                      ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : view === "badges" ? (
            <div className="space-y-6">
              <PageHeader 
                title={isRTL ? "لوحة التكريمات والأوسمة" : "Honors & Badges Board"} 
                subtitle={isRTL ? "الأوسمة والتقديرات التي حصلت عليها من المعلمين تقديراً لتميزك." : "The awards and honors awarded to you by teachers in recognition of excellence."}
              >
                <button onClick={() => window.location.href = "/student-portal"} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                  {isRTL ? "العودة للوحة التحكم" : "Back to Dashboard"}
                </button>
              </PageHeader>

              {studentAwards.length === 0 ? (
                <Card className="p-16 text-center bg-stone-50 border border-dashed border-stone-200 rounded-[40px]">
                  <Trophy className="h-12 w-12 text-stone-300 mx-auto mb-3 opacity-30" />
                  <p className="font-bold text-stone-400 text-base">{isRTL ? "لا توجد أوسمة مستحقة بعد." : "No honors earned yet."}</p>
                  <p className="text-stone-400 text-xs mt-1">{isRTL ? "أظهر تميزك في الحصص والواجبات للحصول على أول وسام!" : "Show excellence in classes and homework to earn your first badge!"}</p>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
                  {studentAwards.map((award, idx) => (
                    <motion.div
                      key={award.id || idx}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.05 * idx }}
                    >
                      <Card className="p-6 bg-white border-none shadow-sm rounded-[32px] relative overflow-hidden group">
                        <div className="absolute top-0 right-0 left-0 h-1.5 bg-amber-500" />
                        <div className="flex gap-4 items-start relative z-10">
                          <div className="h-12 w-12 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center shrink-0">
                            <Trophy size={24} />
                          </div>
                          <div className="space-y-2 flex-1">
                            <div className="flex items-center justify-between">
                              <h4 className="font-serif font-black text-stone-900 text-base">{award.title}</h4>
                              <Badge className="bg-amber-100 text-amber-700 border-none font-bold text-[9px] px-2 py-0.5 rounded-lg">
                                +{award.points} {isRTL ? "نقطة" : "XP"}
                              </Badge>
                            </div>
                            <p className="text-stone-600 text-xs leading-relaxed font-medium">
                              {award.description}
                            </p>
                            
                            <div className="pt-2 flex justify-between items-center border-t border-stone-50 text-[10px] text-stone-400 font-bold uppercase tracking-wider">
                              <span>
                                {isRTL ? "بواسطة:" : "Awarded by:"} {award.awarded_by}
                              </span>
                              <span className="num-en">
                                {award.date ? new Date(award.date).toLocaleDateString(isRTL ? "ar-EG" : "en-US") : ""}
                              </span>
                            </div>
                          </div>
                        </div>
                      </Card>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          ) : view === "homework" ? (
            <div className="space-y-6">
              <PageHeader 
                title={isRTL ? "الواجبات والمهام الدراسية" : "Homework & Learning Tasks"} 
                subtitle={isRTL ? "عرض وحل جميع الواجبات والاختبارات المنزلية الخاصة بك" : "View and complete all your homework and quizzes"}
              >
                <button onClick={() => window.location.href = "/student-portal"} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                  {isRTL ? "العودة للوحة التحكم" : "Back to Dashboard"}
                </button>
              </PageHeader>
              
              {(() => {
                const totalHomeworkCount = assignments.length;
                const savedSubmissions = readStoredObject("edu_submissions");
                const studentIdVal = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
                const completedCount = assignments.filter(task => {
                  const asmSubs = savedSubmissions[task.id] || [];
                  return asmSubs.some(s => s.studentId === studentIdVal);
                }).length;
                const progressPct = totalHomeworkCount > 0 ? Math.round((completedCount / totalHomeworkCount) * 100) : 0;

                return totalHomeworkCount > 0 && (
                  <Card className="p-6 bg-gradient-to-r from-teal-50 to-emerald-50 border border-teal-100 rounded-3xl mb-6 shadow-sm">
                    <div className="flex justify-between items-center mb-2">
                      <div>
                        <h4 className="text-sm font-bold text-teal-950">{isRTL ? "معدل إنجاز الواجبات العام" : "General Homework Completion"}</h4>
                        <p className="text-xs text-stone-500 mt-0.5">{isRTL ? `لقد أنجزت ${completedCount} واجب من أصل ${totalHomeworkCount}` : `You completed ${completedCount} out of ${totalHomeworkCount} assignments`}</p>
                      </div>
                      <span className="text-lg font-black text-teal-600 num-en">{progressPct}%</span>
                    </div>
                    <div className="h-3 bg-stone-200/60 rounded-full overflow-hidden">
                      <div className="h-full bg-teal-600 rounded-full transition-all duration-500" style={{ width: `${progressPct}%` }} />
                    </div>
                  </Card>
                );
              })()}

              <div className="grid grid-cols-1 gap-4">
                {assignments.length === 0 ? (
                  <Card className="p-8 text-center bg-stone-50 border border-dashed border-stone-200 rounded-3xl">
                    <FileText className="h-8 w-8 text-stone-300 mx-auto mb-2" />
                    <p className="text-stone-400 text-xs font-bold">{isRTL ? "لا توجد واجبات دراسية حالياً." : "No homework assigned currently."}</p>
                  </Card>
                ) : (
                  assignments.map((task, i) => {
                    const colors = {
                      "اللغة العربية": { color: "text-amber-500", bg: "bg-amber-50" },
                      "العلوم": { color: "text-emerald-500", bg: "bg-emerald-50" },
                      "الرياضيات": { color: "text-blue-500", bg: "bg-blue-50" }
                    };
                    const theme = colors[task.subject] || { color: "text-indigo-500", bg: "bg-indigo-50" };
                    
                    const submissions = readStoredObject("edu_submissions");
                    const asmSubs = submissions[task.id] || [];
                    const studentId = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
                    const isDone = asmSubs.some(s => s.studentId === studentId);
                    const submission = asmSubs.find(s => s.studentId === studentId);

                    return (
                      <motion.div
                        key={task.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.1 * i }}
                        className="group"
                      >
                        <Card className="p-6 border-none shadow-sm hover:shadow-xl transition-all duration-500 rounded-[32px] bg-white flex items-center justify-between group cursor-pointer overflow-hidden relative">
                          <div className="flex items-center gap-6 relative z-10">
                            <div className={`h-14 w-14 rounded-2xl ${theme.bg} ${theme.color} flex items-center justify-center group-hover:scale-110 transition-transform`}>
                              <FileText size={24} />
                            </div>
                            <div>
                              <h4 className="font-bold text-stone-800 group-hover:text-teal-600 transition-colors leading-tight">{task.title}</h4>
                              <div className="flex items-center gap-3 mt-1">
                                <span className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{task.subject}</span>
                                <span className="h-1 w-1 rounded-full bg-stone-200" />
                                <span className="text-[10px] font-bold text-rose-500 uppercase tracking-widest flex items-center gap-1">
                                  <Clock size={10} /> {isRTL ? "تاريخ التسليم:" : "Due Date:"} <span className="num-en">{task.dueDate}</span>
                                </span>
                                {isDone && (
                                  <>
                                    <span className="h-1 w-1 rounded-full bg-stone-200" />
                                    <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest">
                                      {isRTL ? "تم التسليم" : "Submitted"}
                                      {submission?.status === "graded" && ` (${submission.score}/${task.points})`}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                          <button 
                            onClick={() => handleStartTask(task)}
                            className={`rounded-xl h-10 px-6 font-bold transition-all border-none relative z-10 cursor-pointer ${
                              isDone 
                                ? "bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                                : "bg-stone-50 text-stone-900 hover:bg-stone-900 hover:text-white"
                            }`}
                          >
                            {isDone ? (isRTL ? "عرض الواجب" : "View Details") : (isRTL ? "حل الواجب" : "Start Task")}
                          </button>
                        </Card>
                      </motion.div>
                    );
                  })
                )}
              </div>
            </div>
          ) : view === "grades" ? (
            <div className="space-y-6">
              <PageHeader 
                title={isRTL ? "سجل الدرجات والشهادات" : "Grades & Certificates"} 
                subtitle={isRTL ? "عرض الدرجات الأكاديمية والتقارير الشهرية والفصلية" : "View academic grades, monthly and term reports"}
              >
                <button onClick={() => window.location.href = "/student-portal"} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                  {isRTL ? "العودة للوحة التحكم" : "Back to Dashboard"}
                </button>
              </PageHeader>
              <Card className="p-6 md:p-8 bg-white border-none shadow-sm rounded-[32px]">
                <PortalGrades student={student} />
              </Card>
            </div>
          ) : view === "attendance" ? (
            <div className="space-y-6">
              <PageHeader 
                title={isRTL ? "سجل الحضور والغياب" : "Attendance Log"} 
                subtitle={isRTL ? "متابعة سجل الحضور اليومي، بوابات الدخول والخروج، وحضور الحصص" : "Track daily attendance, school gates swipes, and class logs"}
              >
                <button onClick={() => window.location.href = "/student-portal"} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                  {isRTL ? "العودة للوحة التحكم" : "Back to Dashboard"}
                </button>
              </PageHeader>
              
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <Card className="p-6 bg-white border-none shadow-sm rounded-3xl text-center">
                  <span className="text-[10px] font-bold text-stone-400 uppercase tracking-widest">{isRTL ? "نسبة الحضور العام" : "Attendance Rate"}</span>
                  <p className="text-3xl font-black text-emerald-600 mt-2 num-en">
                    {attendanceRate === null ? "—" : `${attendanceRate}%`}
                  </p>
                </Card>
                <Card className="p-6 bg-white border-none shadow-sm rounded-3xl text-center">
                  <span className="text-[10px] font-bold text-stone-400 uppercase tracking-widest">{isRTL ? "أيام الحضور" : "Days Present"}</span>
                  <p className="text-3xl font-black text-blue-600 mt-2 num-en">
                    {attendancePresentDays}
                  </p>
                </Card>
                <Card className="p-6 bg-white border-none shadow-sm rounded-3xl text-center">
                  <span className="text-[10px] font-bold text-stone-400 uppercase tracking-widest">{isRTL ? "أيام الغياب" : "Days Absent"}</span>
                  <p className="text-3xl font-black text-rose-500 mt-2 num-en">
                    {attendanceAbsentDays}
                  </p>
                </Card>
              </div>

              <Card className="p-6 md:p-8 bg-white border-none shadow-sm rounded-[32px] space-y-6">
                <h3 className="font-serif font-black text-stone-900 text-lg">{isRTL ? "سجل الحركات اليومية" : "Swipe & Logs Timeline"}</h3>
                
                <div className="space-y-4">
                  {attendanceLogs.length === 0 ? (
                    <div className="text-center py-12 text-stone-400">
                      <Clock size={32} className="mx-auto mb-2 opacity-25" />
                      <p className="text-xs font-bold">{isRTL ? "لا توجد حركات حضور مسجلة حالياً." : "No attendance logs recorded yet."}</p>
                    </div>
                  ) : (
                    attendanceLogs.map((log, idx) => (
                      <div key={log.id || idx} className="flex items-center justify-between p-4 bg-stone-50 border border-stone-100 rounded-2xl">
                        <div className="flex items-center gap-3">
                          <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${
                            log.type === "gate_in" ? "bg-emerald-50 text-emerald-600" :
                            log.type === "gate_out" ? "bg-amber-50 text-amber-600" :
                            "bg-blue-50 text-blue-600"
                          }`}>
                            <ClipboardCheck size={20} />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-stone-800">
                              {log.type === "gate_in" ? (isRTL ? "دخول بوابة المدرسة" : "Gate IN") :
                               log.type === "gate_out" ? (isRTL ? "خروج من المدرسة" : "Gate OUT") :
                               log.type === "bus_in" ? (isRTL ? "صعود الحافلة" : "Bus Boarded") :
                               log.type === "bus_out" ? (isRTL ? "نزول من الحافلة" : "Bus Checked-Out") :
                               (isRTL ? "حضور أكاديمي" : "Class Attendance")}
                            </h4>
                            <p className="text-[10px] text-stone-400 font-semibold mt-0.5">{log.notes || log.recorded_by}</p>
                          </div>
                        </div>

                        <div className="text-end">
                          <p className="text-xs font-black text-stone-800 num-en">{log.date}</p>
                          <p className="text-[10px] font-bold text-stone-500 mt-0.5 num-en">{log.time}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </Card>
            </div>
          ) : view === "videos" ? (
            <div className="space-y-6">
              <PageHeader
                title={isRTL ? "المكتبة الرقمية" : "Digital Library"}
                subtitle={isRTL ? "الكتب والحصص المسجلة المتاحة لصفك الدراسي" : "Books and recorded lessons available for your grade"}
              >
                <button onClick={() => window.location.href = "/student-portal"} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                  {isRTL ? "العودة للوحة التحكم" : "Back to Dashboard"}
                </button>
              </PageHeader>
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-serif font-black text-stone-900">
                    {isRTL ? `كتب الصف ${student?.grade || ""}` : `Books for Grade ${student?.grade || ""}`}
                  </h2>
                  <div className="flex items-center gap-2">
                    {studentCurriculumLabel && (
                      <Badge className="bg-teal-50 text-teal-700 border border-teal-200 font-bold">
                        {studentCurriculumLabel}
                      </Badge>
                    )}
                    {!isLibraryBooksLoading && !isStudyMaterialsLoading && !studyMaterialsError && (
                      <Badge className="bg-teal-50 text-teal-700 border-none font-bold">
                        {studentGradeBooks.length} {isRTL ? "كتاب" : "books"}
                      </Badge>
                    )}
                  </div>
                </div>
                {isLibraryBooksLoading || isStudyMaterialsLoading ? (
                  <p className="text-sm text-stone-500">{isRTL ? "جاري تحميل الكتب..." : "Loading books..."}</p>
                ) : studyMaterialsError && studentGradeBooks.length === 0 ? (
                  <Card className="p-8 text-center border border-rose-200 bg-rose-50 text-rose-700 rounded-2xl">
                    {isRTL ? "تعذر تحميل الكتب. أعد تحميل الصفحة وحاول مرة أخرى." : "Books could not be loaded. Refresh the page and try again."}
                  </Card>
                ) : studentGradeBooks.length === 0 ? (
                  <Card className="p-8 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-500 rounded-2xl">
                    {isRTL ? "لا توجد كتب مضافة لصفك الدراسي بعد." : "No books have been added for your grade yet."}
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {studentGradeBooks.map(book => (
                      <Card key={book.bookKey} className="overflow-hidden rounded-2xl flex flex-col">
                        {book.thumbnail_url && (
                          <img
                            src={resolveFileUrl(book.thumbnail_url)}
                            alt={book.title}
                            className="w-full h-40 object-cover bg-stone-100"
                          />
                        )}
                        <div className="p-5 flex-1 flex flex-col gap-3">
                          <div>
                            <h3 className="font-bold text-stone-900">{book.title}</h3>
                            {book.subject_name && (
                              <p className="text-xs text-stone-500 mt-1">{book.subject_name}</p>
                            )}
                          </div>
                          {book.description && (
                            <p className="text-sm text-stone-600 line-clamp-3">{book.description}</p>
                          )}
                          {book.file_url ? (
                            <a
                              href={buildFilePreviewUrl(book.file_url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-auto h-10 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-2"
                            >
                              <BookOpen size={15} />
                              {isRTL ? "قراءة الكتاب" : "Read Book"}
                            </a>
                          ) : (
                            <p className="mt-auto text-xs text-stone-400">
                              {isRTL ? "ملف الكتاب غير متاح" : "Book file unavailable"}
                            </p>
                          )}
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </section>
              <StudentRecordedVideos isRTL={isRTL} />
            </div>
          ) : view === "virtual-classes" ? (
            <div className="space-y-6">
              <PageHeader
                title={isRTL ? "الحصص" : "Classes"}
                subtitle={isRTL ? "الحصص الجارية، المجدولة والمسجلة في مكان واحد" : "Live, scheduled and recorded classes in one place"}
              >
                <div className="flex gap-2">
                  <button onClick={() => { queryClient.invalidateQueries({ queryKey: ["student-virtual-sessions"] }); queryClient.invalidateQueries({ queryKey: ["student-all-virtual-sessions"] }); }} className={`${btnOutline} h-11 px-4 rounded-xl`}>
                    {isRTL ? "تحديث" : "Refresh"}
                  </button>
                  <button onClick={() => window.location.href = "/student-portal"} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                    {isRTL ? "العودة للوحة التحكم" : "Back to Dashboard"}
                  </button>
                </div>
              </PageHeader>

              {/* Tabs */}
              <div className="flex gap-2 flex-wrap">
                {[
                  { id: "live", label: isRTL ? "جارية الآن" : "Live Now", icon: Radio },
                  { id: "upcoming", label: isRTL ? "مجدولة/قادمة" : "Scheduled", icon: Calendar },
                  { id: "ended", label: isRTL ? "منتهية" : "Ended", icon: Clock },
                  { id: "recorded", label: isRTL ? "مسجلة" : "Recorded", icon: PlayCircle },
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setClassesTab(tab.id)}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all cursor-pointer ${classesTab === tab.id ? "bg-teal-600 text-white shadow-lg" : "bg-white border-2 border-stone-200 text-stone-600 hover:border-teal-300"}`}
                  >
                    <tab.icon size={16} />
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* LIVE TAB */}
              {classesTab === "live" && (
                myVirtualSessions.length === 0 ? (
                  <Card className="p-16 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-400 rounded-[40px]">
                    <Video size={48} className="mb-4 opacity-20 mx-auto" />
                    <p className="font-bold text-lg">{isRTL ? "لا توجد حصص افتراضية جارية حالياً" : "No live virtual classes at the moment"}</p>
                    <p className="text-sm mt-2">{isRTL ? "ستظهر الحصص هنا تلقائياً عندما يبدأ معلموك الحصة" : "Classes will appear here automatically when your teachers start them"}</p>
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {myVirtualSessions.map(session => {
                      const joinUrl = formatMeetingUrl(session.meeting_url || session.meet_link) || `/virtual-classroom/${session.id}`;
                      const isZoom = (joinUrl || "").toLowerCase().includes("zoom.us");
                      const isMeet = (joinUrl || "").toLowerCase().includes("meet.google.com");
                      return (
                        <Card key={session.id} className="p-6 bg-white border border-emerald-200 hover:border-emerald-400 shadow-sm hover:shadow-xl rounded-[28px] transition-all duration-300 relative overflow-hidden flex flex-col justify-between group">
                          {/* Top decorative gradient bar */}
                          <div className="absolute top-0 right-0 left-0 h-1.5 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500" />

                          <div>
                            {/* Header: Platform & Live Status */}
                            <div className="flex items-center justify-between gap-2 mb-4">
                              <div className="flex items-center gap-2">
                                <div className="h-10 w-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                  <Radio size={20} className="animate-pulse" />
                                </div>
                                <Badge className="bg-emerald-500 text-white border-none font-black text-[10px] px-2.5 py-0.5 rounded-full flex items-center gap-1.5 shadow-sm shadow-emerald-500/20">
                                  <span className="h-2 w-2 rounded-full bg-white animate-ping" />
                                  {isRTL ? "مباشر الآن" : "Live Now"}
                                </Badge>
                              </div>
                              {(session.meeting_url || session.meet_link) && (
                                <Badge variant="outline" className={`text-[10px] font-black px-2.5 py-1 rounded-xl border ${
                                  isZoom 
                                    ? "bg-blue-50 text-blue-700 border-blue-200"
                                    : isMeet
                                    ? "bg-amber-50 text-amber-800 border-amber-200"
                                    : "bg-teal-50 text-teal-700 border-teal-200"
                                }`}>
                                  {isZoom ? "Zoom Meeting" : isMeet ? "Google Meet" : (isRTL ? "بث مباشر" : "Live Meeting")}
                                </Badge>
                              )}
                            </div>

                            {/* Class Title (اسم الحصة) */}
                            <h4 className="font-serif font-black text-stone-900 text-lg leading-snug mb-3 group-hover:text-emerald-700 transition-colors">
                              {session.title}
                            </h4>

                            {/* Details: Subject & Teacher (المادة واسم المعلم) */}
                            <div className="space-y-2 mb-5 bg-stone-50/80 rounded-2xl p-3 border border-stone-100">
                              <div className="flex items-center gap-2 text-xs text-stone-700">
                                <BookOpen size={14} className="text-teal-600 shrink-0" />
                                <span className="text-stone-400 font-bold">{isRTL ? "المادة:" : "Subject:"}</span>
                                <span className="font-black text-stone-900">{session.subject_name || (isRTL ? "عام" : "General")}</span>
                              </div>

                              <div className="flex items-center gap-2 text-xs text-stone-700">
                                <GraduationCap size={14} className="text-teal-600 shrink-0" />
                                <span className="text-stone-400 font-bold">{isRTL ? "المعلم:" : "Teacher:"}</span>
                                <span className="font-black text-stone-900">{session.teacher_name || (isRTL ? "المعلم" : "Teacher")}</span>
                              </div>

                              {session.grade && (
                                <div className="flex items-center gap-2 text-xs text-stone-500 pt-1 border-t border-stone-200/50">
                                  <span className="text-[11px] font-bold">
                                    {isRTL ? `الفصل الدراسي / الصف: ${session.grade}` : `Grade Level: ${session.grade}`}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Interactive Join Button (زر تفاعلي بارز يفتح الرابط في تبويب جديد) */}
                          <a
                            href={joinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full inline-flex items-center justify-center gap-2 h-12 rounded-2xl text-sm font-black bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-lg shadow-emerald-600/25 hover:shadow-xl hover:shadow-emerald-600/35 cursor-pointer transition-all active:scale-[0.98]"
                          >
                            <Video size={18} />
                            <span>{isRTL ? "انضم إلى الحصة" : "Join Class"}</span>
                            <ExternalLink size={15} className="opacity-90" />
                          </a>
                        </Card>
                      );
                    })}
                  </div>
                )
              )}

              {/* UPCOMING/SCHEDULED TAB */}
              {classesTab === "upcoming" && (
                loadingAllSessions ? (
                  <div className="space-y-3">
                    <div className="h-14 bg-stone-100 rounded-2xl animate-pulse" />
                    <div className="h-14 bg-stone-100 rounded-2xl animate-pulse" />
                  </div>
                ) : allSessionsError ? (
                  <Card className="p-8 text-center text-rose-500 rounded-2xl">
                    <p className="font-bold">{isRTL ? "تعذر تحميل الجلسات" : "Failed to load sessions"}</p>
                    <button onClick={() => refetchAllSessions()} className={`${btnOutline} mt-4 h-9 px-4 rounded-xl text-xs`}>
                      {isRTL ? "إعادة المحاولة" : "Retry"}
                    </button>
                  </Card>
                ) : allVirtualSessions.filter(s => s.status === "scheduled").length === 0 ? (
                  <Card className="p-16 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-400 rounded-[40px]">
                    <Calendar size={48} className="mb-4 opacity-20 mx-auto" />
                    <p className="font-bold text-lg">{isRTL ? "لا توجد حصص مجدولة حالياً" : "No scheduled classes at the moment"}</p>
                    <p className="text-sm mt-2">{isRTL ? "ستظهر المواعيد القادمة عند جدولتها من قِبل المعلم" : "Upcoming sessions will appear here when scheduled by teacher"}</p>
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {allVirtualSessions.filter(s => s.status === "scheduled").map(s => {
                      const joinUrl = formatMeetingUrl(s.meeting_url || s.meet_link) || `/virtual-classroom/${s.id}`;
                      const isZoom = (joinUrl || "").toLowerCase().includes("zoom.us");
                      const isMeet = (joinUrl || "").toLowerCase().includes("meet.google.com");
                      return (
                        <Card key={s.id} className="p-6 bg-white border border-stone-200 hover:border-blue-300 shadow-sm hover:shadow-xl rounded-[28px] transition-all duration-300 relative overflow-hidden flex flex-col justify-between group">
                          <div className="absolute top-0 right-0 left-0 h-1.5 bg-gradient-to-r from-blue-500 to-indigo-500" />
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-4">
                              <div className="flex items-center gap-2">
                                <div className="h-10 w-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                                  <Calendar size={20} />
                                </div>
                                <Badge className="bg-blue-100 text-blue-700 border-none font-bold text-[10px] px-2.5 py-0.5 rounded-full">
                                  {isRTL ? "مجدولة" : "Scheduled"}
                                </Badge>
                              </div>
                              {(s.meeting_url || s.meet_link) && (
                                <Badge variant="outline" className={`text-[10px] font-black px-2.5 py-1 rounded-xl border ${
                                  isZoom 
                                    ? "bg-blue-50 text-blue-700 border-blue-200"
                                    : isMeet
                                    ? "bg-amber-50 text-amber-800 border-amber-200"
                                    : "bg-teal-50 text-teal-700 border-teal-200"
                                }`}>
                                  {isZoom ? "Zoom" : isMeet ? "Google Meet" : (isRTL ? "رابط مباشر" : "Direct Link")}
                                </Badge>
                              )}
                            </div>

                            <h4 className="font-serif font-black text-stone-900 text-lg leading-snug mb-3 group-hover:text-blue-700 transition-colors">
                              {s.title}
                            </h4>

                            <div className="space-y-2 mb-4 bg-stone-50/80 rounded-2xl p-3 border border-stone-100">
                              <div className="flex items-center gap-2 text-xs text-stone-700">
                                <BookOpen size={14} className="text-blue-600 shrink-0" />
                                <span className="text-stone-400 font-bold">{isRTL ? "المادة:" : "Subject:"}</span>
                                <span className="font-black text-stone-900">{s.subject_name || (isRTL ? "عام" : "General")}</span>
                              </div>
                              <div className="flex items-center gap-2 text-xs text-stone-700">
                                <GraduationCap size={14} className="text-blue-600 shrink-0" />
                                <span className="text-stone-400 font-bold">{isRTL ? "المعلم:" : "Teacher:"}</span>
                                <span className="font-black text-stone-900">{s.teacher_name || (isRTL ? "المعلم" : "Teacher")}</span>
                              </div>
                              {s.grade && (
                                <div className="flex items-center gap-2 text-xs text-stone-500 pt-1 border-t border-stone-200/50">
                                  <span className="text-[11px] font-bold">
                                    {isRTL ? `الصف: ${s.grade}` : `Grade: ${s.grade}`}
                                  </span>
                                </div>
                              )}
                              {s.scheduled_at && (
                                <div className="flex items-center gap-2 text-xs text-stone-500 pt-1 border-t border-stone-200/50">
                                  <Clock size={12} className="text-blue-500" />
                                  <span>{new Date(s.scheduled_at).toLocaleString(isRTL ? "ar-SA" : "en-US")}</span>
                                </div>
                              )}
                            </div>
                          </div>

                          <a
                            href={joinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-2xl text-xs font-black bg-stone-900 hover:bg-black text-white shadow-md cursor-pointer transition-all active:scale-[0.98]"
                          >
                            <Video size={16} />
                            <span>{isRTL ? "انضم إلى الحصة" : "Join Class"}</span>
                            <ExternalLink size={13} className="opacity-80" />
                          </a>
                        </Card>
                      );
                    })}
                  </div>
                )
              )}

              {/* ENDED TAB */}
              {classesTab === "ended" && (
                loadingAllSessions ? (
                  <div className="space-y-3">
                    <div className="h-14 bg-stone-100 rounded-2xl animate-pulse" />
                    <div className="h-14 bg-stone-100 rounded-2xl animate-pulse" />
                  </div>
                ) : allVirtualSessions.filter(s => s.status === "ended").length === 0 ? (
                  <Card className="p-16 text-center border-dashed border-2 border-stone-200 bg-stone-50/50 text-stone-400 rounded-[40px]">
                    <Clock size={48} className="mb-4 opacity-20 mx-auto" />
                    <p className="font-bold text-lg">{isRTL ? "لا توجد حصص منتهية" : "No ended classes"}</p>
                  </Card>
                ) : (
                  <div className="space-y-3">
                    {allVirtualSessions.filter(s => s.status === "ended").map(s => (
                      <Card key={s.id} className="p-4 bg-white rounded-2xl border border-stone-100 flex items-center justify-between gap-4 opacity-80">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-11 w-11 rounded-xl bg-stone-100 text-stone-400 flex items-center justify-center shrink-0">
                            <Video size={20} />
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-sm truncate text-stone-700">{s.title}</p>
                            <p className="text-xs text-stone-400 truncate">
                              {s.subject_name || ""} {s.teacher_name ? `• ${s.teacher_name}` : ""} {s.grade ? `• ${isRTL ? `الصف ${s.grade}` : `Grade ${s.grade}`}` : ""}
                            </p>
                            {s.ended_at && (
                              <p className="text-[10px] text-stone-400 mt-0.5">
                                {isRTL ? "انتهت في: " : "Ended at: "} {new Date(s.ended_at).toLocaleString(isRTL ? "ar-SA" : "en-US")}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="text-xs text-stone-400 font-bold bg-stone-100 px-2.5 py-1 rounded-lg shrink-0">
                          {isRTL ? "منتهية" : "Ended"}
                        </span>
                      </Card>
                    ))}
                  </div>
                )
              )}

              {classesTab === "recorded" && (
                <StudentRecordedVideos isRTL={isRTL} />
              )}
            </div>
          ) : (
            <>
              {/* High Priority Announcements */}
              {activeHighPriorityAnnouncements.length > 0 && (
                <div className="space-y-3 mb-6">
                  {activeHighPriorityAnnouncements.map(ann => (
                    <div 
                      key={ann.id} 
                      className="p-5 bg-gradient-to-r from-rose-500 to-rose-600 text-white rounded-[24px] shadow-xl relative overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-4">
                        <div className="h-10 w-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/20 shrink-0">
                          <Sparkles size={20} className="text-yellow-300 animate-pulse" />
                        </div>
                        <div>
                          <h4 className="font-serif font-black tracking-tight text-base mb-0.5">{isRTL ? `قرار رسمي عاجل: ${ann.title}` : `Urgent Announcement: ${ann.title}`}</h4>
                          <p className="text-rose-100 text-xs font-medium leading-relaxed max-w-4xl">{ann.content}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Live Virtual Class Alert Banner on Dashboard */}
              {myVirtualSessions.length > 0 && (
                <div className="space-y-3 mb-6">
                  {myVirtualSessions.map((session) => (
                    <motion.div
                      key={session.id}
                      initial={{ opacity: 0, scale: 0.98 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="p-5 bg-gradient-to-r from-emerald-600 to-teal-700 text-white rounded-[28px] shadow-xl shadow-emerald-900/10 flex flex-col md:flex-row items-center justify-between gap-4 border border-emerald-400/30"
                    >
                      <div className="flex items-center gap-4 text-right">
                        <div className="h-12 w-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0">
                          <Radio size={24} className="text-white animate-pulse" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="bg-white text-emerald-800 text-[10px] font-black px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-ping" />
                              {isRTL ? "حصة مباشرة الآن" : "Live Class Now"}
                            </span>
                            <h4 className="font-serif font-black text-lg text-white">{session.title}</h4>
                          </div>
                          <p className="text-xs text-emerald-100 font-medium mt-1">
                            {session.teacher_name ? `${isRTL ? "المعلم: " : "Teacher: "} ${session.teacher_name}` : ""}
                            {session.subject_name ? ` • ${session.subject_name}` : ""}
                            {session.grade ? ` • ${isRTL ? `الصف ${session.grade}` : `Grade ${session.grade}`}` : ""}
                          </p>
                        </div>
                      </div>
                      <a
                        href={formatMeetingUrl(session.meeting_url || session.meet_link) || `/virtual-classroom/${session.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-white text-emerald-800 hover:bg-emerald-50 font-black text-xs shadow-lg transition-all active:scale-95 cursor-pointer shrink-0"
                      >
                        <Video size={16} className="text-emerald-700" />
                        <span>{isRTL ? "انضم إلى الحصة الآن" : "Join Live Class Now"}</span>
                        <ExternalLink size={14} className="text-emerald-700" />
                      </a>
                    </motion.div>
                  ))}
                </div>
              )}

              <header className="relative py-12 px-10 bg-gradient-to-br from-teal-600 to-emerald-700 text-white rounded-[48px] shadow-2xl overflow-hidden">
        {/* Abstract Background Shapes */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-white/10 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-teal-400/20 rounded-full translate-y-1/2 -translate-x-1/2 blur-2xl" />
        
        <div className="relative z-10 flex flex-col md:flex-row items-center gap-10">
          <div className="h-32 w-32 rounded-[40px] bg-white p-2 shadow-2xl shadow-black/20 group cursor-pointer overflow-hidden">
            <div className="h-full w-full rounded-[32px] bg-stone-100 flex items-center justify-center text-teal-600 group-hover:scale-110 transition-transform duration-500">
              <Rocket size={64} />
            </div>
          </div>
          
          <div className="flex-1 text-center md:text-right">
            <div className="flex flex-col md:flex-row items-center gap-4 mb-2 justify-center md:justify-start">
              <h2 className="text-4xl md:text-5xl font-serif font-black">{isRTL ? `أهلاً، ${student.full_name || student.name || 'بطل'}` : `Hi, ${student.full_name || student.name || 'Hero'}`}</h2>
              <Badge className="bg-yellow-400 text-teal-900 border-none font-black text-xs px-3 py-1 rounded-full flex items-center gap-1 shadow-lg shadow-yellow-400/30">
                <Star size={12} fill="currentColor" /> {isRTL ? `المستوى ${studentLevel}` : `Level ${studentLevel}`}
              </Badge>
            </div>
            <p className="text-teal-50 text-lg font-medium opacity-80 mb-8 max-w-xl">
              {isRTL ? "يوم رائع بانتظارك! لديك ٣ حصص اليوم وواجب منزلي واحد." : "An amazing day awaits you! You have 3 classes today and 1 homework."}
            </p>
            
            <div className="flex flex-wrap items-center gap-6 justify-center md:justify-start">
              <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-6 py-3 rounded-2xl border border-white/10">
                <Zap size={24} className="text-yellow-400" />
                <div className="text-right">
                  <p className="text-[10px] font-bold text-teal-100 uppercase tracking-widest">{isRTL ? "نقاط الخبرة" : "XP Points"}</p>
                  <p className="text-lg font-black leading-none"> {totalXP.toLocaleString(isRTL ? 'ar-EG' : 'en-US')}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-6 py-3 rounded-2xl border border-white/10">
                <Trophy size={24} className="text-amber-300" />
                <div className="text-right">
                  <p className="text-[10px] font-bold text-teal-100 uppercase tracking-widest">{isRTL ? "الأوسمة" : "Badges"}</p>
                  <p className="text-lg font-black leading-none num-en"> {studentAwards.length}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Digital Wallet & Student ID side-by-side */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-8">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
        >
          <StudentIDCard 
            studentId={student.student_id || student.id} 
            studentName={student.full_name || student.name}
            size="lg"
          />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
        >
          <button
            type="button"
            onClick={() => navigate("/student-portal?view=attendance")}
            className="w-full text-start"
            aria-label={isRTL ? "عرض سجل الحضور والغياب" : "View attendance log"}
          >
            <Card className="relative overflow-hidden bg-gradient-to-br from-teal-900 via-stone-800 to-emerald-950 text-white rounded-[32px] shadow-xl border-none p-6 flex flex-col justify-between h-full min-h-[140px] group cursor-pointer hover:shadow-2xl transition-shadow">
              <div className="absolute inset-0 opacity-10 pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, white 1px, transparent 0)', backgroundSize: '24px 24px' }} />
              <div className="absolute -top-24 -right-24 w-64 h-64 bg-emerald-500/20 rounded-full blur-[80px]" />
              
              <div className="relative z-10 flex justify-between items-start">
                <div className="flex items-center gap-2">
                  <div className="h-8 w-8 rounded-lg bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/10">
                    <CalendarCheck size={16} className="text-teal-300" />
                  </div>
                  <div>
                    <h4 className="font-serif font-black tracking-tight text-sm">{isRTL ? "الحضور والغياب" : "Attendance"}</h4>
                    <p className="text-[8px] font-bold text-stone-400 uppercase tracking-widest">{isRTL ? "سجل الحضور والغياب" : "Attendance Log"}</p>
                  </div>
                </div>
                <Badge className="bg-white/10 backdrop-blur-md text-white border border-white/10 rounded-lg text-[8px] font-black px-2 py-0.5 tracking-wider">
                  {isRTL ? "السجل" : "LOG"}
                </Badge>
              </div>

              <div className="relative z-10 my-3">
                <p className="text-[9px] font-bold text-stone-400 uppercase tracking-widest mb-0.5">{isRTL ? "نسبة الحضور العامة" : "Overall Attendance Rate"}</p>
                <p className="text-3xl font-black text-emerald-400 num-en">
                  {attendanceRate === null ? "—" : `${attendanceRate}%`}
                </p>
              </div>

              <div className="relative z-10 flex justify-between items-end">
                <span className="text-[9px] font-bold text-stone-400 uppercase tracking-widest">
                  {attendanceLogs.length === 0
                    ? (isRTL ? "لا توجد سجلات حضور بعد" : "No attendance records yet")
                    : (isRTL ? `حاضر ${attendancePresentDays} · غائب ${attendanceAbsentDays}` : `Present ${attendancePresentDays} · Absent ${attendanceAbsentDays}`)}
                </span>
                <ChevronLeft size={16} className={`text-emerald-400 group-hover:-translate-x-1 transition-transform ${isRTL ? "" : "rotate-180"}`} />
              </div>
            </Card>
          </button>
        </motion.div>
      </div>

      {/* Homework Snapshot */}
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4 }}
        className="mt-8"
      >
        <Card className="relative overflow-hidden bg-white rounded-[40px] shadow-sm border border-stone-100 p-8">
          <div className="absolute -top-24 -left-24 w-64 h-64 bg-teal-50 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -right-24 w-64 h-64 bg-rose-50 rounded-full blur-3xl pointer-events-none" />

          {(() => {
            const savedSubmissions = readStoredObject("edu_submissions");
            const studentIdVal = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
            const isSubmitted = (task) => (savedSubmissions[task.id] || []).some(s => s.studentId === studentIdVal);
            const pendingAssignments = assignments.filter(task => !isSubmitted(task));
            const completedCount = assignments.length - pendingAssignments.length;
            const progressPct = assignments.length > 0 ? Math.round((completedCount / assignments.length) * 100) : 0;
            const featured = pendingAssignments.length > 0 ? pendingAssignments : assignments;

            return (
              <div className="relative z-10">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-7">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center">
                      <ClipboardCheck size={24} />
                    </div>
                    <div>
                      <h4 className="font-serif text-2xl font-black tracking-tight text-stone-900">{isRTL ? "الواجبات المنزلية" : "Homework"}</h4>
                      <p className="text-stone-500 text-xs font-semibold">
                        {assignments.length === 0
                          ? (isRTL ? "لا توجد واجبات مطلوبة منك حالياً." : "You have no homework assigned right now.")
                          : (isRTL ? `لديك ${pendingAssignments.length} واجب بانتظار الحل، و${completedCount} واجب تم تسليمه.` : `You have ${pendingAssignments.length} pending and ${completedCount} submitted.`)}
                      </p>
                    </div>
                  </div>
                  <button onClick={() => navigate("/student-portal?view=homework")} className={`${btnOutline} h-11 px-5 rounded-xl`}>
                    {isRTL ? "عرض جميع الواجبات" : "View All Homework"}
                    <ChevronLeft size={16} className={isRTL ? "" : "rotate-180"} />
                  </button>
                </div>

                {assignments.length === 0 ? (
                  <div className="rounded-3xl border border-dashed border-stone-200 bg-stone-50 p-10 text-center">
                    <FileText className="h-8 w-8 text-stone-300 mx-auto mb-2" />
                    <p className="text-stone-400 text-xs font-bold">{isRTL ? "لا توجد واجبات دراسية حالياً." : "No homework assigned currently."}</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                      <div className="rounded-2xl bg-rose-50 border border-rose-100 p-4 flex items-center gap-3">
                        <div className="h-9 w-9 rounded-xl bg-white text-rose-500 flex items-center justify-center shadow-sm">
                          <Clock size={18} />
                        </div>
                        <div>
                          <p className="text-[9px] font-bold text-stone-400 uppercase tracking-widest">{isRTL ? "بانتظار الحل" : "Pending"}</p>
                          <p className="text-lg font-black text-rose-600 leading-none num-en">{pendingAssignments.length}</p>
                        </div>
                      </div>
                      <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-4 flex items-center gap-3">
                        <div className="h-9 w-9 rounded-xl bg-white text-emerald-600 flex items-center justify-center shadow-sm">
                          <CheckCircle2 size={18} />
                        </div>
                        <div>
                          <p className="text-[9px] font-bold text-stone-400 uppercase tracking-widest">{isRTL ? "تم تسليمه" : "Submitted"}</p>
                          <p className="text-lg font-black text-emerald-600 leading-none num-en">{completedCount}</p>
                        </div>
                      </div>
                      <div className="rounded-2xl bg-stone-50 border border-stone-100 p-4">
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-[9px] font-bold text-stone-400 uppercase tracking-widest">{isRTL ? "نسبة الإنجاز" : "Completion"}</p>
                          <p className="text-xs font-black text-teal-700 num-en">{progressPct}%</p>
                        </div>
                        <div className="h-2.5 bg-stone-200 rounded-full overflow-hidden">
                          <div className="h-full bg-teal-600 rounded-full transition-all duration-500" style={{ width: `${progressPct}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {featured.slice(0, 4).map((task) => {
                        const isDone = isSubmitted(task);
                        return (
                          <button
                            key={task.id}
                            onClick={() => handleStartTask(task)}
                            className="group flex items-center gap-4 p-4 rounded-2xl border border-stone-100 bg-stone-50/60 hover:bg-white hover:shadow-lg hover:border-teal-100 text-start transition-all cursor-pointer"
                          >
                            <div className="h-11 w-11 shrink-0 rounded-xl bg-white text-teal-600 flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                              <FileText size={20} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="font-bold text-sm text-stone-800 truncate group-hover:text-teal-700 transition-colors">{task.title}</p>
                              <div className="flex items-center gap-2 mt-1 text-[10px] font-bold uppercase tracking-widest text-stone-400">
                                <span>{task.subject}</span>
                                <span className="h-1 w-1 rounded-full bg-stone-300" />
                                <span className="flex items-center gap-1 text-rose-500">
                                  <Clock size={10} /> <span className="num-en normal-case">{task.dueDate}</span>
                                </span>
                              </div>
                            </div>
                            {isDone ? (
                              <span className="shrink-0 text-[10px] font-black text-emerald-600 flex items-center gap-1">
                                <CheckCircle2 size={14} /> {isRTL ? "تم" : "Done"}
                              </span>
                            ) : (
                              <span className="shrink-0 h-9 w-9 rounded-full bg-stone-900 text-white flex items-center justify-center group-hover:bg-teal-600 transition-colors">
                                <ChevronLeft size={16} className={isRTL ? "" : "rotate-180"} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </Card>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mt-8">
        {/* Daily Schedule - Left Side */}
        <section className="lg:col-span-8 space-y-8">
          <div className="flex items-center justify-between">
            <h3 className="text-2xl font-serif font-bold text-stone-900">
              {isRTL ? `الجدول الدراسي اليوم (${["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"][new Date().getDay()]})` : `Today's Schedule (${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date().getDay()]})`}
            </h3>
            <button
              onClick={() => setShowScheduleModal(true)}
              className={`${btnOutline} rounded-xl px-4 h-9 text-xs`}
            >
              <Calendar size={14} />
              {isRTL ? "الجدول الأسبوعي الكامل" : "Full Weekly Schedule"}
            </button>
          </div>

          <div className="space-y-4">
            {(() => {
              const daysOfWeekEN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
              const todayDayEN = daysOfWeekEN[new Date().getDay()];
              const todaySchedules = studentSchedules.filter(s => s.day_of_week === todayDayEN)
                .sort((a, b) => (a.start_time || "").localeCompare(b.start_time || ""));

              if (todaySchedules.length === 0) {
                return (
                  <Card className="p-8 text-center bg-stone-50 border border-dashed border-stone-200 rounded-3xl">
                    <Calendar className="h-8 w-8 text-stone-300 mx-auto mb-2" />
                    <p className="text-stone-400 text-xs font-bold">{isRTL ? "لا توجد حصص دراسية مجدولة لليوم." : "No classes scheduled for today."}</p>
                  </Card>
                );
              }

              return todaySchedules.map((session, i) => {
                const now = new Date();
                const currentMins = now.getHours() * 60 + now.getMinutes();
                const [sh, sm] = (session.start_time || "00:00").split(":").map(Number);
                const [eh, em] = (session.end_time || "00:00").split(":").map(Number);
                const startMins = sh * 60 + sm;
                const endMins = eh * 60 + em;
                const isActive = currentMins >= startMins && currentMins <= endMins;

                return (
                  <motion.div
                    key={session.id || i}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.1 * i }}
                    className="group"
                  >
                    <Card className={`p-6 border-none shadow-sm hover:shadow-xl transition-all duration-500 rounded-[32px] flex items-center justify-between ${isActive ? 'ring-4 ring-teal-500/10' : ''}`}>
                      <div className="flex items-center gap-6">
                        <div className={`h-14 w-14 rounded-2xl ${isActive ? 'bg-teal-50 text-teal-600 shadow-lg' : 'bg-stone-50 text-stone-500'} flex flex-col items-center justify-center`}>
                          <Clock size={24} />
                        </div>
                        <div>
                          <h4 className={`text-xl font-black ${isActive ? 'text-teal-600' : 'text-stone-800'}`}>{session.subject_name}</h4>
                          <div className="flex items-center gap-4 mt-1">
                            <span className="text-xs font-bold text-stone-400 flex items-center gap-1"><Clock size={12} /> <span className="num-en">{session.start_time} - {session.end_time}</span></span>
                            <span className="text-xs font-bold text-stone-400 flex items-center gap-1"><GraduationCap size={12} /> {session.teacher_name}</span>
                            {session.room && <span className="text-xs font-bold text-stone-400 flex items-center gap-1 font-serif"><MapPin size={12} /> {session.room}</span>}
                          </div>
                        </div>
                      </div>
                      
                      {isActive ? (
                        <button 
                          onClick={() => window.location.href = `/virtual-classroom/${session.id || 'live'}`}
                          className={`${btnPrimary.split(' ').filter(c => !c.includes('shadow')).join(' ')} bg-teal-600 hover:bg-teal-700 text-white rounded-2xl px-6 h-12`}
                        >
                          <PlayCircle size={18} />
                          {isRTL ? "انضم للحصة" : "Join Class"}
                        </button>
                      ) : (
                        <div className="h-12 w-12 rounded-full border-2 border-stone-100 flex items-center justify-center text-stone-200 group-hover:border-stone-200 group-hover:text-stone-300 transition-colors">
                          <ChevronLeft size={24} className={isRTL ? "" : "rotate-180"} />
                        </div>
                      )}
                    </Card>
                  </motion.div>
                );
              });
            })()}
          </div>

        </section>

        {/* Sidebar - Materials & Activity */}
        <aside className="lg:col-span-4 space-y-8">
          <Card className="p-8 h-full flex flex-col border-none shadow-sm bg-white rounded-[40px]">
            <div className="flex items-center justify-between mb-8">
              <h4 className="font-bold text-stone-900">{isRTL ? "المواد الدراسية" : "Study Materials"}</h4>
              <button
                type="button"
                onClick={() => navigate("/student-portal?view=materials")}
                className="text-teal-600 hover:text-teal-700 hover:bg-teal-50 font-bold px-3 py-1 rounded-xl cursor-pointer transition-colors"
              >
                {isRTL ? "عرض الكل" : "View All"}
              </button>
            </div>

            <div className="space-y-6">
              {sidebarMaterials.length === 0 ? (
                <p className="text-center py-6 text-stone-400 text-xs font-semibold">
                  {isRTL ? "لا توجد مواد دراسية متاحة حالياً." : "No study materials available yet."}
                </p>
              ) : (
                sidebarMaterials.map((m, i) => (
                  <div
                    key={m.id || i}
                    onClick={() => openStudyMaterial(m)}
                    className="flex items-center gap-4 group cursor-pointer"
                  >
                    <div className="h-12 w-12 shrink-0 rounded-2xl bg-stone-50 flex items-center justify-center text-stone-400 group-hover:bg-teal-50 group-hover:text-teal-600 transition-all duration-300">
                      <FileText size={24} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h5 className="text-sm font-bold text-stone-800 group-hover:text-teal-700 transition-colors truncate">{m.title}</h5>
                      <p className="text-[10px] font-bold text-stone-400 uppercase tracking-widest truncate">{m.subject_name}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); openStudyMaterial(m); }}
                      className={`${btnOutline} rounded-full gap-1 text-xs shrink-0`}
                    >
                      <ChevronLeft size={14} className={isRTL ? "" : "rotate-180"} />
                      {t("common.open", language) || "فتح"}
                    </button>
                  </div>
                ))
              )}
            </div>
          </Card>

        </aside>
      </div>

      {/* Action cards — one aligned row so all three share the same top and height */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-8 items-stretch">
        {(() => {
          const savedSubmissions = readStoredObject("edu_submissions");
          const studentIdVal = localStorage.getItem("portal_user_id") || FALLBACK_STUDENT_ID;
          const unsolvedCount = assignments.filter(task => {
            const asmSubs = savedSubmissions[task.id] || [];
            return !asmSubs.some(s => s.studentId === studentIdVal);
          }).length;

          return (
            <Card
              onClick={() => window.location.href = "/student-portal?view=homework"}
              className="p-8 h-full flex flex-col border-none shadow-sm bg-gradient-to-br from-rose-500 to-rose-600 text-white rounded-[40px] relative overflow-hidden group cursor-pointer"
            >
              <div className="relative z-10 flex flex-col h-full">
                <div className="flex justify-between items-start">
                  <FileText className="mb-4 text-rose-200" size={32} />
                  {unsolvedCount > 0 && (
                    <Badge className="bg-white text-rose-600 border-none rounded-full px-3 py-1 font-black text-xs animate-bounce shadow-md">
                      {isRTL ? `${unsolvedCount} جديد` : `${unsolvedCount} New`}
                    </Badge>
                  )}
                </div>
                <h4 className="text-2xl font-serif font-bold mb-2">{isRTL ? "الواجبات المنزلية" : "Homework"}</h4>
                <p className="text-rose-100/70 text-sm mb-6">{isRTL ? "تصفح وحل الواجبات والاختبارات المنزلية المرسلة من المعلمين." : "Browse and solve learning assignments assigned by your teachers."}</p>
                <div className="mt-auto flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-rose-200">{isRTL ? "انقر للمتابعة" : "Click to continue"}</span>
                  <div className="h-10 w-10 rounded-full bg-white/20 flex items-center justify-center group-hover:scale-125 transition-transform">
                    <ArrowUpRight size={20} />
                  </div>
                </div>
              </div>
              <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-white/5 rounded-full blur-2xl" />
            </Card>
          );
        })()}

        <Card className="p-8 h-full flex flex-col border-none shadow-sm bg-gradient-to-br from-amber-500 to-amber-600 text-white rounded-[40px] relative overflow-hidden group cursor-pointer">
          <div className="relative z-10 flex flex-col h-full">
            <Award className="mb-4 text-amber-200" size={32} />
            <h4 className="text-2xl font-serif font-bold mb-2">{isRTL ? "الإنجازات القادمة" : "Upcoming Badges"}</h4>
            <p className="text-amber-100/70 text-sm mb-6">{isRTL ? "أكمل ٣ دروس أخرى للحصول على وسام 'الباحث العلمي'." : "Complete 3 more lessons to get 'Scientific Researcher' badge."}</p>
            <div className="mt-auto flex items-center justify-between">
              <Progress value={75} className="h-2 w-32 bg-white/20" />
              <div className="h-10 w-10 rounded-full bg-white/20 flex items-center justify-center group-hover:scale-125 transition-transform">
                <Sparkles size={20} />
              </div>
            </div>
          </div>
          <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-white/5 rounded-full blur-2xl" />
        </Card>

        <Card className="p-8 h-full flex flex-col border-none shadow-sm bg-stone-900 text-white rounded-[40px] relative overflow-hidden">
          <div className="relative z-10 flex flex-col h-full text-center">
            <div className="h-20 w-20 rounded-full bg-white/10 mx-auto flex items-center justify-center mb-6">
              <Trophy size={40} className="text-yellow-400" />
            </div>
            <h4 className="text-xl font-serif font-bold mb-2">{isRTL ? "هل أنت جاهز للاختبار؟" : "Ready for the Quiz?"}</h4>
            <p className="text-stone-400 text-xs mb-8">
              {isHomeworkLoading
                ? (isRTL ? "جارٍ تحميل اختباراتك..." : "Loading your quizzes...")
                : scienceExam
                  ? `${scienceExam.title}${scienceExam.subject ? ` • ${scienceExam.subject}` : ""}${scienceExam.total_points ? ` • ${scienceExam.total_points} ${isRTL ? "درجة" : "pts"}` : ""}`
                  : (isRTL ? "اختبر معلوماتك اليوم واربح نقاطاً إضافية!" : "Test your knowledge today and win extra points!")}
            </p>
            {scienceExam?.is_submitted && (
              <p className="text-[11px] font-bold text-emerald-300 mb-4">
                {isRTL
                  ? `تم التسليم • الدرجة: ${scienceExam.submission?.score ?? "بانتظار التصحيح"}`
                  : `Submitted • Score: ${scienceExam.submission?.score ?? "pending grading"}`}
              </p>
            )}
            <button
              onClick={startReadyQuiz}
              disabled={isHomeworkLoading}
              className="mt-auto w-full bg-white text-stone-900 hover:bg-stone-100 rounded-2xl h-12 font-bold shadow-xl cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {scienceExam?.is_submitted
                ? (isRTL ? "عرض حالة الاختبار" : "View Quiz Result")
                : (isRTL ? "ابدأ الآن" : "Start Now")}
            </button>
          </div>
          {/* Decorative pattern */}
          <div className="absolute top-0 left-0 w-full h-full opacity-5 pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '20px 20px' }} />
        </Card>
      </div>
            </>
          )}
        </div>
      </main>

      <Dialog open={!!readyExam} onOpenChange={(open) => { if (!open) setReadyExam(null); }}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto rounded-[32px] p-6" dir={isRTL ? "rtl" : "ltr"}>
          <DialogHeader className="mb-4">
            <DialogTitle className="font-serif font-black text-xl text-stone-900">
              {isRTL ? "أداء الاختبار" : "Take the quiz"}
            </DialogTitle>
          </DialogHeader>
          {readyExam && (
            <ExamRunner
              item={readyExam}
              kind="exam"
              studentName={student?.full_name || student?.name || ""}
              studentId={student?.id || studentId}
              isRTL={isRTL}
              onClose={() => setReadyExam(null)}
              onDone={() => {
                setReadyExam(null);
                queryClient.invalidateQueries({ queryKey: ["student-portal-homework", studentId] });
                queryClient.invalidateQueries({ queryKey: ["student-profile", studentId] });
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showScheduleModal} onOpenChange={setShowScheduleModal}>
        <DialogContent className="max-w-4xl rounded-[32px] p-6 max-h-[85vh] overflow-y-auto" dir={isRTL ? "rtl" : "ltr"}>
          <DialogHeader className="">
            <DialogTitle className="font-serif font-black text-xl text-stone-900 mb-4 flex items-center gap-2">
              <Calendar className="text-primary h-5 w-5" />
              {isRTL ? `الجدول الدراسي الأسبوعي - الصف ${student.grade || ""}` : `Weekly Academic Schedule - Grade ${student.grade || ""}`}
            </DialogTitle>
          </DialogHeader>
          <VisualSchedule classes={studentSchedules} tasks={studentTasks} />
        </DialogContent>
      </Dialog>

      <Dialog open={showFormModal} onOpenChange={setShowFormModal}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto rounded-[32px] p-6 text-right" dir={isRTL ? "rtl" : "ltr"}>
          {selectedAsm && (
            <div className="space-y-6">
              <DialogHeader className="border-b border-stone-100 pb-4">
                <div className="flex items-center gap-3 justify-start">
                  <div className="h-10 w-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
                    <BookOpen size={20} />
                  </div>
                  <div>
                    <DialogTitle className="font-serif font-black text-xl text-stone-900">
                      {selectedAsm.title}
                    </DialogTitle>
                    <p className="text-xs text-stone-400 mt-1">
                      {isRTL ? `المادة: ${selectedAsm.subject} · الدرجات: ${selectedAsm.points}` : `Subject: ${selectedAsm.subject} · Points: ${selectedAsm.points}`}
                    </p>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-6 mt-4">
                {getAssignmentQuestions(selectedAsm).length === 0 ? (
                  <Card className="p-8 text-center bg-stone-50 border border-dashed border-stone-200 rounded-2xl">
                    <FileText size={32} className="mx-auto mb-3 text-stone-300" />
                    <p className="text-sm font-bold text-stone-500">
                      {isRTL ? "هذا الواجب لا يحتوي على أسئلة." : "This assignment has no questions."}
                    </p>
                  </Card>
                ) : getAssignmentQuestions(selectedAsm).map((q, idx) => (
                  <Card key={q.id} className="p-6 bg-stone-50/50 border-none rounded-2xl space-y-3">
                    <Label className="font-bold text-stone-800 text-sm flex gap-1.5 justify-start">
                      <span>{idx + 1}.</span>
                      <span>{q.text}</span>
                      <span className="text-[10px] font-bold text-teal-600">({q.points} {isRTL ? "نقاط" : "pts"})</span>
                    </Label>

                    {/* MCQ Option */}
                    {q.type === "mcq" && (
                      <div className="grid grid-cols-1 gap-2 pt-2">
                        {(Array.isArray(q.options) ? q.options : []).map((opt, oIdx) => (
                          <label htmlFor="field-studentportal-input-2" key={oIdx} className={`flex items-center gap-3 p-2 rounded-lg transition-colors border border-transparent ${isViewOnly ? 'opacity-70' : 'cursor-pointer hover:bg-white hover:border-stone-100'}`}>
                            <input id="field-studentportal-input-2" aria-label="input 2" 
                              type="radio" 
                              name={q.id}
                              value={opt}
                              checked={answers[q.id] === opt}
                              onChange={e => !isViewOnly && setAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                              disabled={isViewOnly}
                              className="h-4 w-4 text-teal-600 focus:ring-teal-500 border-stone-300 disabled:opacity-50"
                            />
                            <span className="text-xs font-semibold text-stone-700">{opt}</span>
                          </label>
                        ))}
                      </div>
                    )}

                    {/* Checkbox Option */}
                    {q.type === "checkbox" && (
                      <div className="grid grid-cols-1 gap-2 pt-2">
                        {(Array.isArray(q.options) ? q.options : []).map((opt, oIdx) => (
                          <label htmlFor="field-studentportal-input-1" key={oIdx} className={`flex items-center gap-3 p-2 rounded-lg transition-colors border border-transparent ${isViewOnly ? 'opacity-70' : 'cursor-pointer hover:bg-white hover:border-stone-100'}`}>
                            <input id="field-studentportal-input-1" name="input_1" aria-label="input 1" 
                              type="checkbox"
                              checked={(answers[q.id] || []).includes(opt)}
                              onChange={e => !isViewOnly && handleCheckboxChange(q.id, opt, e.target.checked)}
                              disabled={isViewOnly}
                              className="h-4 w-4 text-teal-600 focus:ring-teal-500 border-stone-300 rounded disabled:opacity-50"
                            />
                            <span className="text-xs font-semibold text-stone-700">{opt}</span>
                          </label>
                        ))}
                      </div>
                    )}

                    {/* Short Answer */}
                    {q.type === "short" && (
                      <Input 
                        value={answers[q.id] || ""}
                        onChange={e => !isViewOnly && setAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                        disabled={isViewOnly}
                        className="h-10 rounded-xl border-stone-200 font-semibold focus-visible:ring-teal-200 bg-white disabled:opacity-70"
                        placeholder={isRTL ? "اكتب إجابتك القصيرة هنا..." : "Enter your short answer here..."}
                      />
                    )}

                    {/* Paragraph */}
                    {q.type === "paragraph" && (
                      <Textarea 
                        value={answers[q.id] || ""}
                        onChange={e => !isViewOnly && setAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                        disabled={isViewOnly}
                        rows={3}
                        className="rounded-xl border-stone-200 font-semibold focus-visible:ring-teal-200 bg-white disabled:opacity-70"
                        placeholder={isRTL ? "اكتب إجابتك بالتفصيل هنا..." : "Write your essay answer in detail here..."}
                      />
                    )}
                  </Card>
                ))}
              </div>

              {!isViewOnly && getAssignmentQuestions(selectedAsm).length > 0 && (
                <button 
                  onClick={handleSubmitAnswers}
                  disabled={isSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-2xl text-sm font-semibold transition-all bg-teal-600 text-white hover:bg-teal-700 h-12 cursor-pointer shadow-lg shadow-teal-100 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 size={16} />
                  <span>{isRTL ? "إرسال وتسليم الواجب" : "Submit Assignment"}</span>
                </button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}