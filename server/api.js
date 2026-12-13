import { neon } from './db_compat.js';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import { Server as SocketIOServer } from 'socket.io';
dotenv.config();

// Token signing key. There is deliberately no built-in default: a secret that
// lives in the repo is a public secret, and the founder token *is* the auth
// boundary (see isFounderUser) - it gates every support ticket. A missing key
// therefore means:
//   production -> refuse to boot, loudly and immediately
//   elsewhere  -> a throwaway per-process key, so the failure mode is
//                 "sessions reset on restart", never "anyone can sign in as founder"
const JWT_SECRET = resolveJwtSecret();

function resolveJwtSecret() {
  const fromEnv = process.env.JWT_SECRET;
  if (fromEnv) {
    if (fromEnv.length < 32) {
      console.warn(`[auth] JWT_SECRET is only ${fromEnv.length} chars. It still signs tokens, but a short key is far easier to brute-force. Generate a real one: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`);
    }
    return fromEnv;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'JWT_SECRET is not set. Refusing to start: signing tokens with a built-in ' +
      'default would let anyone forge a founder session and read every support ' +
      'ticket. Generate a key (node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))") ' +
      'and set it in the environment - render.yaml already expects this key.'
    );
  }
  console.warn(
    '[auth] JWT_SECRET is not set. Generated a key for this process only - every ' +
    'restart will sign everyone out. Copy .env (or create one) with a real ' +
    'JWT_SECRET to make sessions stable across restarts.'
  );
  return randomBytes(48).toString('base64url');
}

function hashPassword(password) {
  if (!password) return '';
  return bcrypt.hashSync(password, 10);
}

/**
 * Generate a secure random password for new user registrations.
 * Uses crypto.randomBytes for cryptographically secure randomness.
 * Format: 8 characters (mixed case alphanumeric) - easy to communicate but secure.
 */
function generateSecurePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(8);
  let password = '';
  for (let i = 0; i < 8; i++) {
    password += chars[bytes[i] % chars.length];
  }
  return password;
}

// ── Phase 1 security: real founder auth (JWT role=founder). No forgeable headers. ──
function getBearerUser(req) {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  try { return jwt.verify(h.split(' ')[1], JWT_SECRET); } catch { return null; }
}
function isFounderUser(req) {
  const u = getBearerUser(req);
  return u && u.role === 'founder' ? u : null;
}
// Teachers log in either with their row UUID (school teachers) or with their
// independent id ("IND-…"). Recorded-video ownership is stored as the UUID, so
// the JWT identity has to be resolved before it can be compared/forced.
async function resolveTeacherUuid(user) {
  if (!user || user.role !== 'teacher') return null;
  const uid = String(user.id || '');
  if (!uid) return null;
  if (uid.startsWith('IND-')) {
    const rows = await dbQuery(`SELECT id FROM teachers WHERE independent_teacher_id = $1 LIMIT 1`, [uid]);
    return rows.length > 0 ? rows[0].id : null;
  }
  return uid;
}
// Targeting payload for teacher_youtube_videos. `target_classes` is JSONB and
// must reach Postgres as text (a JS array is serialised as a Postgres array and
// the insert/update would fail on the type mismatch).
async function normaliseVideoTargets(body, isNew) {
  if (isNew && body.target_type === undefined) body.target_type = 'all';
  if (body.target_type !== undefined) {
    const targetType = String(body.target_type || 'all').trim() || 'all';
    body.target_type = targetType;
    if (targetType !== 'student') {
      body.target_student_id = null;
      body.target_student_name = null;
    }
    if (targetType !== 'classes') body.target_classes = '[]';
  }
  if (body.target_student_id === '') body.target_student_id = null;
  if (body.target_classes !== undefined && body.target_classes !== null) {
    if (Array.isArray(body.target_classes)) {
      body.target_classes = JSON.stringify(body.target_classes);
    } else if (typeof body.target_classes === 'string') {
      const raw = body.target_classes.trim();
      if (raw.startsWith('[')) {
        try { JSON.parse(raw); } catch { body.target_classes = '[]'; }
      } else {
        body.target_classes = JSON.stringify(raw ? [raw] : []);
      }
    }
  } else if (body.target_classes === null) {
    body.target_classes = '[]';
  }
}
// Ownership check shared by PUT/DELETE on recorded videos.
async function loadVideoForWrite(entityId) {
  const rows = await dbQuery(`SELECT teacher_id, school_id FROM teacher_youtube_videos WHERE id = $1`, [entityId]);
  return rows.length > 0 ? rows[0] : null;
}
async function canManageVideo(req, row, tenantId) {  const role = req.user?.role;
  if (role === 'founder') return true;
  if (role === 'teacher') {
    const ownerUuid = await resolveTeacherUuid(req.user);
    return !!ownerUuid && String(row.teacher_id) === String(ownerUuid);
  }
  if (role === 'admin' || role === 'school_admin') {
    return !tenantId || !row.school_id || String(row.school_id) === String(tenantId);
  }
  return false;
}
// ── الرقم المدرسي: تسلسل مستقل لكل مدرسة ──
// كل مدرسة لها أرقامها الخاصة (STU-0001, STU-0002, ...) ولا يؤثر عليها طلاب المدارس الأخرى.
function parseSchoolStudentNum(studentId) {
  const m = String(studentId || '').match(/(\d+)/);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  return isNaN(n) ? 0 : n;
}
async function getNextSchoolStudentId(schoolId) {
  try {
    const rows = schoolId
      ? await dbQuery(`SELECT student_id FROM students WHERE school_id = $1`, [schoolId])
      : await dbQuery(`SELECT student_id FROM students WHERE school_id IS NULL`);
    let maxNum = 0;
    for (const r of rows || []) {
      const n = parseSchoolStudentNum(r.student_id);
      if (n > maxNum) maxNum = n;
    }
    return `STU-${String(maxNum + 1).padStart(4, '0')}`;
  } catch { return `STU-0001`; }
}
async function isSchoolStudentIdTaken(schoolId, studentId, excludeId = null) {
  try {
    const sid = String(studentId || '').trim();
    if (!sid) return false;
    const rows = schoolId
      ? await dbQuery(`SELECT id FROM students WHERE school_id = $1 AND student_id = $2 LIMIT 1`, [schoolId, sid])
      : await dbQuery(`SELECT id FROM students WHERE school_id IS NULL AND student_id = $1 LIMIT 1`, [sid]);
    if (rows.length === 0) return false;
    if (excludeId && String(rows[0].id) === String(excludeId)) return false;
    return true;
  } catch { return false; }
}
// Constant-time string compare (avoids timing leaks on env secrets)
function safeEqualStr(a, b) {
  const sa = String(a || ''), sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

// ── Feature access: check if a school's plan includes a specific feature ──
async function schoolHasFeature(schoolId, featureKey) {
  try {
    const rows = await dbQuery(
      `SELECT tf.enabled FROM tier_features tf
       JOIN schools s ON s.plan = tf.tier
       WHERE s.id = $1 AND tf.feature_key = $2 AND tf.enabled = true`,
      [schoolId, featureKey]
    );
    return rows.length > 0;
  } catch { return false; }
}

// ── Feature gate middleware: returns 403 if school lacks the feature ──
function requireFeature(featureKey) {
  return async (req, res, next) => {
    const schoolId = req.user?.school_id || req.headers["x-school-id"] || req.query?.school_id;
    if (!schoolId) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ error: "school_id required" }));
    }
    const has = await schoolHasFeature(schoolId, featureKey);
    if (!has) {
      res.statusCode = 403;
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ error: "Feature not available in your plan", feature: featureKey }));
    }
    return next ? next() : true;
  };
}

let sql = null;
let studyMaterialsSchemaReady = Promise.resolve(true);
let teacherSchemaReady = Promise.resolve(true);
let studentUsernameSchemaReady = Promise.resolve(true);

const ENV_DATABASE_URL = (process.env.DATABASE_URL || "").trim();
if (!ENV_DATABASE_URL) console.error('[neon] CRITICAL: DATABASE_URL is not configured. Set it in Render environment variables.');
if (ENV_DATABASE_URL) {
  sql = neon(ENV_DATABASE_URL);
  sql.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`).catch(()=>{});
  // Auto-create parent_link_requests table
  sql`
    CREATE TABLE IF NOT EXISTS parent_link_requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      parent_email TEXT NOT NULL,
      parent_name TEXT,
      student_id TEXT NOT NULL,
      student_name TEXT,
      relationship TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
      console.log('[neon] parent_link_requests table verified/created');
    }).catch(err => {
      console.error('[neon] failed to verify/create parent_link_requests table:', err.message);
    });

  // Auto-create visitors table
  sql`
    CREATE TABLE IF NOT EXISTS visitors (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      visitor_name TEXT NOT NULL,
      reason TEXT,
      check_in_time TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      check_out_time TIMESTAMP WITH TIME ZONE,
      status TEXT NOT NULL DEFAULT 'checked_in',
      recorded_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] visitors table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create visitors table:', err.message);
  });

  // Auto-create virtual_sessions table
  sql`
    CREATE TABLE IF NOT EXISTS virtual_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      teacher_id TEXT,
      teacher_name TEXT,
      subject_id UUID,
      subject_name TEXT,
      room_name TEXT UNIQUE NOT NULL,
      scheduled_at TIMESTAMP WITH TIME ZONE,
      started_at TIMESTAMP WITH TIME ZONE,
      ended_at TIMESTAMP WITH TIME ZONE,
      status TEXT NOT NULL DEFAULT 'scheduled',
      meet_link TEXT,
      meeting_url TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] virtual_sessions table verified/created');
    sql`ALTER TABLE virtual_sessions ADD COLUMN IF NOT EXISTS grade TEXT`.catch(() => {});
    // Live-class meeting link shared by the teacher and sent to students.
    sql`ALTER TABLE virtual_sessions ADD COLUMN IF NOT EXISTS meet_link TEXT`.catch(() => {});
    sql`ALTER TABLE virtual_sessions ADD COLUMN IF NOT EXISTS meeting_url TEXT`.catch(() => {});
  }).catch(err => {
    console.error('[neon] failed to verify/create virtual_sessions table:', err.message);
  });

  // Auto-create support_tickets table (الدعم الفني — تذاكر الدعم الموحدة)
  sql`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id TEXT,
      user_type TEXT,
      user_id TEXT,
      user_name TEXT,
      user_email TEXT,
      subject TEXT NOT NULL,
      category TEXT,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      founder_reply TEXT,
      replied_at TIMESTAMP WITH TIME ZONE,
      resolved_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
      console.log('[neon] support_tickets table verified/created');
      sql`CREATE INDEX IF NOT EXISTS idx_support_tickets_school ON support_tickets (school_id);`.catch(()=>{});
      sql`CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets (status);`.catch(()=>{});
      sql`CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets (user_id);`.catch(()=>{});
      sql`CREATE INDEX IF NOT EXISTS idx_support_tickets_created ON support_tickets (created_at DESC);`.catch(()=>{});
    }).catch(err => {
      console.error('[neon] failed to verify/create support_tickets table:', err.message);
    });

  // Auto-create session_participants table
  sql`
    CREATE TABLE IF NOT EXISTS session_participants (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id UUID NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT,
      role TEXT NOT NULL,
      joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      left_at TIMESTAMP WITH TIME ZONE,
      attendance_minutes INTEGER DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] session_participants table verified/created');
    // Alter table to support mic, video, hand-raising and screen sharing synchronization
    sql`
      ALTER TABLE session_participants 
      ADD COLUMN IF NOT EXISTS hand_raised BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS mic_active BOOLEAN DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS video_active BOOLEAN DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS screen_sharing BOOLEAN DEFAULT FALSE;
    `.catch(err => console.error('[neon] failed to alter session_participants:', err.message));
  }).catch(err => {
    console.error('[neon] failed to verify/create session_participants table:', err.message);
  });

  // Auto-create landing_content table
  sql`
    CREATE TABLE IF NOT EXISTS landing_content (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      content_key TEXT UNIQUE NOT NULL,
      value_ar TEXT DEFAULT '',
      value_en TEXT DEFAULT '',
      content_type TEXT DEFAULT 'text',
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    console.log('[neon] landing_content table verified/created');
    // Seed default content if empty
    const existing = await sql`SELECT COUNT(*) as cnt FROM landing_content`.catch(()=>[{cnt:0}]);
    if (existing[0] && Number(existing[0].cnt) === 0) {
      const seeds = [
        ['hero_badge', 'نظام شامل لإدارة المدارس الذكية', 'All-in-one Smart School Management', 'text'],
        ['hero_title_1', 'منصة المدارس ', 'Manage your school', 'text'],
        ['hero_title_highlight', 'الإلكترونية', 'smartly', 'text'],
        ['hero_title_2', ' المدرسة الإلكترونية ', 'from one place', 'text'],
        ['hero_desc', 'منصة EduTrack تغطي النتائج والشهادات السودانية، شؤون الطلاب، الرسوم، الحضور، والمزيد — بواجهة عربية احترافية وطباعة بجودة الوزارة.', 'EduTrack covers results & Sudanese certificates, students, fees, attendance and more — with Arabic UI and ministry-grade print.', 'text'],
        ['hero_cta', 'طلب نسخة تجريبية', 'Request Demo', 'text'],
        ['hero_trust_1', 'دعم فني مخصص', 'Local support', 'text'],
        ['hero_trust_2', 'آمن ومشفّر', 'Secure', 'text'],
        ['hero_slide_1_img', 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['hero_slide_1_caption', 'أثناء الدرس المباشر', 'During live lesson', 'text'],
        ['hero_slide_2_img', 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['hero_slide_2_caption', 'العمل الجماعي في الفصل', 'Group work in class', 'text'],
        ['hero_slide_3_img', 'https://images.unsplash.com/photo-1588072432836-e10032774350?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['hero_slide_3_caption', 'أثناء أداء الواجب', 'Doing homework', 'text'],
        ['hero_slide_4_img', 'https://images.unsplash.com/photo-1516534775068-ba3e7458af70?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['hero_slide_4_caption', 'المراجعة والتحضير', 'Review & preparation', 'text'],
        ['features_title', 'مميزات المنصة', 'Platform Features', 'text'],
        ['features_desc', 'كل ما تحتاجه المدرسة السودانية في مكان واحد', 'Everything a Sudanese school needs in one place', 'text'],
        ['feature_1_title', 'طباعة النتائج  ', 'Sudanese Results & Certificates', 'text'],
        ['feature_1_desc', 'كشف درجات أفقي وعمودي مطابق  مع طباعة احترافية وختم وتقديرات.', 'Landscape & portrait marksheets per Sudanese standards with professional print.', 'text'],
        ['feature_1_longDesc', 'نظام متكامل لإدارة نتائج الطلاب . يدعم الكشف الأفقي البانورامي والشهادة العمودية الرسمية مع تفقيط الدرجات، حساب النسبة والتقدير تلقائياً، وطباعة احترافية بجودة الوزارة تشمل الختم والشعار والحدود المزخرفة.', 'Complete results management per Sudanese Ministry standards. Supports landscape marksheet and portrait certificate with tafqeet, auto percentage and grade, and ministry-grade print.', 'text'],
        ['feature_1_points', 'كشف أفقي وعمودي بأبعاد A4 دقيقة|تفقيط تلقائي وحساب النسبة والتقدير|طباعة بجودة عالية |أرشيف نتائج وبحث سريع', 'Landscape & portrait A4 precise|Auto tafqeet and grade|Ministry-grade print with logo & stamp|Archive and quick search', 'text'],
        ['feature_1_img1', 'https://images.unsplash.com/photo-1588072432836-e10032774350?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_1_img2', 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_2_title', 'شؤون الطلاب', 'Student Affairs', 'text'],
        ['feature_2_desc', 'تسجيل، ملفات أكاديمية، أرشيف، وإدارة شاملة لبيانات الطلاب.', 'Enrollment, academic files, archive and full student data management.', 'text'],
        ['feature_2_longDesc', 'إدارة شاملة لدورة حياة الطالب من التسجيل وحتى الأرشفة. يشمل تسجيل الطلاب الجدد، إدارة الملفات الأكاديمية، الأرشيف الرقمي، البحث المتقدم، وربط الطلاب بالصفوف والشعب مع إمكانية الاستيراد الجماعي.', 'Full student lifecycle from enrollment to archive. Includes new registration, academic files, digital archive and advanced search.', 'text'],
        ['feature_2_points', 'تسجيل فردي وجماعي|ملفات أكاديمية منظمة|أرشيف رقمي آمن|بحث وفلترة متقدمة', 'Individual & bulk enrollment|Organized academic files|Secure digital archive|Advanced search', 'text'],
        ['feature_2_img1', 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_2_img2', 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_3_title', 'الرسوم المالية', 'Fees & Finance', 'text'],
        ['feature_3_desc', 'هيكلة رسوم، محافظ، مدفوعات، إيرادات ومصروفات بتقارير دقيقة.', 'Fee structures, wallets, payments and accurate financial reports.', 'text'],
        ['feature_3_longDesc', 'نظام مالي متكامل لإدارة رسوم الطلاب، المحافظ الإلكترونية، المدفوعات والإيصالات، مع متابعة الإيرادات والمصروفات وتقارير مالية دقيقة تساعد الإدارة في اتخاذ القرار.', 'Integrated financial system for fees, wallets, payments and receipts with revenue/expense tracking.', 'text'],
        ['feature_3_points', 'هيكلة رسوم مرنة|محافظ طلاب إلكترونية|إيصالات ومدفوعات فورية|تقارير إيرادات ومصروفات', 'Flexible fee structures|Student e-wallets|Instant receipts & payments|Revenue/expense reports', 'text'],
        ['feature_3_img1', 'https://images.unsplash.com/photo-1554224155-6726b3196a58?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_3_img2', 'https://images.unsplash.com/photo-1579621970563-ebec7560ff3e?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_4_title', 'الحضور والغياب', 'Attendance', 'text'],
        ['feature_4_desc', 'تتبع يومي وأسبوعي للحضور مع سجلات وتحليلات.', 'Daily & weekly attendance tracking with logs and analytics.', 'text'],
        ['feature_4_longDesc', 'متابعة دقيقة لحضور الطلاب والمعلمين يومياً وأسبوعياً مع سجلات مفصلة، تنبيهات للغياب المتكرر، وتحليلات تساعد في تحسين الانضباط ومتابعة أولياء الأمور.', 'Precise daily & weekly attendance for students and teachers with logs and analytics.', 'text'],
        ['feature_4_points', 'تسجيل يومي وأسبوعي|تنبيهات غياب|تقارير حضور مفصلة|ربط مع أولياء الأمور', 'Daily & weekly logs|Absence alerts|Detailed reports|Parent linkage', 'text'],
        ['feature_4_img1', 'https://images.unsplash.com/photo-1509062522246-3755977927d?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_4_img2', 'https://images.unsplash.com/photo-1516534775068-ba3e7458af70?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_5_title', 'الأمان وسجلات التدقيق', 'Security & Audit', 'text'],
        ['feature_5_desc', 'صلاحيات دقيقة، سجل تدقيق كامل، وتشفير لحماية البيانات.', 'Fine-grained permissions, full audit log and data encryption.', 'text'],
        ['feature_5_longDesc', 'حماية متكاملة للبيانات مع صلاحيات دقيقة لكل دور (مدير، معلم، طالب...)، سجل تدقيق يوثق كل عملية، وتشفير كامل للبيانات الحساسة لضمان الخصوصية والامتثال.', 'Complete data protection with role permissions, full audit log and encryption.', 'text'],
        ['feature_5_points', 'صلاحيات لكل دور|سجل تدقيق شامل|تشفير البيانات|نسخ احتياطي آمن', 'Role-based permissions|Full audit log|Data encryption|Secure backup', 'text'],
        ['feature_5_img1', 'https://images.unsplash.com/photo-1563013544-824ae1b704d3?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_5_img2', 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_6_title', 'التقارير والتحليلات', 'Reports & Analytics', 'text'],
        ['feature_6_desc', 'لوحات متابعة، تقارير مالية وأكاديمية لدعم القرار.', 'Dashboards and academic/financial reports for decision making.', 'text'],
        ['feature_6_longDesc', 'لوحات تحكم تفاعلية وتقارير ذكية تعرض الأداء الأكاديمي والمالي في رسوم بيانية واضحة، مع إمكانية التصدير والمشاركة لدعم قرارات الإدارة بسرعة ودقة.', 'Interactive dashboards and smart reports with clear charts for academic and financial performance.', 'text'],
        ['feature_6_points', 'لوحات تفاعلية|رسوم بيانية واضحة|تصدير PDF/Excel|تحليلات تنبؤية', 'Interactive dashboards|Clear charts|PDF/Excel export|Predictive analytics', 'text'],
        ['feature_6_img1', 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['feature_6_img2', 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?q=80&w=800&auto=format&fit=crop', '', 'image'],
        ['school_cta_badge', 'بوابة المدرسة', 'School Portal', 'text'],
        ['school_cta_title', 'أدر مدرستك بالكامل — نتائج، رسوم، حضور، وتقارير', 'Manage your entire school — results, fees, attendance & reports', 'text'],
        ['school_cta_desc', 'لوحة تحكم شاملة للمديرين: إدارة الطلاب والمعلمين، النتائج والشهادات السودانية، الرسوم المالية، الحضور والغياب، والتقارير الذكية. كل ما تحتاجه لإدارة مدرستك في مكان واحد.', 'Comprehensive admin dashboard: manage students & teachers, Sudanese results & certificates, financial fees, attendance, and smart reports. Everything you need in one place.', 'text'],
        ['school_cta_cta', 'طلب نسخة تجريبية', 'Request Demo', 'text'],
        ['school_cta_whatsapp', 'استفسار عبر الواتساب', 'WhatsApp Inquiry', 'text'],
        ['whatsapp_title', 'تواصل سريع عبر واتساب', 'Quick WhatsApp Contact', 'text'],
        ['whatsapp_desc', 'رد فوري من فريق EduTrack على الرقم الموحد', 'Instant reply from EduTrack team', 'text'],
        ['whatsapp_cta', 'فتح واتساب', 'Open WhatsApp', 'text'],
        ['footer_desc', 'منصة سودانية ذكية لإدارة المدارس — نتائج، رسوم، حضور، ومتابعة شاملة بواجهة عربية وطباعة وزارية.', 'Smart Sudanese school management — results, fees, attendance and full follow-up with Arabic UI and ministry-grade print.', 'text'],
        ['footer_links_title', 'روابط سريعة', 'Quick Links', 'text'],
        ['footer_link_1', 'مميزات المنصة', 'Features', 'text'],
        ['footer_link_2', 'الباقات والأسعار', 'Pricing', 'text'],
        ['footer_link_3', 'طلب اشتراك مدرسة', 'Register School', 'text'],
        ['footer_link_4', 'تواصل مباشر واتساب', 'WhatsApp', 'text'],
        ['footer_contact_title', 'تواصل معنا', 'Contact Us', 'text'],
        ['footer_location', 'الخرطوم، السودان — دعم فني', 'Khartoum, Sudan — Local support', 'text'],
        ['footer_social_title', 'تابعنا', 'Follow Us', 'text'],
        ['footer_follow_desc', 'تابع آخر التحديثات والعروض على صفحاتنا الرسمية.', 'Follow our official pages for updates and offers.', 'text'],
        ['footer_secure', 'آمن ومشفّر', 'Secure & Encrypted', 'text'],
        ['nav_features', 'مميزات المنصة', 'Features', 'text'],
        ['nav_pricing', 'الباقات والأسعار', 'Pricing', 'text'],
        ['nav_contact', 'تواصل معنا', 'Contact', 'text'],
        ['nav_whatsapp', 'استفسار واتساب', 'WhatsApp', 'text'],
        ['nav_cta', 'طلب نسخة تجريبية', 'Request Demo', 'text'],
        ['pricing_monthly_price', '49,000', '49,000', 'text'],
        ['pricing_yearly_price', '350,000', '350,000', 'text'],
        ['pricing_currency', 'ج.س', 'EGP', 'text'],
        ['pricing_trial_badge', 'شهر مجاني', '1 MONTH FREE', 'text'],
        ['pricing_discount_badge', '41% OFF', '41% OFF', 'text'],
      ];
      for (const [key, ar, en, type] of seeds) {
        await sql`INSERT INTO landing_content (content_key, value_ar, value_en, content_type) VALUES (${key}, ${ar}, ${en}, ${type}) ON CONFLICT (content_key) DO NOTHING`.catch(()=>{});
      }
      console.log('[landing_content] seeded', seeds.length, 'default entries');
    }
  }).catch(err => {
    console.error('[neon] failed to verify/create landing_content table:', err.message);
  });

  // Auto-create room_messages table
  sql`
    CREATE TABLE IF NOT EXISTS room_messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      room_id TEXT,
      room_name TEXT,
      sender_name TEXT NOT NULL,
      sender_id TEXT,
      sender_role TEXT,
      content TEXT,
      message_text TEXT,
      type TEXT DEFAULT 'text',
      file_url TEXT,
      file_name TEXT,
      file_size TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    // Migrate older schemas: add any missing columns
    sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS room_id TEXT`.catch(() => {});
    sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS sender_id TEXT`.catch(() => {});
    sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS content TEXT`.catch(() => {});
    sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'text'`.catch(() => {});
    sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS file_url TEXT`.catch(() => {});
    sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS file_name TEXT`.catch(() => {});
    sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS file_size TEXT`.catch(() => {});
    sql`ALTER TABLE room_messages ALTER COLUMN room_name DROP NOT NULL`.catch(() => {});
    sql`ALTER TABLE room_messages ALTER COLUMN message_text DROP NOT NULL`.catch(() => {});
    sql`ALTER TABLE room_messages ALTER COLUMN sender_role DROP NOT NULL`.catch(() => {});
  }).then(() => {
    console.log('[neon] room_messages table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create room_messages table:', err.message);
  });

  // Auto-create official_announcements table
  sql`
    CREATE TABLE IF NOT EXISTS official_announcements (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      priority TEXT DEFAULT 'normal',
      target_audience TEXT NOT NULL,
      target_department TEXT,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] official_announcements table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create official_announcements table:', err.message);
  });
  sql.query(`ALTER TABLE official_announcements ADD COLUMN IF NOT EXISTS target_department TEXT`).catch(()=>{});

  // Auto-create hall_rentals table
  sql`
    CREATE TABLE IF NOT EXISTS hall_rentals (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      hall_name TEXT NOT NULL,
      amount NUMERIC NOT NULL,
      payment_method TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] hall_rentals table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create hall_rentals table:', err.message);
  });

  // Auto-create other_revenue table
  sql`
    CREATE TABLE IF NOT EXISTS other_revenue (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      amount NUMERIC NOT NULL,
      payment_method TEXT NOT NULL,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] other_revenue table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create other_revenue table:', err.message);
  });

  // Auto-create expenses table
  sql`
    CREATE TABLE IF NOT EXISTS expenses (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount NUMERIC NOT NULL,
      vendor TEXT,
      expense_date TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      academic_year TEXT DEFAULT '2025-2026',
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] expenses table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create expenses table:', err.message);
  });


  // Auto-create salary_records table
  sql`
    ALTER TABLE salary_records ADD COLUMN IF NOT EXISTS advances NUMERIC DEFAULT 0;
  `.then(() => {
    console.log('[neon] salary_records table altered successfully with advances column');
  }).catch(err => {
    console.error('[neon] failed to alter salary_records table:', err.message);
  });

  // Auto-create salary_records table
  sql`
    CREATE TABLE IF NOT EXISTS salary_records (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      employee_name TEXT NOT NULL,
      employee_type TEXT NOT NULL,
      base_salary NUMERIC NOT NULL,
      allowances NUMERIC DEFAULT 0,
      deductions NUMERIC DEFAULT 0,
      advances NUMERIC DEFAULT 0,
      net_salary NUMERIC NOT NULL,
      month TEXT NOT NULL,
      year INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      payment_date TEXT,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] salary_records table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create salary_records table:', err.message);
  });

  // Auto-create purchase_orders table
  sql`
    CREATE TABLE IF NOT EXISTS purchase_orders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      category TEXT NOT NULL,
      item_description TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      total_amount NUMERIC NOT NULL,
      vendor TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      approved_by TEXT,
      approved_at TEXT,
      expense_id UUID,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] purchase_orders table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create purchase_orders table:', err.message);
  });

  // ── Finance: fee structures + student fees (تسعيرة الصفوف) ────────────────
  // These tables had no CREATE TABLE, so FeeStructure.create() failed with
  // "relation does not exist" and the UI only showed "فشل في إضافة التسعيرة".
  sql`
    CREATE TABLE IF NOT EXISTS fee_structures (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID,
      branch_id UUID,
      grade_level TEXT NOT NULL,
      fee_name TEXT NOT NULL,
      amount NUMERIC NOT NULL,
      currency TEXT NOT NULL DEFAULT 'SDG',
      payment_type TEXT NOT NULL DEFAULT 'one_time',
      academic_year TEXT DEFAULT '2025-2026',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] fee_structures table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create fee_structures table:', err.message);
  });

  sql`
    CREATE TABLE IF NOT EXISTS student_fees (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID,
      branch_id UUID,
      student_id UUID,
      fee_structure_id UUID,
      fee_name TEXT NOT NULL,
      amount NUMERIC NOT NULL,
      currency TEXT NOT NULL DEFAULT 'SDG',
      amount_paid NUMERIC NOT NULL DEFAULT 0,
      remaining NUMERIC,
      status TEXT NOT NULL DEFAULT 'pending',
      due_date TEXT,
      payment_plan TEXT DEFAULT 'full',
      notes TEXT,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] student_fees table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create student_fees table:', err.message);
  });

  sql`
    CREATE TABLE IF NOT EXISTS fee_payments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID,
      branch_id UUID,
      student_fee_id UUID,
      student_id UUID,
      amount NUMERIC NOT NULL,
      currency TEXT NOT NULL DEFAULT 'SDG',
      payment_method TEXT,
      transfer_reference TEXT,
      paid_by TEXT,
      notes TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] fee_payments table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create fee_payments table:', err.message);
  });

  // Canonical trigger: a single atomic updater of student_fees when a payment is recorded.
  // (Previously the app hook did this read-then-write, which double-counted on DBs
  // that already had the trigger, and crashed on GENERATED remaining columns.)
  sql`
    CREATE OR REPLACE FUNCTION update_fee_status() RETURNS trigger LANGUAGE plpgsql AS $func$
    DECLARE is_gen BOOLEAN;
    BEGIN
      SELECT (is_generated = 'ALWAYS') INTO is_gen FROM information_schema.columns
        WHERE table_name = 'student_fees' AND column_name = 'remaining';
      UPDATE student_fees SET
        amount_paid = amount_paid + NEW.amount,
        status = CASE
          WHEN (amount_paid + NEW.amount) >= amount THEN 'paid'
          WHEN (amount_paid + NEW.amount) > 0 THEN 'partial'
          ELSE 'pending'
        END,
        updated_at = NOW()
      WHERE id = NEW.student_fee_id;
      IF NOT COALESCE(is_gen, FALSE) THEN
        UPDATE student_fees SET remaining = GREATEST(amount - amount_paid, 0)
        WHERE id = NEW.student_fee_id;
      END IF;
      RETURN NEW;
    END; $func$
  `.then(() => {
    console.log('[neon] update_fee_status function verified/created');
    return sql.query(`DROP TRIGGER IF EXISTS trigger_update_fee_status ON fee_payments`);
  }).then(() => {
    return sql.query(`CREATE TRIGGER trigger_update_fee_status AFTER INSERT ON fee_payments FOR EACH ROW EXECUTE FUNCTION update_fee_status()`);
  }).then(() => {
    console.log('[neon] trigger_update_fee_status verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create fee status trigger:', err.message);
  });

  sql`
    CREATE TABLE IF NOT EXISTS activity_fees (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID,
      activity_name TEXT NOT NULL,
      description TEXT,
      amount NUMERIC NOT NULL,
      currency TEXT NOT NULL DEFAULT 'SDG',
      due_date TEXT,
      grade_level TEXT DEFAULT 'all',
      is_mandatory BOOLEAN DEFAULT FALSE,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] activity_fees table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create activity_fees table:', err.message);
  });

  sql`
    CREATE TABLE IF NOT EXISTS student_activity_fees (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID,
      student_id UUID,
      activity_fee_id UUID,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] student_activity_fees table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create student_activity_fees table:', err.message);
  });

  sql`
    CREATE TABLE IF NOT EXISTS student_wallet (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID,
      student_id UUID,
      balance NUMERIC NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'SDG',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] student_wallet table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create student_wallet table:', err.message);
  });

  sql`
    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID,
      student_id UUID,
      type TEXT NOT NULL,
      amount NUMERIC NOT NULL,
      currency TEXT NOT NULL DEFAULT 'SDG',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] wallet_transactions table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create wallet_transactions table:', err.message);
  });

  // Migration for existing deployments: add currency where the table already exists
  for (const tbl of ['fee_structures','student_fees','fee_payments','activity_fees','student_wallet','wallet_transactions','hall_rentals','other_revenue','expenses','salary_records','purchase_orders','donations']) {
    sql.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'SDG'`).catch(()=>{});
    sql.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS school_id UUID`).catch(()=>{});
  }
  sql.query(`ALTER TABLE fee_structures ADD COLUMN IF NOT EXISTS academic_year TEXT DEFAULT '2025-2026'`).catch(()=>{});
  sql.query(`ALTER TABLE fee_structures ADD COLUMN IF NOT EXISTS branch_id UUID`).catch(()=>{});
  // Ensure payment_type has a default value for existing databases where column exists without default
  sql.query(`ALTER TABLE fee_structures DROP CONSTRAINT IF EXISTS fee_structures_payment_type_check`).catch(()=>{});
  sql.query(`ALTER TABLE fee_structures ALTER COLUMN payment_type SET DEFAULT 'yearly'`).catch(()=>{});
  sql.query(`ALTER TABLE fee_structures ADD COLUMN IF NOT EXISTS payment_type TEXT NOT NULL DEFAULT 'yearly'`).catch(()=>{});
  // Fix column types for existing deployments where columns may have been created with wrong types
  sql.query(`ALTER TABLE fee_structures ALTER COLUMN created_by TYPE TEXT USING created_by::text`).catch(err => console.error('[neon] fee_structures created_by type fix failed:', err.message));
  sql.query(`ALTER TABLE fee_structures ALTER COLUMN created_by DROP NOT NULL`).catch(()=>{});
  sql.query(`ALTER TABLE fee_structures ALTER COLUMN school_id TYPE UUID USING school_id::uuid`).catch(err => console.error('[neon] fee_structures school_id type fix failed:', err.message));
  sql.query(`ALTER TABLE fee_structures ALTER COLUMN branch_id TYPE UUID USING branch_id::uuid`).catch(err => console.error('[neon] fee_structures branch_id type fix failed:', err.message));
  sql.query(`ALTER TABLE student_fees ADD COLUMN IF NOT EXISTS branch_id UUID`).catch(()=>{});
  sql.query(`ALTER TABLE student_fees ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'SDG'`).catch(()=>{});
  sql.query(`ALTER TABLE student_fees ALTER COLUMN created_by TYPE TEXT USING created_by::text`).catch(err => console.error('[neon] student_fees created_by type fix failed:', err.message));
  sql.query(`ALTER TABLE student_fees ALTER COLUMN school_id TYPE UUID USING school_id::uuid`).catch(err => console.error('[neon] student_fees school_id type fix failed:', err.message));
  sql.query(`ALTER TABLE student_fees ALTER COLUMN branch_id TYPE UUID USING branch_id::uuid`).catch(err => console.error('[neon] student_fees branch_id type fix failed:', err.message));
  sql.query(`ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS branch_id UUID`).catch(()=>{});
  sql.query(`ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS transfer_reference TEXT`).catch(()=>{});
  sql.query(`ALTER TABLE fee_payments ALTER COLUMN paid_by TYPE TEXT USING paid_by::text`).catch(()=>{});
  sql.query(`ALTER TABLE fee_payments ALTER COLUMN school_id TYPE UUID USING school_id::uuid`).catch(err => console.error('[neon] fee_payments school_id type fix failed:', err.message));
  sql.query(`ALTER TABLE fee_payments ALTER COLUMN branch_id TYPE UUID USING branch_id::uuid`).catch(err => console.error('[neon] fee_payments branch_id type fix failed:', err.message));
  // Fix column types for other financial tables with created_by/approved_by columns
  const financialTablesWithCreatedBy = ['hall_rentals','other_revenue','expenses','salary_records','purchase_orders','activity_fees','donations'];
  for (const tbl of financialTablesWithCreatedBy) {
    sql.query(`ALTER TABLE ${tbl} ALTER COLUMN created_by TYPE TEXT USING created_by::text`).catch(err => console.error(`[neon] ${tbl} created_by type fix failed:`, err.message));
    sql.query(`ALTER TABLE ${tbl} ALTER COLUMN school_id TYPE UUID USING school_id::uuid`).catch(err => console.error(`[neon] ${tbl} school_id type fix failed:`, err.message));
    sql.query(`ALTER TABLE ${tbl} ALTER COLUMN branch_id TYPE UUID USING branch_id::uuid`).catch(err => console.error(`[neon] ${tbl} branch_id type fix failed:`, err.message));
  }
  // purchase_orders has approved_by column
  sql.query(`ALTER TABLE purchase_orders ALTER COLUMN approved_by TYPE TEXT USING approved_by::text`).catch(err => console.error('[neon] purchase_orders approved_by type fix failed:', err.message));
  // counseling_cases has created_by, closed_by
  sql.query(`ALTER TABLE counseling_cases ALTER COLUMN created_by TYPE TEXT USING created_by::text`).catch(err => console.error('[neon] counseling_cases created_by type fix failed:', err.message));
  sql.query(`ALTER TABLE counseling_cases ALTER COLUMN closed_by TYPE TEXT USING closed_by::text`).catch(err => console.error('[neon] counseling_cases closed_by type fix failed:', err.message));
  // Tuition receipt uploads from the parent portal (stored on financial_records)
  sql.query(`ALTER TABLE financial_records ADD COLUMN IF NOT EXISTS receipt_image TEXT`).catch(()=>{});
  sql.query(`ALTER TABLE financial_records ADD COLUMN IF NOT EXISTS receipt_filename TEXT`).catch(()=>{});
  sql.query(`ALTER TABLE financial_records ADD COLUMN IF NOT EXISTS transfer_reference TEXT`).catch(()=>{});
  sql.query(`ALTER TABLE financial_records ADD COLUMN IF NOT EXISTS reference_no TEXT`).catch(()=>{});

  // Auto-create counseling_cases table
  sql`
    CREATE TABLE IF NOT EXISTS counseling_cases (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      student_id UUID NOT NULL,
      title TEXT NOT NULL,
      problem_type TEXT NOT NULL DEFAULT 'academic',
      referral_reason TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      risk_level TEXT NOT NULL DEFAULT 'medium',
      created_by TEXT,
      closed_at TIMESTAMP WITH TIME ZONE,
      closed_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] counseling_cases table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create counseling_cases table:', err.message);
  });

  // Auto-create case_assessments table
  sql`
    CREATE TABLE IF NOT EXISTS case_assessments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL,
      academic_score TEXT,
      behavioral_score TEXT,
      social_score TEXT,
      psychological_score TEXT,
      average_score TEXT,
      notes TEXT,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] case_assessments table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create case_assessments table:', err.message);
  });

  // Auto-create intervention_plans table
  sql`
    CREATE TABLE IF NOT EXISTS intervention_plans (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL,
      goal_text TEXT NOT NULL,
      responsible_person TEXT,
      start_date TEXT,
      end_date TEXT,
      actions JSONB DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'active',
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] intervention_plans table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create intervention_plans table:', err.message);
  });

  // Auto-create follow_ups table
  sql`
    CREATE TABLE IF NOT EXISTS follow_ups (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL,
      note TEXT NOT NULL,
      progress_status TEXT NOT NULL DEFAULT 'stable',
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] follow_ups table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create follow_ups table:', err.message);
  });

  // Auto-create case_visibility_logs table
  sql`
    CREATE TABLE IF NOT EXISTS case_visibility_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL,
      viewer_id TEXT,
      viewer_role TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] case_visibility_logs table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create case_visibility_logs table:', err.message);
  });

  // Alter donations table to add payment_method, is_anonymous, acknowledgment_sent columns
  sql`
    ALTER TABLE donations
    ADD COLUMN IF NOT EXISTS payment_method TEXT,
    ADD COLUMN IF NOT EXISTS is_anonymous BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS acknowledgment_sent BOOLEAN DEFAULT FALSE;
  `.then(() => {
    console.log('[neon] donations table altered successfully');
  }).catch(err => {
    console.error('[neon] failed to alter donations table:', err.message);
  });

  // Ensure the legacy library_books table exists in every environment, then add
  // any newer columns. Several pages (admin Library, student digital library)
  // query LibraryBook; a missing table made those requests 500 and blanked out
  // the whole library. Mirrors the study_materials schema.
  sql`
    CREATE TABLE IF NOT EXISTS library_books (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      author TEXT,
      isbn TEXT,
      category TEXT,
      status TEXT DEFAULT 'available',
      subject_name TEXT,
      subject_code TEXT,
      grade TEXT,
      file_url TEXT,
      description TEXT,
      uploaded_by TEXT,
      thumbnail_url TEXT,
      subject_id UUID,
      school_id UUID,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    await sql`
      ALTER TABLE library_books
      ADD COLUMN IF NOT EXISTS author TEXT,
      ADD COLUMN IF NOT EXISTS isbn TEXT,
      ADD COLUMN IF NOT EXISTS category TEXT,
      ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'available',
      ADD COLUMN IF NOT EXISTS subject_name TEXT,
      ADD COLUMN IF NOT EXISTS subject_code TEXT,
      ADD COLUMN IF NOT EXISTS grade TEXT,
      ADD COLUMN IF NOT EXISTS file_url TEXT,
      ADD COLUMN IF NOT EXISTS description TEXT,
      ADD COLUMN IF NOT EXISTS uploaded_by TEXT,
      ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
      ADD COLUMN IF NOT EXISTS subject_id UUID,
      ADD COLUMN IF NOT EXISTS school_id UUID;
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_library_books_school_id ON library_books(school_id)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_library_books_school_created ON library_books(school_id, created_at DESC)`;
    console.log('[neon] library_books table verified/created');
  }).catch(err => {
    console.error('[neon] failed to verify/create library_books table:', err.message);
  });


  // Create the shared curriculum-books and study-materials table when missing.
  studyMaterialsSchemaReady = sql`
    CREATE TABLE IF NOT EXISTS study_materials (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      subject_name TEXT,
      subject_id UUID,
      grade TEXT,
      type TEXT DEFAULT 'document',
      curriculum TEXT DEFAULT 'sudanese',
      content TEXT,
      file_url TEXT,
      external_url TEXT,
      description TEXT,
      teacher_name TEXT,
      author TEXT,
      is_published BOOLEAN DEFAULT TRUE,
      thumbnail_url TEXT,
      cover_image_url TEXT,
      school_id UUID,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    await sql`
      ALTER TABLE study_materials
      ADD COLUMN IF NOT EXISTS subject_name TEXT,
      ADD COLUMN IF NOT EXISTS subject_id UUID,
      ADD COLUMN IF NOT EXISTS curriculum TEXT DEFAULT 'sudanese',
      ADD COLUMN IF NOT EXISTS teacher_name TEXT,
      ADD COLUMN IF NOT EXISTS content TEXT,
      ADD COLUMN IF NOT EXISTS external_url TEXT,
      ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS author TEXT,
      ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
      ADD COLUMN IF NOT EXISTS cover_image_url TEXT,
      ADD COLUMN IF NOT EXISTS school_id UUID;
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_study_materials_school_id ON study_materials(school_id)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_study_materials_school_created ON study_materials(school_id, created_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_study_materials_curriculum ON study_materials(curriculum)`;
    // Every material created before the curriculum split belongs to the Sudanese syllabus.
    await sql`UPDATE study_materials SET curriculum = 'sudanese' WHERE curriculum IS NULL OR curriculum = ''`;
    console.log('[neon] study_materials table verified/created');
    return true;
  }).catch(err => {
    console.error('[neon] failed to verify/create study_materials table:', err.message);
    return false;
  });

  // Alter staff_members table to add salary column
  sql`
    ALTER TABLE staff_members
    ADD COLUMN IF NOT EXISTS salary NUMERIC DEFAULT 4000;
  `.then(() => {
    console.log('[neon] staff_members table altered successfully with salary column');
  }).catch(err => {
    console.error('[neon] failed to alter staff_members table:', err.message);
  });
  // Migration: staff document uploads (CV + certificates, mirrors teachers/system_admins)
  sql`ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS cv_document_url TEXT;`.catch(() => {});
  sql`ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS certificates_urls TEXT;`.catch(() => {});
  sql`ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS portal_password_plain TEXT;`.catch(() => {});
  // Auto-create gateway_accounts table
  sql`
    CREATE TABLE IF NOT EXISTS gateway_accounts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    console.log('[neon] gateway_accounts table verified/created');
    // Migration: scope lock accounts per school (Option A: one shared credential per school)
    await sql`ALTER TABLE gateway_accounts ADD COLUMN IF NOT EXISTS school_id UUID;`.catch(() => {});
    await sql`CREATE INDEX IF NOT EXISTS idx_gateway_accounts_school ON gateway_accounts(school_id);`.catch(() => {});
    // Seed default account if empty
    const rows = await sql`SELECT COUNT(*) FROM gateway_accounts`;
    if (rows[0].count === '0') {
      const hashed = bcrypt.hashSync('edutrack2026', 10);
      await sql`INSERT INTO gateway_accounts (username, password) VALUES ('gateway', ${hashed})`;
      console.log('[neon] created default gateway account (gateway / edutrack2026)');
    }
  }).catch(err => {
    console.error('[neon] failed to verify/create gateway_accounts table:', err.message);
  });
  // Auto-create system_admins table
  sql`
    CREATE TABLE IF NOT EXISTS system_admins (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT NOT NULL,
      password TEXT NOT NULL,
      full_name TEXT NOT NULL DEFAULT 'System Admin',
      created_by TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    console.log('[neon] system_admins table verified/created');
    // Add missing columns if they don't exist (migration)
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS username TEXT`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS school_id UUID`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS portal_password TEXT`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'admin'`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active'`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS portal_username TEXT`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS phone TEXT`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS date_of_birth TEXT`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS specialty TEXT`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS notes TEXT`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS cv_document_url TEXT`.catch(()=>{});
    await sql`ALTER TABLE system_admins ADD COLUMN IF NOT EXISTS certificates_urls TEXT`.catch(()=>{});
    console.log('[neon] system_admins columns migrated');
    // Remove UNIQUE constraint on email if it exists (multiple schools may share admin email)
    await sql`ALTER TABLE system_admins DROP CONSTRAINT IF EXISTS system_admins_email_key`.catch(()=>{});
    const rows = await sql`SELECT COUNT(*) FROM system_admins`;
    if (rows[0].count === '0') {
      const hashed = bcrypt.hashSync('admin123', 10);
      await sql`INSERT INTO system_admins (email, password, full_name) VALUES ('admin@edutrack.com', ${hashed}, 'System Admin')`;
      console.log('[neon] created default system admin (admin@edutrack.com / admin123)');
    }
  }).catch(err => {
    console.error('[neon] failed to verify/create system_admins table:', err.message);
  });

  // Auto-create system_settings table
  sql`
    CREATE TABLE IF NOT EXISTS system_settings (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_name_ar TEXT,
      school_name_en TEXT,
      school_logo TEXT,
      school_background_image TEXT,
      principal_name TEXT,
      gov_locality TEXT,
      academic_year TEXT,
      school_stage TEXT,
      school_phone TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] system_settings table verified/created');
    // ترحيل تلقائي للأعمدة الجديدة إذا كان الجدول موجود مسبقاً
    sql`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS principal_name TEXT;`.catch(()=>{});
    sql`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS gov_locality TEXT;`.catch(()=>{});
    sql`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS academic_year TEXT;`.catch(()=>{});
    sql`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS school_stage TEXT;`.catch(()=>{});
    sql`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS school_phone TEXT;`.catch(()=>{});
    sql`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS sidebar_logo TEXT;`.catch(()=>{});
     sql`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS sidebar_short_name TEXT;`.catch(()=>{});
     sql`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS school_id UUID;`.catch(()=>{});
   }).catch(err => {
     console.error('[neon] failed to verify/create system_settings table:', err.message);
   });

  // Auto-create schools table (SaaS — لوحة المؤسس)
  sql`
    CREATE TABLE IF NOT EXISTS schools (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      name_ar TEXT,
      name_en TEXT,
      country TEXT DEFAULT 'السودان',
      plan TEXT NOT NULL DEFAULT 'starter',
      billing_cycle TEXT NOT NULL DEFAULT 'monthly', -- 'monthly' or 'yearly'
      subscription_status TEXT NOT NULL DEFAULT 'trial',
      director_name TEXT,
      email TEXT,
      phone TEXT,
      domain_subdomain TEXT UNIQUE, -- للمدارس التي تريد نطاق فرعي
      logo_url TEXT,
      subscription_start_date TIMESTAMP WITH TIME ZONE, -- متى بدأ الاشتراك فعلياً
      expires_at TIMESTAMP WITH TIME ZONE, -- متى ينتهي الاشتراك الحالي
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] schools table verified/created');
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS name_ar TEXT;`.catch(()=>{});
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS name_en TEXT;`.catch(()=>{});
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS billing_cycle TEXT DEFAULT 'monthly';`.catch(()=>{});
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS subscription_start_date TIMESTAMP WITH TIME ZONE;`.catch(()=>{});
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITH TIME ZONE;`.catch(()=>{});
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS domain_subdomain TEXT;`.catch(()=>{});
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS logo_url TEXT;`.catch(()=>{});
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS plan_id TEXT;`.catch(()=>{});
    sql`ALTER TABLE schools ADD COLUMN IF NOT EXISTS subscription_end_date TIMESTAMP WITH TIME ZONE;`.catch(()=>{});
  }).catch(err => {
    console.error('[neon] failed to verify/create schools table:', err.message);
  });

  // Auto-create registration_requests table (نظام التسجيل الجديد)
  sql`
    CREATE TABLE IF NOT EXISTS registration_requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      id_number TEXT,
      role_requested TEXT NOT NULL,
      grade TEXT,
      department TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      username_generated TEXT,
      password_generated TEXT,
      reviewed_by TEXT,
      reviewed_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => {
    console.log('[neon] registration_requests table verified/created');
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS school_name TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS director_name TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS country TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS plan TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS billing_cycle TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS subjects TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS experience_years TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS bio TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS grade TEXT;`.catch(()=>{});
    sql`ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS notes TEXT;`.catch(()=>{});
  }).catch(err => {
    console.error('[neon] failed to verify/create registration_requests table:', err.message);
  });

  // ── Independent Teacher Portal: جدول المعلمين المستقلين ──
  teacherSchemaReady = sql`
    CREATE TABLE IF NOT EXISTS teachers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      full_name TEXT NOT NULL,
      email TEXT,
      employee_id TEXT,
      phone TEXT,
      subjects TEXT,
      experience_years INTEGER,
      bio TEXT,
      status TEXT DEFAULT 'active',
      portal_password TEXT,
      school_id UUID,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    await ensureTeacherFormColumns();
    console.log('[neon] teachers table verified');
    return true;
  }).catch(err => {
    console.error('[neon] teachers:', err.message);
    return false;
  });

  sql`
    CREATE TABLE IF NOT EXISTS subjects (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      code TEXT,
      grade TEXT,
      teacher_id UUID,
      teacher_name TEXT,
      status TEXT DEFAULT 'active',
      description TEXT,
      curriculum TEXT DEFAULT 'sudanese',
      school_id UUID,
      branch_id UUID,
      academic_year_id TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => console.log('[neon] subjects table verified'))
    .catch(err => console.error('[neon] subjects:', err.message));

  // Migration: subjects belong to a curriculum (Sudanese/British/Kindergarten levels).
  // Rows created before the split are Sudanese.
  sql`ALTER TABLE subjects ADD COLUMN IF NOT EXISTS curriculum TEXT DEFAULT 'sudanese';`
    .catch(err => console.error('[neon] subjects curriculum migration:', err.message));
  sql`UPDATE subjects SET curriculum = 'sudanese' WHERE curriculum IS NULL OR curriculum = '';`.catch(() => {});

  // Migration: add experience_years if missing
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS experience_years INTEGER;`.catch(() => {});
  // Migration: add school_name if missing (prevent mixing between schools)
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS school_name TEXT;`.catch(() => {});
  // Migration: store plain portal password for founder credentials display (login still uses bcrypt hash in portal_password)
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS portal_password_plain TEXT;`.catch(() => {});
  // Migration: complete teachers columns on older production tables (approve-teacher writes all of these)
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS full_name TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS email TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS employee_id TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS phone TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS subjects TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS bio TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS portal_password TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS city TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS notes TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS cv_document_url TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS certificates_urls TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS username TEXT;`.catch(() => {});
  sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS independent_teacher_id TEXT;`.catch(() => {});

  // ── Independent Student Portal: جدول الطلاب المستقلين ──
  studentUsernameSchemaReady = sql`
    CREATE TABLE IF NOT EXISTS students (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      full_name TEXT NOT NULL,
      user_email TEXT,
      username TEXT,
      student_id TEXT,
      phone TEXT,
      grade TEXT,
      parent_name TEXT,
      parent_phone TEXT,
      parent_email TEXT,
      school_name TEXT,
      city TEXT,
      status TEXT DEFAULT 'active',
      portal_password TEXT,
      school_id UUID,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    await sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS username TEXT`;
    console.log('[neon] students table verified');
    return true;
  }).catch(err => {
    console.error('[neon] students table:', err.message);
    return false;
  });

  // Migration: store plain portal password for founder credentials display (login still uses bcrypt hash in portal_password)
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS portal_password_plain TEXT;`.catch(() => {});
  // Migration: complete students columns on older production tables (approve-student writes all of these)
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS full_name TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS user_email TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS student_id TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS phone TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS grade TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS parent_name TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS parent_phone TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS parent_email TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS school_name TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS city TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS portal_password TEXT;`.catch(() => {});

  // Migration: medical condition fields
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS has_chronic_conditions BOOLEAN DEFAULT false;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS chronic_conditions_details TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS has_surgeries BOOLEAN DEFAULT false;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS surgery_details TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS has_regular_medications BOOLEAN DEFAULT false;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS medication_details TEXT;`.catch(() => {});

  // Migration: previous school and student document uploads
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS previous_school TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS last_result_document_url TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS national_id_document_url TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS section TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS date_of_birth DATE;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS address TEXT;`.catch(() => {});
  // Migration: extended parent/guardian details (مهنة الوالد، بيانات الوالدة، الإخوة)
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS father_occupation TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS father_workplace TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS mother_name TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS mother_occupation TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS mother_workplace TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS mother_phone TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS siblings_count INTEGER DEFAULT 0;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS siblings_classes TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS sibling_order INTEGER;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS track TEXT;`.catch(() => {});
  // Migration: student dashboard profile extras (avatar + gamification cache)
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS profile_image TEXT;`.catch(() => {});
  sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS avatar_url TEXT;`.catch(() => {});
  // الرقم المدرسي: فريد داخل كل مدرسة فقط (يسمح بتكرار نفس الرقم بين مدارس مختلفة)
  sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_students_school_studentid ON students(school_id, student_id);`.catch(() => {});
  sql`CREATE INDEX IF NOT EXISTS idx_students_school_id ON students(school_id);`.catch(() => {});
  // Ensure NFC attendance table exists with the columns used by /api/attendance/scan
  sql`
    CREATE TABLE IF NOT EXISTS attendance (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      student_id TEXT,
      student_name TEXT,
      student_card_id TEXT,
      date TEXT,
      type TEXT,
      status TEXT DEFAULT 'present',
      time TEXT,
      recorded_by TEXT,
      notes TEXT,
      school_id UUID,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => console.log('[neon] attendance table verified'))
    .catch(err => console.error('[neon] attendance:', err.message));

  // ── Multi-tenant: إضافة school_id لكل جدول مستأجر + فهرسة + RLS سيتم لاحقاً ──
  const TENANT_TABLES = [
    'students','teachers','attendance','subjects','library_books','financial_records',
    'activity_posts','activity_comments','activity_chats','audit_logs','bus_drivers','bus_driver_reports','card_top_ups','class_schedules','donations','friend_requests','store_items','purchases','study_rooms','study_groups','study_group_posts','student_awards','student_grades','student_reports','supervisors','staff_members','teacher_ratings','teacher_tasks','portal_access_configs','portal_groups','portal_group_messages','portal_notifications','private_messages','room_messages','room_videos','book_reviews','message_read_receipts','typing_indicators','fines','parent_link_requests','virtual_sessions','session_participants','official_announcements','counseling_cases','case_assessments','intervention_plans','follow_ups','case_visibility_logs','fee_structures','student_fees','fee_payments','activity_fees','student_activity_fees','student_wallet','wallet_transactions','hall_rentals','other_revenue','expenses','salary_records','purchase_orders','visitors','system_settings','system_admins',
    'teacher_own_students','teacher_assignments','teacher_exams','teacher_submissions','teacher_live_classes','class_participants','teacher_youtube_videos','teacher_subscriptions','curriculum_books'
  ];
  TENANT_TABLES.forEach(tbl => {
    sql.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS school_id UUID`).catch(err=>console.error(`[neon] add school_id to ${tbl}:`, err.message))
      .then(()=> sql.query(`CREATE INDEX IF NOT EXISTS idx_${tbl}_school_id ON ${tbl}(school_id)`).catch(()=>{}))
      .then(()=> sql.query(`CREATE INDEX IF NOT EXISTS idx_${tbl}_school_created ON ${tbl}(school_id, created_at DESC)`).catch(()=>{}));
  });
  // تهيئة مستأجر افتراضي وترحيل البيانات القديمة (NULL -> المدرسة الافتراضية)
  (async () => {
    try {
      await sql.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`).catch(()=>{});
      // إصلاح الـ default للـ id إن كان مكسوراً
      await sql.query(`ALTER TABLE schools ALTER COLUMN id SET DEFAULT gen_random_uuid()`).catch(()=>{});
      // تأكد من أعمدة schools الأساسية
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS name TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS country TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS plan TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS subscription_status TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS director_name TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS email TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS phone TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS slug TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS domain_subdomain TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS logo_url TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS background_image TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS gateway_username TEXT`).catch(()=>{});
      await sql.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS gateway_password TEXT`).catch(()=>{});
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_schools_slug ON schools(slug)`).catch(()=>{});
      // ترحيل الـ slug للمدارس الموجودة
      await sql.query(`UPDATE schools SET slug = 'مدارس-إيديوتراك-العالمية' WHERE (slug IS NULL OR slug = '') AND (name LIKE '%عباد الرحمن%' OR name_ar LIKE '%عباد الرحمن%')`).catch(()=>{});
      await sql.query(`UPDATE schools SET slug = 'school-' || SUBSTRING(id::text, 1, 8) WHERE slug IS NULL OR slug = ''`).catch(()=>{});
       // Migrate legacy main-school slug to the new canonical slug
       await sql.query(`UPDATE schools SET slug = 'مدارس-إيديوتراك-العالمية' WHERE slug = 'main-school'`).catch(()=>{});
      // تشخيص أعمدة schools
      try {
        const cols = await sql.query(`SELECT column_name FROM information_schema.columns WHERE table_name='schools'`);
        console.log('[neon] schools columns:', cols.map(c=>c.column_name).join(', '));
      } catch {}
      const schoolsExist = await sql.query(`SELECT id FROM schools LIMIT 1`);
      let defaultSchoolId = schoolsExist[0]?.id;
      if (!defaultSchoolId) {
        try {
          const { randomUUID } = await import('crypto');
          const newId = randomUUID();
          const rows = await sql.query(`INSERT INTO schools (id, name, name_ar, name_en, country, plan, subscription_status, director_name, slug) VALUES ($1, 'مدارس عباد الرحمن التعليمية', 'مدارس عباد الرحمن التعليمية', 'Abad Al-Rahman Educational Schools', 'السودان', 'enterprise', 'active', 'الإدارة', 'مدارس-إيديوتراك-العالمية') RETURNING id`, [newId]);
          defaultSchoolId = rows[0]?.id || newId;
          console.log('[neon] created default tenant school:', defaultSchoolId);
        } catch (e) {
          const rows2 = await sql.query(`SELECT id FROM schools LIMIT 1`);
          defaultSchoolId = rows2[0]?.id;
          console.error('[neon] default school insert failed:', e.message);
        }
      }
      if (defaultSchoolId) {
        for (const tbl of TENANT_TABLES) {
          // Independent teachers/students must NEVER be absorbed into a school (they live with school_id NULL)
          if (tbl === 'students' || tbl === 'teachers') {
            const typeCol = tbl === 'students' ? 'student_type' : 'teacher_type';
            await sql.query(`UPDATE ${tbl} SET school_id = $1 WHERE school_id IS NULL AND (${typeCol} IS NULL OR ${typeCol} <> 'independent')`, [defaultSchoolId]).catch(()=>{});
          } else {
            await sql.query(`UPDATE ${tbl} SET school_id = $1 WHERE school_id IS NULL`, [defaultSchoolId]).catch(()=>{});
          }
        }
        await sql.query(`UPDATE system_admins SET school_id = $1 WHERE school_id IS NULL`, [defaultSchoolId]).catch(()=>{});
        console.log('[neon] backfilled school_id for existing rows to', defaultSchoolId);
      }
    } catch (e) { console.error('[neon] tenant backfill error:', e.message); }
  })();
  // ── Multi-Branch Management (إدارة الفروع المتعددة للمدارس) ──
  (async () => {
    try {
      await sql.query(`
        CREATE TABLE IF NOT EXISTS school_branches (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          school_id UUID NOT NULL,
          name TEXT NOT NULL,
          name_en TEXT,
          city TEXT NOT NULL,
          address TEXT,
          phone TEXT,
          email TEXT,
          slug TEXT UNIQUE NOT NULL,
          logo_url TEXT,
          background_image TEXT,
          is_main BOOLEAN DEFAULT FALSE,
          status TEXT DEFAULT 'active',
          director_name TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        )
      `).catch(err => console.error('[neon] create school_branches table:', err.message));

      await sql.query(`CREATE INDEX IF NOT EXISTS idx_school_branches_school ON school_branches(school_id)`).catch(()=>{});
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_school_branches_slug ON school_branches(slug)`).catch(()=>{});

      // Operational tables: add branch_id for branch-level isolation and consolidated view
      const BRANCH_TABLES = [
        'students', 'teachers', 'subjects', 'study_rooms', 'class_schedules',
        'expenses', 'fee_payments', 'student_fees', 'system_admins', 'system_settings', 'staff_members'
      ];
      for (const tbl of BRANCH_TABLES) {
        await sql.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS branch_id UUID`).catch(()=>{});
        await sql.query(`CREATE INDEX IF NOT EXISTS idx_${tbl}_branch_id ON ${tbl}(branch_id)`).catch(()=>{});
      }

      for (const tbl of ['students', 'teachers', 'staff_members']) {
        await sql.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS academic_year_id TEXT`).catch(err => {
          console.error(`[neon] ${tbl} academic_year_id migration failed:`, err.message);
        });
      }

      // Resolve (or create) each school's main branch, then attach every
      // branch-scoped record that still has branch_id IS NULL to it.
      //
      // The original code only ran this when the school had NO branches at all,
      // so schools that already owned branches (the common case) never got the
      // backfill — leaving teachers/students with NULL branch_id, which the
      // branch-filtered list below then hides entirely. It now runs for every
      // school, unconditionally and idempotently.
      const allSchools = await sql.query(`SELECT id, name, name_ar, name_en, slug, director_name, phone, email, logo_url, background_image FROM schools`).catch(()=>[]);
      for (const sc of allSchools) {
        const baseSlug = sc.slug || `school-${String(sc.id).slice(0, 8)}`;
        const branchSlug = `${baseSlug}-main`;
        const branchName = (sc.name_ar || sc.name) + ' - الفرع الرئيسي';

        // 1) Find the school's existing main branch, or create one.
        let mainBranch = (await sql.query(
          `SELECT id FROM school_branches WHERE school_id = $1 AND is_main = true LIMIT 1`,
          [sc.id]
        ).catch(()=>[]))[0];

        if (!mainBranch) {
          const insertedBranch = await sql.query(
            `INSERT INTO school_branches (school_id, name, name_en, city, slug, is_main, director_name, phone, email, logo_url, background_image, status)
             VALUES ($1, $2, $3, 'المركز الرئيسي', $4, true, $5, $6, $7, $8, $9, 'active')
             ON CONFLICT (slug) DO NOTHING
             RETURNING id`,
            [sc.id, branchName, sc.name_en || sc.name, branchSlug, sc.director_name, sc.phone, sc.email, sc.logo_url, sc.background_image]
          ).catch(()=>[]);
          mainBranch = insertedBranch?.[0] || (await sql.query(
            `SELECT id FROM school_branches WHERE school_id = $1 AND slug = $2 LIMIT 1`,
            [sc.id, branchSlug]
          ).catch(()=>[]))[0];
        }

        // 2) Attach existing records with no branch to that main branch.
        if (mainBranch?.id) {
          for (const tbl of BRANCH_TABLES) {
            await sql.query(`UPDATE ${tbl} SET branch_id = $1 WHERE school_id = $2 AND branch_id IS NULL`, [mainBranch.id, sc.id]).catch(()=>{});
          }
        }
      }
      console.log('[neon] school_branches verified and backfilled with branch_id');
    } catch (e) {
      console.error('[neon] school_branches setup error:', e.message);
    }
  })();
  // RLS سيُفعّل في مرحلة ثانية بعد تثبيت حقن school_id على مستوى التطبيق — حالياً نعتمد على فلترة التطبيق

  // ── Independent vs school separation: discriminator + repair (idempotent, runs every boot) ──
  // Independent = approved founder request (landing self-registration). They must keep school_id NULL.
  setTimeout(() => { (async () => {
    try {
      await sql.query(`ALTER TABLE students ADD COLUMN IF NOT EXISTS student_type TEXT DEFAULT 'school'`).catch(()=>{});
      await sql.query(`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS teacher_type TEXT DEFAULT 'school'`).catch(()=>{});
      // Repair wrongly-absorbed independents (matched via their approved registration request)
      await sql.query(`
        UPDATE students SET school_id = (SELECT id FROM schools WHERE name = students.school_name)::uuid, student_type = 'school'
        WHERE school_id IS NULL
          AND school_name IS NOT NULL
          AND EXISTS (SELECT 1 FROM schools WHERE name = students.school_name)
          AND EXISTS (
          SELECT 1 FROM registration_requests r
          WHERE r.status = 'approved'
            AND LOWER(r.username_generated) = LOWER(students.user_email)
            AND (r.role_requested = 'student' OR r.plan = 'student_free')
        )`).catch(()=>{});
      await sql.query(`
        UPDATE teachers SET school_id = (SELECT id FROM schools WHERE name = teachers.school_name)::uuid, teacher_type = 'school'
        WHERE school_id IS NULL
          AND school_name IS NOT NULL
          AND EXISTS (SELECT 1 FROM schools WHERE name = teachers.school_name)
          AND EXISTS (
          SELECT 1 FROM registration_requests r
          WHERE r.status = 'approved'
            AND LOWER(r.username_generated) = LOWER(teachers.email)
            AND (r.role_requested = 'teacher' OR r.plan = 'teacher_free')
        )`).catch(()=>{});
      // Everyone else is explicitly school
      await sql.query(`UPDATE students SET student_type = 'school' WHERE student_type IS NULL OR student_type NOT IN ('school','independent')`).catch(()=>{});
      await sql.query(`UPDATE teachers SET teacher_type = 'school' WHERE teacher_type IS NULL OR teacher_type NOT IN ('school','independent')`).catch(()=>{});
      console.log('[neon] independent/school separation verified');
    } catch (e) { console.error('[neon] separation repair error:', e.message); }
  })(); }, 8000);

  // ── Payments / Subscriptions tables ──
  sql`
    CREATE TABLE IF NOT EXISTS subscription_payments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID NOT NULL REFERENCES schools(id),
      provider TEXT NOT NULL, -- 'stripe' | 'paymob'
      provider_payment_id TEXT NOT NULL,
      provider_session_id TEXT,
      amount NUMERIC NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL DEFAULT 'pending', -- pending, succeeded, failed, refunded
      billing_cycle TEXT NOT NULL, -- 'monthly' | 'yearly'
      plan TEXT NOT NULL, -- 'starter' | 'professional' | 'enterprise'
      metadata JSONB DEFAULT '{}',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider, provider_payment_id)
    )
  `.then(() => console.log('[neon] subscription_payments table verified/created'))
    .catch(err => console.error('[neon] subscription_payments:', err.message));

  sql`
    CREATE TABLE IF NOT EXISTS subscription_notifications (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id UUID NOT NULL REFERENCES schools(id),
      type TEXT NOT NULL, -- 'expiry_7d', 'expiry_3d', 'expiry_1d', 'expired', 'renewed', 'payment_failed'
      channel TEXT NOT NULL, -- 'email' | 'whatsapp' | 'in_app'
      status TEXT NOT NULL DEFAULT 'pending', -- pending, sent, failed
      payload JSONB DEFAULT '{}',
      sent_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => console.log('[neon] subscription_notifications table verified/created'))
    .catch(err => console.error('[neon] subscription_notifications:', err.message));

  // جدول إيصالات الدفع البنكي — school_id كنص ليتوافق مع schools.id من نوع varchar
  sql`
    CREATE TABLE IF NOT EXISTS payment_receipts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      school_id TEXT NOT NULL,
      amount NUMERIC NOT NULL,
      plan TEXT NOT NULL,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      receipt_image TEXT,
      bank_name TEXT,
      account_holder TEXT,
      transfer_reference TEXT,
      sender_name TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewer_notes TEXT,
      reviewed_by TEXT,
      reviewed_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(() => console.log('[neon] payment_receipts table verified/created'))
    .catch(err => console.error('[neon] payment_receipts:', err.message));

  sql`CREATE INDEX IF NOT EXISTS idx_payment_receipts_school_id ON payment_receipts(school_id)`.catch(()=>{});
  sql`CREATE INDEX IF NOT EXISTS idx_payment_receipts_status ON payment_receipts(status)`.catch(()=>{});
  // حقل ترخيص المدرسة لطلب الترقية — إضافة إذا لم يكن موجوداً
  sql`ALTER TABLE payment_receipts ADD COLUMN IF NOT EXISTS license_image TEXT`.catch(()=>{});
  sql`ALTER TABLE payment_receipts ADD COLUMN IF NOT EXISTS license_filename TEXT`.catch(()=>{});

  // إنشاء فهارس للأداء
  sql`CREATE INDEX IF NOT EXISTS idx_subscription_payments_school_id ON subscription_payments(school_id)`.catch(()=>{});
  sql`CREATE INDEX IF NOT EXISTS idx_subscription_payments_status ON subscription_payments(status)`.catch(()=>{});
  sql`CREATE INDEX IF NOT EXISTS idx_subscription_notifications_school_id ON subscription_notifications(school_id)`.catch(()=>{});
   sql`CREATE INDEX IF NOT EXISTS idx_subscription_notifications_status ON subscription_notifications(status)`.catch(()=>{});

   // ── School Subscriptions table (لوحة الباقات — طلبات ترقية المدارس) ──
   sql`
     CREATE TABLE IF NOT EXISTS school_subscriptions (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       school_id UUID NOT NULL REFERENCES schools(id),
       current_plan TEXT NOT NULL DEFAULT 'starter',
       requested_plan TEXT NOT NULL,
       billing_cycle TEXT NOT NULL DEFAULT 'monthly',
       payment_receipt_url TEXT,
       payment_receipt_filename TEXT,
       sender_name TEXT,
       transfer_reference TEXT,
       bank_name TEXT,
       status TEXT NOT NULL DEFAULT 'pending',
       founder_notes TEXT,
       approved_at TIMESTAMP WITH TIME ZONE,
       rejected_at TIMESTAMP WITH TIME ZONE,
       approved_by TEXT,
       plan_duration TEXT,
       approved_plan TEXT,
       created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
       updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
     )
   `.then(() => console.log('[neon] school_subscriptions table verified/created'))
     .catch(err => console.error('[neon] school_subscriptions:', err.message));
   sql`ALTER TABLE school_subscriptions ADD COLUMN IF NOT EXISTS plan_duration TEXT`.catch(()=>{});
   sql`ALTER TABLE school_subscriptions ADD COLUMN IF NOT EXISTS approved_plan TEXT`.catch(()=>{});
   sql`CREATE INDEX IF NOT EXISTS idx_school_subs_school_id ON school_subscriptions(school_id)`.catch(()=>{});
   sql`CREATE INDEX IF NOT EXISTS idx_school_subs_status ON school_subscriptions(status)`.catch(()=>{});

   sql`CREATE INDEX IF NOT EXISTS idx_subscription_notifications_school_id ON subscription_notifications(school_id)`.catch(()=>{});
   sql`CREATE INDEX IF NOT EXISTS idx_subscription_notifications_status ON subscription_notifications(status)`.catch(()=>{});

  // Auto-create teacher_subscription_requests table
  sql`
    CREATE TABLE IF NOT EXISTS teacher_subscription_requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      teacher_name TEXT NOT NULL,
      teacher_email TEXT NOT NULL,
      teacher_phone TEXT,
      plan_type TEXT NOT NULL DEFAULT 'monthly',
      amount NUMERIC DEFAULT 0,
      receipt_url TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      founder_notes TEXT,
      school_id UUID,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    console.log('[neon] teacher_subscription_requests table verified/created');
    // Migration: add trial and approval columns
    await sql`ALTER TABLE teacher_subscription_requests ADD COLUMN IF NOT EXISTS trial_start_date TIMESTAMP WITH TIME ZONE`.catch(()=>{});
    await sql`ALTER TABLE teacher_subscription_requests ADD COLUMN IF NOT EXISTS trial_end_date TIMESTAMP WITH TIME ZONE`.catch(()=>{});
    await sql`ALTER TABLE teacher_subscription_requests ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP WITH TIME ZONE`.catch(()=>{});
    await sql`ALTER TABLE teacher_subscription_requests ADD COLUMN IF NOT EXISTS activated_at TIMESTAMP WITH TIME ZONE`.catch(()=>{});
     await sql`ALTER TABLE teacher_subscription_requests ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITH TIME ZONE`.catch(()=>{});
     await sql`ALTER TABLE teacher_subscription_requests ADD COLUMN IF NOT EXISTS school_id UUID`.catch(()=>{});
     console.log('[neon] teacher_subscription_requests columns migrated');
   }).catch(err => console.error('[neon] teacher_subscription_requests:', err.message));

  // Auto-create student_teacher_bonds table
  sql`
    CREATE TABLE IF NOT EXISTS student_teacher_bonds (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      student_id UUID NOT NULL,
      student_name TEXT NOT NULL,
      student_email TEXT,
      teacher_id UUID NOT NULL,
      teacher_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      request_message TEXT,
      receipt_url TEXT,
      portal_username TEXT,
      portal_password TEXT,
      school_id UUID,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
   `.then(() => console.log('[neon] student_teacher_bonds table verified/created'))
    .catch(err => console.error('[neon] student_teacher_bonds:', err.message));

   // Migrate bonds and teachers tables for payment flow
   sql`ALTER TABLE student_teacher_bonds ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'pending'`.catch(()=>{});
   sql`ALTER TABLE student_teacher_bonds ADD COLUMN IF NOT EXISTS payment_receipt_url TEXT`.catch(()=>{});
   sql`ALTER TABLE student_teacher_bonds ADD COLUMN IF NOT EXISTS teacher_bank_account TEXT`.catch(()=>{});
   sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS bank_account TEXT`.catch(()=>{});
   sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS avatar_url TEXT`.catch(()=>{});
   sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP`.catch(()=>{});

   // Auto-create teacher_bank_accounts table
   sql`
     CREATE TABLE IF NOT EXISTS teacher_bank_accounts (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       teacher_id UUID NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
       account_number TEXT NOT NULL,
       account_name TEXT,
       bank_name TEXT,
       is_active BOOLEAN DEFAULT true,
       created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
     )
   `.then(() => console.log('[neon] teacher_bank_accounts table verified/created'))
    .catch(err => console.error('[neon] teacher_bank_accounts:', err.message));

   // Auto-create bond_payments table for payment tracking
   sql`
     CREATE TABLE IF NOT EXISTS bond_payments (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       bond_id UUID NOT NULL REFERENCES student_teacher_bonds(id) ON DELETE CASCADE,
       student_id UUID NOT NULL,
       teacher_id UUID NOT NULL,
       amount TEXT,
       payment_method TEXT DEFAULT 'bank_transfer',
       receipt_url TEXT,
       status TEXT DEFAULT 'pending_payment',
       confirmed_at TIMESTAMP WITH TIME ZONE,
       confirmed_by UUID,
       created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
       updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
     )
    `.then(() => console.log('[neon] bond_payments table verified/created'))
     .catch(err => console.error('[neon] bond_payments:', err.message));
   sql`ALTER TABLE bond_payments ADD COLUMN IF NOT EXISTS school_id UUID`.catch(()=>{});

   // Auto-create subscription_pricing table
  sql`
    CREATE TABLE IF NOT EXISTS subscription_pricing (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      plan_name TEXT NOT NULL,
      plan_name_ar TEXT,
      plan_type TEXT NOT NULL DEFAULT 'teacher',
      price_monthly NUMERIC DEFAULT 0,
      price_yearly NUMERIC DEFAULT 0,
      currency TEXT DEFAULT 'EGP',
      trial_days INTEGER DEFAULT 30,
      features JSONB DEFAULT '[]',
      is_active BOOLEAN DEFAULT true,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    console.log('[neon] subscription_pricing table verified/created');
    // Seed default teacher pricing if empty
    const rows = await sql`SELECT COUNT(*) FROM subscription_pricing`;
    if (rows[0].count === '0') {
      await sql`INSERT INTO subscription_pricing (plan_name, plan_name_ar, plan_type, price_monthly, price_yearly, currency, trial_days, features) VALUES
        ('teacher_monthly', 'اشتراك شهري للمعلم', 'teacher', 49000, 0, 'EGP', 30, '[" إدارة طلاب غير محدودة", "واجبات وامتحانات", "بث مباشر", "فيديوهات يوتيوب"]'),
        ('teacher_yearly', 'اشتراك سنوي للمعلم', 'teacher', 0, 350000, 'EGP', 30, '[" إدارة طلاب غير محدودة", "واجبات وامتحانات", "بث مباشر", "فيديوهات يوتيوب", "خصم 41%"]')
      `;
      console.log('[neon] seeded default teacher pricing plans');
    }
  }).catch(err => console.error('[neon] subscription_pricing:', err.message));

  // ── Feature Flags & Tier Features (Subscription Feature Access Control) ──
  sql`
    CREATE TABLE IF NOT EXISTS feature_flags (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      feature_key TEXT UNIQUE NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      category TEXT DEFAULT 'core',
      description_ar TEXT,
      is_platform_feature BOOLEAN DEFAULT true,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `.then(async () => {
    console.log('[neon] feature_flags table verified/created');
    const rows = await sql`SELECT COUNT(*) FROM feature_flags`;
    if (rows[0].count === '0') {
      await sql`INSERT INTO feature_flags (feature_key, name_ar, name_en, category, description_ar) VALUES
        ('student_management',   'إدارة الطلاب',                 'Student Management',               'core',     'إدارة سجلات الطلاب والحضور والغياب'),
        ('teacher_management',   'إدارة المعلمين',               'Teacher Management',               'core',     'إدارة حسابات المعلمين والتعيينات'),
        ('attendance_tracking',  'تتبع الحضور والغياب',         'Attendance Tracking',              'core',     'نظام حضور وغياب إلكتروني'),
        ('grade_management',     'إدارة الدرجات',                'Grade Management',                 'core',     'إدخال ومراجعة درجات الطلاب'),
        ('reporting',            'التقارير والإحصائيات',         'Reporting & Analytics',            'core',     'تقارير أداء الطلاب والمعلمين'),
        ('assignments',          'الواجبات والامتحانات',         'Assignments & Exams',              'core',     'إنشاء وتوزيع الواجبات والامتحانات'),
        ('live_classes',         'الفصول المباشرة',              'Live Classes',                     'live',     'بث مباشر للحصص التعليمية'),
        ('chat_messaging',       'الرسائل والمحادثات',          'Chat & Messaging',                 'live',     'نظام رسائل فوري بين المعلمين والطلاب'),
        ('library_management',   'إدارة المكتبة',                'Library Management',               'extras',   'نظام استعارة وإدارة الكتب'),
        ('financial_management', 'الإدارة المالية',               'Financial Management',             'finance',  'إدارة الرسوم والمدفوعات والميزانيات'),
        ('student_wallet',       'محفظة الطالب',                'Student Wallet',                   'finance',  'نظام محفظة إلكترونية للطلاب'),
        ('store_shop',           'المتجر الإلكتروني',            'Online Store',                     'finance',  'متجر لبيع المستلزمات المدرسية'),
        ('bus_tracking',         'تتبع الحافلات',                'Bus Tracking',                     'logistics','نظام تتبع حافلات المدرسة'),
        ('notifications',        'الإشعارات',                    'Notifications',                    'comm',     'نظام إشعارات بالبريد والرسائل'),
        ('arabic_ui',            'واجهة عربية كاملة',            'Full Arabic UI',                   'core',     'واجهة مستخدم عربية بالكامل'),
        ('multi_branch',         'فروع متعددة',                  'Multi-Branch',                     'enterprise','إدارة فروع مدارس متعددة'),
        ('advanced_analytics',   'تحليلات متقدمة',               'Advanced Analytics',               'enterprise','رسوم بيانية وتحليلات متقدمة'),
        ('custom_domain',        'نطاق مخصص',                    'Custom Domain',                    'enterprise','ربط نطاق مخصص للمدرسة'),
        ('priority_support',     'دعم فني أولوي',                'Priority Support',                 'support',  'دعم فني سريع ومتخصص'),
        ('api_access',           'الوصول لـ API',                'API Access',                       'enterprise','وصول برمجي لتكاملات خارجية')
      `;
      console.log('[neon] seeded default feature_flags');
    }
  }).catch(err => console.error('[neon] feature_flags:', err.message));

  sql`
    CREATE TABLE IF NOT EXISTS tier_features (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tier TEXT NOT NULL,
      feature_key TEXT NOT NULL REFERENCES feature_flags(feature_key),
      enabled BOOLEAN DEFAULT true,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(tier, feature_key)
    )
  `.then(async () => {
    console.log('[neon] tier_features table verified/created');
    const rows = await sql`SELECT COUNT(*) FROM tier_features`;
    if (rows[0].count === '0') {
      // Starter: core basics only
      const starterFeatures = [
        'student_management', 'teacher_management', 'attendance_tracking',
        'grade_management', 'reporting', 'assignments', 'notifications', 'arabic_ui'
      ];
      // Professional: everything in starter + live, chat, library, finance, wallet
      const proFeatures = [
        ...starterFeatures,
        'live_classes', 'chat_messaging', 'library_management',
        'financial_management', 'student_wallet', 'store_shop', 'bus_tracking', 'priority_support'
      ];
      // Enterprise: everything
      const enterpriseFeatures = [
        ...proFeatures,
        'multi_branch', 'advanced_analytics', 'custom_domain', 'api_access'
      ];
      for (const [tier, features] of [['starter', starterFeatures], ['professional', proFeatures], ['enterprise', enterpriseFeatures]]) {
        for (const fk of features) {
          await sql`INSERT INTO tier_features (tier, feature_key, enabled) VALUES (${tier}, ${fk}, true) ON CONFLICT (tier, feature_key) DO NOTHING`;
        }
      }
      console.log('[neon] seeded default tier_features');
    }
  }).catch(err => console.error('[neon] tier_features:', err.message));

}

// Map entity names to table names
const ENTITY_TABLE_MAP = {
  Student: 'students',
  Teacher: 'teachers',
  Attendance: 'attendance',
  Subject: 'subjects',
  LibraryBook: 'library_books',
  FinancialRecord: 'financial_records',
  ActivityPost: 'activity_posts',
  ActivityComment: 'activity_comments',
  ActivityChat: 'activity_chats',
  AuditLog: 'audit_logs',
  BusDriver: 'bus_drivers',
  BusDriverReport: 'bus_driver_reports',
  CardTopUp: 'card_top_ups',
  ClassSchedule: 'class_schedules',
  Donation: 'donations',
  FriendRequest: 'friend_requests',
  StoreItem: 'store_items',
  Purchase: 'purchases',
  StudyRoom: 'study_rooms',
  StudyGroup: 'study_groups',
  StudyGroupPost: 'study_group_posts',
  StudyMaterial: 'study_materials',
  StudentAward: 'student_awards',
  StudentGrade: 'student_grades',
  StudentReport: 'student_reports',
  Supervisor: 'supervisors',
  StaffMember: 'staff_members',
  TeacherRating: 'teacher_ratings',
  TeacherTask: 'teacher_tasks',
  PortalAccessConfig: 'portal_access_configs',
  PortalGroup: 'portal_groups',
  PortalGroupMessage: 'portal_group_messages',
  PortalNotification: 'portal_notifications',
  PrivateMessage: 'private_messages',
  RoomMessage: 'room_messages',
  RoomVideo: 'room_videos',
  BookReview: 'book_reviews',
  MessageReadReceipt: 'message_read_receipts',
  FeatureFlag: 'feature_flags',
  TierFeature: 'tier_features',
  TypingIndicator: 'typing_indicators',
  Fine: 'fines',
  ParentLinkRequest: 'parent_link_requests',
  VirtualSession: 'virtual_sessions',
  SessionParticipant: 'session_participants',
  OfficialAnnouncement: 'official_announcements',
  CounselingCase: 'counseling_cases',
  CaseAssessment: 'case_assessments',
  InterventionPlan: 'intervention_plans',
  FollowUp: 'follow_ups',
  CaseVisibilityLog: 'case_visibility_logs',
  FeeStructure: 'fee_structures',
  StudentFee: 'student_fees',
  FeePayment: 'fee_payments',
  ActivityFee: 'activity_fees',
  StudentActivityFee: 'student_activity_fees',
  StudentWallet: 'student_wallet',
  WalletTransaction: 'wallet_transactions',
  HallRental: 'hall_rentals',
  OtherRevenue: 'other_revenue',
  Expense: 'expenses',
  SalaryRecord: 'salary_records',
  PurchaseOrder: 'purchase_orders',
  Visitor: 'visitors',
  GatewayAccount: 'gateway_accounts',
  SystemAdmin: 'system_admins',
  SystemSetting: 'system_settings',
  RegistrationRequest: 'registration_requests',
  School: 'schools',
  TeacherOwnStudent: 'teacher_own_students',
  TeacherAssignment: 'teacher_assignments',
  TeacherExam: 'teacher_exams',
  TeacherSubmission: 'teacher_submissions',
  TeacherLiveClass: 'teacher_live_classes',
  ClassParticipant: 'class_participants',
  TeacherYoutubeVideo: 'teacher_youtube_videos',
  TeacherSubscription: 'teacher_subscriptions',
  CurriculumBook: 'curriculum_books',
  StaffLeave: 'staff_leaves',
  StaffContract: 'staff_contracts',
  StaffEvaluation: 'staff_evaluations',
  StaffRequest: 'staff_requests',
  Department: 'departments',
  CareerLadder: 'career_ladders',
  StoreCategory: 'store_categories',
  SalesOrder: 'sales_orders',
  SchoolBranch: 'school_branches',
};

const ALLOWED_TABLES = new Set(Object.values(ENTITY_TABLE_MAP));

function getTableName(entity) {
  return ENTITY_TABLE_MAP[entity] || null;
}

async function ensureTeacherFormColumns() {
  await sql`
    ALTER TABLE teachers
    ADD COLUMN IF NOT EXISTS full_name TEXT,
    ADD COLUMN IF NOT EXISTS email TEXT,
    ADD COLUMN IF NOT EXISTS employee_id TEXT,
    ADD COLUMN IF NOT EXISTS phone TEXT,
    ADD COLUMN IF NOT EXISTS subject TEXT,
    ADD COLUMN IF NOT EXISTS subjects TEXT,
    ADD COLUMN IF NOT EXISTS photo_url TEXT,
    ADD COLUMN IF NOT EXISTS bio TEXT,
    ADD COLUMN IF NOT EXISTS salary NUMERIC DEFAULT 0,
    ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS portal_password TEXT,
    ADD COLUMN IF NOT EXISTS cv_document_url TEXT,
    ADD COLUMN IF NOT EXISTS certificates_urls TEXT,
    ADD COLUMN IF NOT EXISTS school_id UUID,
    ADD COLUMN IF NOT EXISTS branch_id UUID
  `;
}

async function parseBody(req) {
  // express.json() (server.js) already parses the body into req.body and drains
  // the stream, so reading the stream here would never emit 'end' and hang.
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function sanitizeColumn(col) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(col)) return null;
  return col;
}

// All queries use sql.query() for dynamic table/column names
async function dbQuery(queryStr, params = []) {
  if (!sql) {
    console.error('[neon] CRITICAL: DATABASE_URL is not configured. All DB queries return empty. Set DATABASE_URL in Render dashboard env vars.');
    return [];
  }
  return sql.query(queryStr, params);
}

let studentRecordedVideoSchemaReady;
async function ensureStudentRecordedVideoSchema() {
  if (!studentRecordedVideoSchemaReady) {
    studentRecordedVideoSchemaReady = (async () => {
      if (!sql) throw new Error('Database is unavailable');

      await sql.query(`
        CREATE TABLE IF NOT EXISTS teacher_youtube_videos (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          teacher_id UUID,
          school_id UUID,
          title TEXT NOT NULL,
          description TEXT,
          youtube_url TEXT NOT NULL,
          thumbnail_url TEXT,
          subject TEXT,
          grade TEXT,
          is_hidden BOOLEAN DEFAULT FALSE,
          order_index INTEGER DEFAULT 0,
          target_type TEXT DEFAULT 'all',
          target_student_id UUID,
          target_student_name TEXT,
          target_classes JSONB DEFAULT '[]',
          video_duration TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await sql.query(`
        ALTER TABLE teacher_youtube_videos
        ADD COLUMN IF NOT EXISTS teacher_id UUID,
        ADD COLUMN IF NOT EXISTS school_id UUID,
        ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS order_index INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS target_type TEXT DEFAULT 'all',
        ADD COLUMN IF NOT EXISTS target_student_id UUID,
        ADD COLUMN IF NOT EXISTS target_student_name TEXT,
        ADD COLUMN IF NOT EXISTS target_classes JSONB DEFAULT '[]',
        ADD COLUMN IF NOT EXISTS video_duration TEXT
      `);
      await sql.query('ALTER TABLE teacher_youtube_videos ALTER COLUMN teacher_id DROP NOT NULL');
      await sql.query(`
        CREATE TABLE IF NOT EXISTS teacher_subscriptions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          teacher_id UUID NOT NULL,
          student_id UUID NOT NULL,
          status TEXT DEFAULT 'pending',
          school_id UUID,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await sql.query(`
        ALTER TABLE teacher_subscriptions
        ADD COLUMN IF NOT EXISTS teacher_id UUID,
        ADD COLUMN IF NOT EXISTS student_id UUID,
        ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending'
      `);
      await sql.query(`
        CREATE TABLE IF NOT EXISTS student_teacher_bonds (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          student_id UUID NOT NULL,
          teacher_id UUID NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          school_id UUID,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await sql.query(`
        ALTER TABLE student_teacher_bonds
        ADD COLUMN IF NOT EXISTS teacher_id UUID,
        ADD COLUMN IF NOT EXISTS student_id UUID,
        ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending'
      `);
    })().catch(error => {
      studentRecordedVideoSchemaReady = null;
      throw error;
    });
  }
  await studentRecordedVideoSchemaReady;
}

const DEFAULT_ACADEMIC_YEAR_ID = '2025-2026';

async function getActiveAcademicYearId(schoolId) {
  if (schoolId) {
    try {
      const rows = await dbQuery(
        `SELECT academic_year FROM system_settings
         WHERE school_id::text = $1 AND NULLIF(BTRIM(academic_year), '') IS NOT NULL
         ORDER BY updated_at DESC NULLS LAST, created_at DESC
         LIMIT 1`,
        [String(schoolId)]
      );
      if (rows[0]?.academic_year) {
        const year = String(rows[0].academic_year).trim();
        const range = year.match(/(20\d{2})\s*[-–—/]\s*(20\d{2})/);
        if (range) return `${range[1]}-${range[2]}`;
      }
    } catch { /* use the configured academic-year fallback */ }
  }
  return DEFAULT_ACADEMIC_YEAR_ID;
}

async function resolveSchoolIdForRegistration(requestedSchoolId, schoolName) {
  if (requestedSchoolId) {
    const byId = await dbQuery(
      `SELECT id FROM schools WHERE id::text = $1 LIMIT 1`,
      [String(requestedSchoolId)]
    ).catch(() => []);
    if (byId[0]?.id) return byId[0].id;
  }
  if (schoolName) {
    const byName = await dbQuery(
      `SELECT id FROM schools WHERE name = $1 OR name_ar = $1 OR name_en = $1 LIMIT 1`,
      [String(schoolName).trim()]
    ).catch(() => []);
    if (byName[0]?.id) return byName[0].id;
  }
  return null;
}

async function resolveBranchForSchool(schoolId, requestedBranchId = null) {
  if (!schoolId) return null;
  if (requestedBranchId && requestedBranchId !== 'all') {
    const selected = await dbQuery(
      `SELECT id FROM school_branches WHERE id::text = $1 AND school_id::text = $2 LIMIT 1`,
      [String(requestedBranchId), String(schoolId)]
    ).catch(() => []);
    if (selected[0]?.id) return selected[0].id;
  }
  const main = await dbQuery(
    `SELECT id FROM school_branches WHERE school_id::text = $1 AND is_main = true LIMIT 1`,
    [String(schoolId)]
  ).catch(() => []);
  return main[0]?.id || null;
}

// ── Login rate limiting ──────────────────────────────────────────────────────
// The shared gateway password used to be the speed bump in front of the real
// credential check. Members now authenticate directly, so this counter is the
// only thing standing between an attacker and an unattended password sweep.
//
// Two independent windows, because each alone is trivially evaded:
//   per account — one guess spread across many IPs still runs out
//   per IP      — many accounts tried from one host still runs out
//
// Only 4xx counts as a failure. A 5xx is our own outage, and letting a blip
// lock a school out of its own portal would turn a small problem into a
// full outage. In-memory and per-process: with more than one server replica
// each keeps its own window, so the effective limit is a multiple of the
// numbers below. Swap LOGIN_BUCKETS for Redis to make it global.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_PER_ACCOUNT = 10;
const LOGIN_MAX_PER_IP = 50;
const LOGIN_BUCKET_CAP = 20000;
const LOGIN_BUCKETS = new Map();

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

// Drop expired hits so a bucket always reflects the current window, and report
// both its size and how long until its first hit rolls off.
function pruneBucket(bucket, now) {
  const hits = LOGIN_BUCKETS.get(bucket);
  if (!hits) return { count: 0, wait: 0 };
  const live = hits.filter(t => now - t < LOGIN_WINDOW_MS);
  if (live.length === 0) {
    LOGIN_BUCKETS.delete(bucket);
    return { count: 0, wait: 0 };
  }
  if (live.length !== hits.length) LOGIN_BUCKETS.set(bucket, live);
  return {
    count: live.length,
    wait: Math.ceil((Math.min(...live) + LOGIN_WINDOW_MS - now) / 1000)
  };
}

function loginBuckets(req, accountKey) {
  return [`acct:${accountKey}`, `ip:${clientIp(req)}`];
}

/** Seconds the caller must wait, or 0 when the attempt is allowed. */
function loginRetryAfter(req, accountKey) {
  const now = Date.now();
  // Bound memory: a long-lived process must not keep a bucket for every
  // identifier an attacker has ever tried.
  if (LOGIN_BUCKETS.size > LOGIN_BUCKET_CAP) {
    for (const key of [...LOGIN_BUCKETS.keys()]) {
      pruneBucket(key, now);
      if (LOGIN_BUCKETS.size <= LOGIN_BUCKET_CAP / 2) break;
    }
  }
  const [accountBucket, ipBucket] = loginBuckets(req, accountKey);
  const account = pruneBucket(accountBucket, now);
  const ip = pruneBucket(ipBucket, now);
  if (account.count >= LOGIN_MAX_PER_ACCOUNT) return Math.max(1, account.wait);
  if (ip.count >= LOGIN_MAX_PER_IP) return Math.max(1, ip.wait);
  return 0;
}

function noteLoginFailure(req, accountKey) {
  const now = Date.now();
  const [accountBucket, ipBucket] = loginBuckets(req, accountKey);
  for (const [bucket, limit] of [[accountBucket, LOGIN_MAX_PER_ACCOUNT], [ipBucket, LOGIN_MAX_PER_IP]]) {
    const hits = (LOGIN_BUCKETS.get(bucket) || []).filter(t => now - t < LOGIN_WINDOW_MS);
    hits.push(now);
    // Keep a couple of hits past the limit so the window keeps rolling rather
    // than opening a hole the instant the count dips.
    LOGIN_BUCKETS.set(bucket, hits.slice(-(limit + 2)));
  }
}

/** A success clears the account's own history; the IP total stays. */
function clearLoginFailures(req, accountKey) {
  LOGIN_BUCKETS.delete(`acct:${accountKey}`);
}

/**
 * Gate a credential endpoint: refuse early once the window is exhausted, then
 * watch the response so the outcome is recorded exactly once.
 *
 * The login handlers below fan out into ~20 branches that each `return
 * res.end(...)` on their own. Threading a `recordFailure()` call through all of
 * them is how a limiter silently gets bypassed by the one branch nobody
 * remembered, so the result is read off `res.statusCode` instead.
 */
function guardLoginRoute(req, res, accountKey) {
  const retryAfter = loginRetryAfter(req, accountKey);
  if (retryAfter > 0) {
    res.statusCode = 429;
    res.setHeader('Retry-After', String(retryAfter));
    res.end(JSON.stringify({
      error: 'Too many failed login attempts. Please try again later.',
      error_ar: 'محاولات دخول فاشلة كثيرة. يرجى المحاولة بعد قليل.',
      retry_after: retryAfter
    }));
    return false;
  }

  const send = res.end.bind(res);
  res.end = (chunk, ...rest) => {
    const code = res.statusCode;
    if (code >= 200 && code < 300) clearLoginFailures(req, accountKey);
    else if (code >= 400 && code < 500) noteLoginFailure(req, accountKey);
    return send(chunk, ...rest);
  };
  return true;
}

export function createApiHandler() {
  return async (req, res, next) => {
    // ── Tier Features GET - معالجة مبكرة قبل فحص الكيانات لتجنب 0/0 وفشل التحميل (يجب قبل guard) ──
    if (req.url === '/api/tier-features' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const features = await dbQuery('SELECT * FROM feature_flags ORDER BY category, feature_key');
        const tiers = await dbQuery('SELECT tier, feature_key, enabled FROM tier_features');
        const tierMap = {};
        tiers.forEach(t => { if (!tierMap[t.tier]) tierMap[t.tier] = {}; tierMap[t.tier][t.feature_key] = t.enabled; });
        const result = features.map(f => ({ ...f, tiers: { starter: !!tierMap.starter?.[f.feature_key], professional: !!tierMap.professional?.[f.feature_key], enterprise: !!tierMap.enterprise?.[f.feature_key] } }));
        return res.end(JSON.stringify(result));
      } catch (error) {
        console.error('[tier-features] GET early error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }
    if (req.url?.startsWith('/api/tier-features/') && req.method === 'GET' && !req.url.includes('/all')) {
      const tier = req.url.split('/api/tier-features/')[1].split('?')[0].split('/')[0];
      if (['starter','professional','enterprise'].includes(tier)) {
        res.setHeader('Content-Type', 'application/json');
        try {
          const rows = await dbQuery(`SELECT f.feature_key, f.name_ar, f.name_en, f.category, COALESCE(tf.enabled, false) as enabled FROM feature_flags f LEFT JOIN tier_features tf ON f.feature_key = tf.feature_key AND tf.tier = $1 ORDER BY f.category, f.feature_key`, [tier]);
          return res.end(JSON.stringify(rows));
        } catch (error) {
          console.error('[tier-features/:tier] GET early error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }
    }
    if (req.url?.startsWith('/api/school-features/') && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const schoolId = req.url.split('/api/school-features/')[1].split('?')[0].split('/')[0];
        const schools = await dbQuery('SELECT plan FROM schools WHERE id = $1', [schoolId]);
        const plan = schools[0]?.plan || 'professional';
        const rows = await dbQuery(`SELECT f.feature_key, f.name_ar, f.name_en, f.category FROM feature_flags f JOIN tier_features tf ON f.feature_key = tf.feature_key WHERE tf.tier = $1 AND tf.enabled = true ORDER BY f.category`, [plan]);
        return res.end(JSON.stringify({ plan, features: rows }));
      } catch (error) {
        console.error('[school-features] GET early error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }
    // Public settings (no auth required, but supports JWT fallback) — للشعار والخلفية في Gateway/Landing + السايدبار المختصر
    if ((req.url === '/neon-db/public-settings' || req.url.startsWith('/neon-db/public-settings?')) && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        let schoolIdParam = urlObj.searchParams.get('schoolId');
        // JWT fallback: extract school_id from token if no query param provided
        if (!schoolIdParam) {
          try {
            const authHeader = req.headers.authorization;
            if (authHeader && authHeader.startsWith('Bearer ')) {
              const decoded = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
              if (decoded?.school_id) schoolIdParam = decoded.school_id;
            }
          } catch { /* no valid JWT — continue without school_id */ }
        }
        if (!sql) return res.end(JSON.stringify({ school_name_ar: 'مدارس عباد الرحمن التعليمية', school_name_en: 'Abad Al-Rahman Educational Schools', school_logo: '', school_background_image: 'https://images.unsplash.com/photo-1510519138101-570d1dcb3d8e?q=80&w=2000&auto=format&fit=crop', sidebar_logo: '', sidebar_short_name: '' }));
        // If schoolId is provided (from query param or JWT), fetch settings for that specific school
        if (schoolIdParam) {
          const rows = await dbQuery('SELECT * FROM system_settings WHERE school_id = $1 ORDER BY created_at DESC LIMIT 1', [schoolIdParam]);
          const s = rows[0] || {};
          // If school has settings, return them directly (no cross-school fallback)
          if (s.school_name_ar || s.school_logo || s.sidebar_logo || s.sidebar_short_name) {
            return res.end(JSON.stringify({
              school_name_ar: s.school_name_ar || 'مدارس عباد الرحمن التعليمية',
              school_name_en: s.school_name_en || 'Abad Al-Rahman Educational Schools',
              school_logo: s.school_logo || '',
              school_background_image: s.school_background_image || 'https://images.unsplash.com/photo-1510519138101-570d1dcb3d8e?q=80&w=2000&auto=format&fit=crop',
              sidebar_logo: s.sidebar_logo || '',
              sidebar_short_name: s.sidebar_short_name || '',
            }));
          }
          // School has no custom settings — return defaults for this specific school, not another school's data
          return res.end(JSON.stringify({
            school_name_ar: 'مدارس عباد الرحمن التعليمية',
            school_name_en: 'Abad Al-Rahman Educational Schools',
            school_logo: '',
            school_background_image: 'https://images.unsplash.com/photo-1510519138101-570d1dcb3d8e?q=80&w=2000&auto=format&fit=crop',
            sidebar_logo: '',
            sidebar_short_name: '',
          }));
        }
        // If NO schoolId provided — return ONLY default settings, NOT another school's data (school_id IS NULL)
        // This prevents data leakage: without a school context, we cannot return per-school settings
        return res.end(JSON.stringify({
          school_name_ar: 'مدارس عباد الرحمن التعليمية',
          school_name_en: 'Abad Al-Rahman Educational Schools',
          school_logo: '',
          school_background_image: 'https://images.unsplash.com/photo-1510519138101-570d1dcb3d8e?q=80&w=2000&auto=format&fit=crop',
          sidebar_logo: '',
          sidebar_short_name: '',
        }));
      } catch (e) {
        console.error('[public-settings]', e);
        return res.end(JSON.stringify({ school_name_ar: 'مدارس عباد الرحمن التعليمية', school_name_en: 'Abad Al-Rahman Educational Schools', school_logo: '', school_background_image: 'https://images.unsplash.com/photo-1510519138101-570d1dcb3d8e?q=80&w=2000&auto=format&fit=crop', sidebar_logo: '', sidebar_short_name: '' }));
      }
    }

    // Update school branding (logo_url, background_image) from admin Settings page
    if ((req.url === '/neon-db/update-school-branding' || req.url === '/api/update-school-branding') && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!sql) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: 'Database not configured' }));
        }
        const brandingUser = getBearerUser(req);
        if (!brandingUser) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
        if (brandingUser.role !== 'admin' && brandingUser.role !== 'founder') {
          res.statusCode = 403; return res.end(JSON.stringify({ error: 'Admin or founder role required' }));
        }
        const body = await parseBody(req);
        const { school_id, logo_url, background_image } = body;
        if (!school_id) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'school_id is required' }));
        }
        if (brandingUser.school_id && brandingUser.school_id !== school_id && brandingUser.role !== 'founder') {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'Cannot update another school\'s branding' }));
        }
        await sql`UPDATE schools SET logo_url = ${logo_url || ''}, background_image = ${background_image || ''} WHERE id = ${school_id}`;
        return res.end(JSON.stringify({ success: true }));
      } catch (e) {
        console.error('[update-school-branding]', e);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: e.message }));
      }
    }

    // WebRTC STUN/TURN config
    if (req.url === '/neon-db/ice-config' || req.url === '/api/ice-config') {
      res.setHeader('Content-Type', 'application/json');
      const iceServers = [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        {
          urls: 'turn:turn.cloudflare.com:3478',
          username: 'free',
          credential: 'free'
        }
      ];
      // Optional production TURN override via env (TURN_URL, TURN_USERNAME, TURN_CREDENTIAL)
      if (process.env.TURN_URL) {
        iceServers.push({
          urls: process.env.TURN_URL,
          username: process.env.TURN_USERNAME || '',
          credential: process.env.TURN_CREDENTIAL || ''
        });
      }
      return res.end(JSON.stringify({ iceServers }));
    }

    // Serve uploaded files directly or from persistent Neon database storage
    if (req.method === 'GET' && (req.url.startsWith('/uploads/') || req.url.startsWith('/neon-db/uploads/'))) {
      try {
        const parsedUrl = new URL(req.url, 'http://localhost');
        const pathParts = parsedUrl.pathname.split('/');
        const filename = pathParts[pathParts.length - 1];
        if (filename) {
          const fs = await import('fs');
          const path = await import('path');
          const uploadDir = path.join(process.cwd(), 'public', 'uploads');
          const filePath = path.join(uploadDir, filename);

          if (fs.existsSync(filePath)) {
            const ext = path.extname(filename).toLowerCase();
            let mimeType = 'application/octet-stream';
            if (ext === '.png') mimeType = 'image/png';
            else if (ext === '.jpg' || ext === '.jpeg') mimeType = 'image/jpeg';
            else if (ext === '.webp') mimeType = 'image/webp';
            else if (ext === '.gif') mimeType = 'image/gif';
            else if (ext === '.pdf') mimeType = 'application/pdf';

            res.setHeader('Content-Type', mimeType);
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            return res.end(fs.readFileSync(filePath));
          }

          // Fallback to PostgreSQL system_uploaded_files
          const rows = await sql`SELECT mime_type, file_data FROM system_uploaded_files WHERE filename = ${filename} LIMIT 1`;
          if (rows && rows.length > 0) {
            const mime = rows[0].mime_type || 'image/png';
            const cleanData = String(rows[0].file_data).replace(/^data:[^;]+;base64,/, '');
            const buffer = Buffer.from(cleanData, 'base64');

            try {
              if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
              fs.writeFileSync(filePath, buffer);
            } catch (_) {}

            res.setHeader('Content-Type', mime);
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            return res.end(buffer);
          }
        }
      } catch (err) {
        console.error('[neon] Error serving upload:', err.message);
      }
    }

    // Intercept file upload endpoint
    if (req.url === '/neon-db/upload' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const { fileName, fileData } = body;
        if (!fileName || !fileData) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'fileName and fileData are required' }));
        }

        // Decode base64
        const buffer = Buffer.from(fileData, 'base64');
        
        // Ensure folder public/uploads exists
        const fs = await import('fs');
        const path = await import('path');
        const uploadDir = path.join(process.cwd(), 'public', 'uploads');
        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }

        // Save file to disk first and respond immediately. Persistent DB storage
        // is fallback/recovery only and must not block the upload response.
        const safeName = `${Date.now()}_${fileName.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
        const filePath = path.join(uploadDir, safeName);
        await fs.promises.writeFile(filePath, buffer);

        let mimeType = 'application/octet-stream';
        if (/\.png$/i.test(fileName)) mimeType = 'image/png';
        else if (/\.jpe?g$/i.test(fileName)) mimeType = 'image/jpeg';
        else if (/\.webp$/i.test(fileName)) mimeType = 'image/webp';
        else if (/\.gif$/i.test(fileName)) mimeType = 'image/gif';
        else if (/\.pdf$/i.test(fileName)) mimeType = 'application/pdf';

        // Do not await the recovery-copy insert. It is expensive for PDFs and
        // can delay showing the uploaded book even when disk storage succeeded.
        void sql`
            INSERT INTO system_uploaded_files (filename, mime_type, file_data, file_size)
            VALUES (${safeName}, ${mimeType}, ${fileData}, ${buffer.length})
            ON CONFLICT (filename) DO UPDATE SET file_data = EXCLUDED.file_data, file_size = EXCLUDED.file_size
          `.catch(dbErr => {
            console.warn('[neon] Failed to persist file to DB:', dbErr.message);
          });

        return res.end(JSON.stringify({
          success: true,
          fileUrl: `/uploads/${safeName}`
        }));
      } catch (error) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── رفع إيصال الدفع البنكي ──
    if (req.url === '/neon-db/upload-receipt' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const user = getBearerUser(req);
        if (!user) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Unauthorized' })); }
        const body = await parseBody(req);
        const { amount, plan, billing_cycle, receipt_image, bank_name, account_holder, transfer_reference, sender_name, license_image, license_filename } = body;
        if (!amount || !plan) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'amount and plan are required' }));
        }
        const schoolId = user.school_id || user.id;
        if (!schoolId) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'No school_id' })); }

        // حفظ صورة الإيصال إذا وُجدت (base64 directly in DB)
        let receiptData = '';
        if (receipt_image) {
          receiptData = receipt_image.startsWith('data:')
            ? receipt_image
            : `data:image/jpeg;base64,${receipt_image}`;
        }
        // حفظ ترخيص المدرسة إذا وُجد (base64 directly in DB)
        let licenseData = '';
        if (license_image) {
          licenseData = license_image.startsWith('data:')
            ? license_image
            : `data:application/octet-stream;base64,${license_image}`;
        }

        const result = await sql`
          INSERT INTO payment_receipts (school_id, amount, plan, billing_cycle, receipt_image, bank_name, account_holder, transfer_reference, sender_name, license_image, license_filename, status)
          VALUES (${schoolId}, ${parseFloat(amount)}, ${plan}, ${billing_cycle || 'monthly'}, ${receiptData}, ${bank_name || ''}, ${account_holder || ''}, ${transfer_reference || ''}, ${sender_name || ''}, ${licenseData}, ${license_filename || ''}, 'pending')
          RETURNING id
        `;
        return res.end(JSON.stringify({ success: true, receipt_id: result[0]?.id }));
      } catch (error) {
        console.error('[upload-receipt]', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── عرض إيصالات الدفع (المؤسس فقط) ──
    if ((req.url === '/neon-db/payment-receipts' || req.url === '/neon-db/payment-receipts?') && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const founder = isFounderUser(req);
        if (!founder) { res.statusCode = 403; return res.end(JSON.stringify({ error: 'Founder access only' })); }
        const rows = await sql`
          SELECT r.*, s.name as school_name
          FROM payment_receipts r
          LEFT JOIN schools s ON s.id = r.school_id
          ORDER BY r.created_at DESC
          LIMIT 100
        `;
        return res.end(JSON.stringify({ success: true, receipts: rows }));
      } catch (error) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── إيصالات الدفع للمدرسة (المدير فقط لطلباته) ──
    if (req.url === '/neon-db/my-receipts' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const user = getBearerUser(req);
        if (!user) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Unauthorized' })); }
        const schoolId = user.school_id || user.id;
        if (!schoolId) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'No school_id' })); }
        const rows = await sql`
          SELECT * FROM payment_receipts
          WHERE school_id = ${schoolId}
          ORDER BY created_at DESC
          LIMIT 20
        `;
        return res.end(JSON.stringify({ success: true, receipts: rows }));
      } catch (error) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── قبول/رفض إيصال الدفع (المؤسس فقط) ──
    if (req.url.startsWith('/neon-db/review-receipt/') && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const founder = isFounderUser(req);
        if (!founder) { res.statusCode = 403; return res.end(JSON.stringify({ error: 'Founder access only' })); }
        const receiptId = req.url.split('/neon-db/review-receipt/')[1]?.split('?')[0];
        if (!receiptId) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'Receipt ID required' })); }
        const body = await parseBody(req);
        const { status, reviewer_notes } = body;
        if (!['approved', 'rejected'].includes(status)) {
          res.statusCode = 400; return res.end(JSON.stringify({ error: 'Status must be approved or rejected' }));
        }

        // تحديث حالة الإيصال
        const result = await sql`
          UPDATE payment_receipts
          SET status = ${status}, reviewer_notes = ${reviewer_notes || ''}, reviewed_by = ${founder.email || founder.id}, reviewed_at = NOW()
          WHERE id = ${receiptId}
          RETURNING *
        `;
        if (!result.length) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Receipt not found' })); }
        const receipt = result[0];

        // عند القبول: تفعيل الاشتراك
        if (status === 'approved') {
          await processSuccessfulPayment({
            provider: 'bank_transfer',
            providerPaymentId: `receipt_${receiptId}`,
            schoolId: receipt.school_id,
            amount: receipt.amount,
            currency: 'USD',
            plan: receipt.plan,
            billingCycle: receipt.billing_cycle,
            metadata: { receipt_id: receiptId, reviewed_by: founder.email || founder.id },
          });
        }

        return res.end(JSON.stringify({ success: true, receipt }));
      } catch (error) {
        console.error('[review-receipt]', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // Intercept School Public Info by Slug (No Auth)
    if ((req.url.startsWith('/neon-db/public-school/') || req.url.startsWith('/api/public-school/')) && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const rawSlug = req.url.replace(/^\/(neon-db|api)\/public-school\//, '').split('?')[0];
        // فك الترميز حتى الاستقرار (البروكسيات قد ترمّز الرابط العربي مرتين)
        let slug = rawSlug.trim();
        for (let i = 0; i < 3; i++) {
          try {
            const decoded = decodeURIComponent(slug);
            if (decoded === slug) break;
            slug = decoded;
          } catch { break; }
        }
        slug = slug.trim();
        if (!slug) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Slug is required' }));
        }

        const rows = await dbQuery(
          `SELECT id, name, name_ar, name_en, logo_url, background_image, country, plan, subscription_status, slug, domain_subdomain, expires_at 
           FROM schools 
           WHERE (slug = $1 OR domain_subdomain = $1 OR id::text = $1)
           LIMIT 1`,
          [slug]
        );

        if (rows.length === 0) {
          res.statusCode = 404;
          const branchRows = await dbQuery(
            `SELECT b.*, s.name as school_main_name, s.name_ar as school_main_ar, s.name_en as school_main_en,
                    s.country, s.plan, s.subscription_status, s.expires_at,
                    s.logo_url as school_logo, s.background_image as school_bg
             FROM school_branches b
             JOIN schools s ON s.id::text = b.school_id::text
             WHERE (b.slug = $1 OR b.id::text = $1)
             LIMIT 1`,
            [slug]
          );

          if (branchRows.length > 0) {
            const b = branchRows[0];
            return res.end(JSON.stringify({
              success: true,
              is_branch: true,
              branch: {
                id: b.id,
                school_id: b.school_id,
                name: b.name,
                name_en: b.name_en,
                slug: b.slug,
                city: b.city,
                address: b.address,
                phone: b.phone,
                email: b.email,
                director_name: b.director_name,
                logo_url: b.logo_url || b.school_logo || '',
                background_image: b.background_image || b.school_bg || ''
              },
              school: {
                id: b.school_id,
                name: b.name,
                name_ar: b.name,
                name_en: b.name_en || b.name,
                parent_school_name: b.school_main_ar || b.school_main_name,
                branch_id: b.id,
                branch_name: b.name,
                city: b.city,
                slug: b.slug,
                logo_url: b.logo_url || b.school_logo || '',
                background_image: b.background_image || b.school_bg || '',
                country: b.country || 'السودان',
                subscription_status: b.subscription_status || 'active',
                plan: b.plan || 'professional',
                expires_at: b.expires_at
              }
            }));
          }

          return res.end(JSON.stringify({ error: 'المدرسة أو الفرع غير مسجل أو الرابط غير صحيح' }));
        }

        const s = rows[0];
        return res.end(JSON.stringify({
          success: true,
          school: {
            id: s.id,
            name: s.name_ar || s.name || s.name_en,
            name_ar: s.name_ar || s.name,
            name_en: s.name_en || s.name,
            slug: s.slug || s.domain_subdomain || s.id,
            logo_url: s.logo_url || '',
            background_image: s.background_image || '',
            country: s.country || 'السودان',
            subscription_status: s.subscription_status || 'active',
            plan: s.plan || 'professional',
            expires_at: s.expires_at
          }
        }));
      } catch (e) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: e.message }));
      }
    }

    // Intercept Dedicated School Gateway login endpoint
    if ((req.url === '/neon-db/auth/school-gateway' || req.url === '/api/auth/school-gateway') && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const { slug, username, password } = body;
        if (!slug || !username || !password) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'المدرسة واسم المستخدم وكلمة المرور مطلوبة' }));
        }

        let schoolRows = await dbQuery(
          `SELECT * FROM schools WHERE (slug = $1 OR domain_subdomain = $1 OR id::text = $1) LIMIT 1`,
          [slug.trim()]
        );
        let branchInfo = null;
        if (schoolRows.length === 0) {
          res.statusCode = 404;
          const bRows = await dbQuery(
            `SELECT b.id as branch_uuid, b.name as branch_name, s.* 
             FROM school_branches b
             JOIN schools s ON s.id::text = b.school_id::text
             WHERE (b.slug = $1 OR b.id::text = $1) LIMIT 1`,
            [slug.trim()]
          );
          if (bRows.length > 0) {
            schoolRows = [bRows[0]];
            branchInfo = { id: bRows[0].branch_uuid, name: bRows[0].branch_name };
          } else {
            return res.end(JSON.stringify({ error: 'المدرسة أو الفرع غير موجود أو الرابط غير صالح' }));
          }
        }
        const school = schoolRows[0];

        if (school.subscription_status === 'inactive' || school.subscription_status === 'expired') {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'اشتراك هذه المدرسة معلق أو منتهي الصلاحية. يرجى التواصل مع إدارة منصة EduTrack.' }));
        }

        // 1. Check system_admins for this school — verify role explicitly
        const adminRows = await dbQuery(
          `SELECT * FROM system_admins WHERE school_id = $1 AND (LOWER(email) = LOWER($2) OR LOWER(username) = LOWER($2) OR LOWER(portal_username) = LOWER($2) OR LOWER(full_name) = LOWER($2))`,
          [school.id, username.trim()]
        );

        let authenticatedAdmin = null;
        let isGatewayAccount = false;
        const matchesPasswordHash = (hash) => {
          try {
            return !!hash && bcrypt.compareSync(password, hash);
          } catch {
            return false;
          }
        };
        const passwordMatchesAdmin = (admin) => {
          return matchesPasswordHash(admin.password)
            || admin.portal_password === password
            || matchesPasswordHash(admin.portal_password);
        };

        // Check if username is a gateway account (for later error handling)
        const gwRows = await dbQuery('SELECT id FROM gateway_accounts WHERE username = $1', [username.trim()]);
        if (gwRows.length > 0) isGatewayAccount = true;

        const adminRoleRows = adminRows.filter((admin) => admin.role === 'admin');
        if (adminRows.length > 0 && adminRoleRows.length === 0) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'عذراً، هذا الحساب غير مصرح له بالدخول كمدير نظام' }));
        }
        for (const adminRow of adminRoleRows) {
          if (passwordMatchesAdmin(adminRow)) {
            authenticatedAdmin = adminRow;
            break;
          }
        }

        // 2. Check if username matches school email or director (only role='admin')
        if (!authenticatedAdmin && school.email && school.email.toLowerCase() === username.trim().toLowerCase()) {
          const anyAdmins = await dbQuery(`SELECT * FROM system_admins WHERE school_id = $1 AND role = 'admin'`, [school.id]);
          for (const adminRow of anyAdmins) {
            if (passwordMatchesAdmin(adminRow)) {
              authenticatedAdmin = adminRow;
              break;
            }
          }
        }

        // 3. If not authenticated as admin, check if the username is a gateway account
        //    → return specific authorization error (prevents gateway accounts from logging in as admin)
        if (!authenticatedAdmin && isGatewayAccount) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'عذراً، هذا الحساب غير مصرح له بالدخول كمدير نظام' }));
        }

        if (!authenticatedAdmin) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة لهذه المدرسة' }));
        }

        // Final role verification before issuing token
        if (authenticatedAdmin.role !== 'admin') {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'عذراً، هذا الحساب غير مصرح له بالدخول كمدير نظام' }));
        }

        const user = {
          id: authenticatedAdmin.id,
          full_name: authenticatedAdmin.full_name || school.director_name || school.name,
          email: authenticatedAdmin.email || school.email,
          role: 'admin',
          school_id: school.id,
          school_name: school.name_ar || school.name,
          branch_id: branchInfo?.id || authenticatedAdmin.branch_id || null,
          branch_name: branchInfo?.name || null,
          is_primary_admin: !(branchInfo?.id || authenticatedAdmin.branch_id)
        };

        const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });

        return res.end(JSON.stringify({
          success: true,
          user,
          token,
          school: {
            id: school.id,
            name: school.name_ar || school.name,
            slug: school.slug || school.domain_subdomain || school.id,
            plan: school.plan
          }
        }));
      } catch (error) {
        console.error('[school-gateway] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // Check account type (for lock screen to prevent mixing admin vs gateway)
    if (req.url === '/neon-db/check-account-type' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const { identifier, schoolId } = body;
        if (!identifier) return res.end(JSON.stringify({ type: 'none' }));
        const sid = schoolId || null;
        const id = identifier.trim();
        // Check gateway first (username match)
        let gwRows = [];
        if (sid) {
          gwRows = await dbQuery('SELECT id, username FROM gateway_accounts WHERE username = $1 AND school_id = $2 LIMIT 1', [id, sid]);
          if (gwRows.length === 0) {
            gwRows = await dbQuery('SELECT id, username FROM gateway_accounts WHERE username = $1 AND school_id IS NULL LIMIT 1', [id]);
          }
        } else {
          gwRows = await dbQuery('SELECT id, username FROM gateway_accounts WHERE username = $1 AND school_id IS NULL LIMIT 1', [id]);
        }
        if (gwRows.length > 0) return res.end(JSON.stringify({ type: 'gateway', account_type: 'gateway', username: gwRows[0].username }));
        // Check admin (email, username, or portal_username match, role='admin' only)
        let admRows = [];
        if (sid) {
          admRows = await dbQuery("SELECT id, email, role FROM system_admins WHERE school_id = $1 AND role = 'admin' AND (LOWER(email) = LOWER($2) OR LOWER(username) = LOWER($2) OR LOWER(portal_username) = LOWER($2) OR LOWER(full_name) = LOWER($2)) LIMIT 1", [sid, id]);
        } else {
          admRows = await dbQuery("SELECT id, email, role FROM system_admins WHERE role = 'admin' AND (LOWER(email) = LOWER($2) OR LOWER(username) = LOWER($2) OR LOWER(portal_username) = LOWER($2) OR LOWER(full_name) = LOWER($2)) LIMIT 1", [id]);
        }
        if (admRows.length > 0) return res.end(JSON.stringify({ type: 'admin', account_type: 'admin', email: admRows[0].email, role: admRows[0].role }));

        // Also check teachers / students / staff so the frontend can warn correctly
        const tRows = await dbQuery(
          `SELECT id, email FROM teachers WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1) OR LOWER(employee_id) = LOWER($1) LIMIT 1`, [id]);
        if (tRows.length > 0) return res.end(JSON.stringify({ type: 'teacher', account_type: 'teacher', email: tRows[0].email }));

        const sRows = await dbQuery(
          sid
            ? `SELECT id, user_email FROM students 
               WHERE (LOWER(user_email) = LOWER($1)
                   OR LOWER(username) = LOWER($1)
                   OR LOWER(student_id) = LOWER($1))
                 AND school_id = $2 AND status = 'active' LIMIT 1`
            : `SELECT id, user_email FROM students 
               WHERE (LOWER(user_email) = LOWER($1)
                   OR LOWER(username) = LOWER($1)
                   OR LOWER(student_id) = LOWER($1))
                 AND school_id IS NULL AND status = 'active' LIMIT 1`,
          sid ? [id, sid] : [id]);
        if (sRows.length > 0) return res.end(JSON.stringify({ type: 'student', account_type: 'student', email: sRows[0].user_email }));

        const stRows = await dbQuery(
          `SELECT id, email FROM staff_members WHERE LOWER(email) = LOWER($1) OR LOWER(employee_id) = LOWER($1) LIMIT 1`, [id]);
        if (stRows.length > 0) return res.end(JSON.stringify({ type: 'staff', account_type: 'staff', email: stRows[0].email }));

        return res.end(JSON.stringify({ type: 'none' }));
      } catch (e) {
        console.error('[check-account-type] error:', e.message);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: 'تعذر التحقق من نوع الحساب' }));
      }
    }

    // Gateway lock login (Option A: shared school credential; global NULL-school accounts work as fallback)
    if (req.url === '/neon-db/auth/gateway' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const { username, password, schoolId } = body;
        if (!username || !password) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Username and password are required' }));
        }

        if (!guardLoginRoute(req, res, `gateway:${String(username).trim().toLowerCase()}`)) return;

        let rows;
        if (schoolId) {
          rows = await dbQuery(
            'SELECT * FROM gateway_accounts WHERE username = $1 AND school_id = $2',
            [username, schoolId]
          );
          // Fallback: also try global NULL-school accounts (shared across all schools)
          if (rows.length === 0) {
            rows = await dbQuery('SELECT * FROM gateway_accounts WHERE username = $1 AND school_id IS NULL', [username]);
          }
        } else {
          rows = await dbQuery('SELECT * FROM gateway_accounts WHERE username = $1 AND school_id IS NULL', [username]);
        }
        if (rows.length === 0) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Invalid credentials' }));
        }

        const account = rows[0];
        let ok = false;
        try { ok = bcrypt.compareSync(password, account.password || ''); } catch { ok = false; }
        if (!ok) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Invalid credentials' }));
        }

        // Verify the account is NOT an admin account (double-check by username)
        const adminCheck = await dbQuery(
          `SELECT id FROM system_admins WHERE (LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1)) AND role = 'admin'`,
          [account.username]
        );
        if (adminCheck.length > 0) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'عذراً، هذا الحساب غير مصرح له بالدخول عبر البوابة' }));
        }

        return res.end(JSON.stringify({ success: true, school_id: account.school_id || null, account_type: 'gateway' }));
      } catch (error) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── POST /api/login — دخول المعلم/الطالب من حوارات صفحة الهبوط ──
    if (req.url === '/api/login' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const identifier = String(body.username ?? body.identifier ?? '').trim();
        const password = body.password || '';
        const role = String(body.role || '').toLowerCase();
        if (!identifier || !password || (role !== 'teacher' && role !== 'student')) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'username, password and role (teacher|student) are required' }));
        }
        if (role === 'student' && !(await studentUsernameSchemaReady)) {
          res.statusCode = 503;
          return res.end(JSON.stringify({ error: 'Student login is temporarily unavailable' }));
        }
        const table = role === 'teacher' ? 'teachers' : 'students';
        const idMatch = role === 'teacher'
          ? '(email = $1 OR employee_id = $1 OR username = $1)'
          : '(user_email = $1 OR student_id = $1 OR username = $1)';
        const rows = await dbQuery(`SELECT * FROM ${table} WHERE ${idMatch} AND status = 'active'`, [identifier]);
        if (rows.length === 0) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: role === 'teacher' ? 'Teacher account not found or inactive' : 'Student account not found or inactive' }));
        }
        const account = rows[0];
        if (!account.portal_password || !bcrypt.compareSync(password, account.portal_password)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Invalid password' }));
        }
const user = {
        id: account.id,
        full_name: account.full_name,
        email: role === 'teacher' ? account.email : account.user_email,
        role,
        school_id: account.school_id || null,
        independent_teacher_id: account.independent_teacher_id || null,
        independent_student_id: account.independent_student_id || null
      };
        const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
        return res.end(JSON.stringify({ success: true, user, token }));
      } catch (error) {
        console.error('[api/login] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // 1. Intercept unified Auth login endpoint
    if (req.url === '/neon-db/auth/login' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const { role, identifier, password, schoolId } = body;

        if (!identifier || !password) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Email/ID and password are required' }));
        }

        if (!guardLoginRoute(req, res, `${role || 'unknown'}:${String(identifier).trim().toLowerCase()}`)) return;

        // 1. Admin login
        if (role === 'admin') {
          // ── Security: verify identifier does NOT belong to a school-member account ──
          // Gateway / teacher / student / staff accounts must NEVER reach admin dashboard.
          const gateCheck = await dbQuery(
            `SELECT 'gw' AS src FROM gateway_accounts WHERE LOWER(username) = LOWER($1)
             UNION ALL
             SELECT 't'  AS src FROM teachers   WHERE LOWER(email) = LOWER($1) OR LOWER(employee_id) = LOWER($1)
             UNION ALL
             SELECT 's'  AS src FROM students    WHERE LOWER(user_email) = LOWER($1) OR LOWER(username) = LOWER($1) OR LOWER(student_id) = LOWER($1)
             LIMIT 1`,
            [identifier]
          );
          if (gateCheck.length > 0) {
            res.statusCode = 403;
            return res.end(JSON.stringify({
              error: 'Access denied: this account belongs to a school member. Use the appropriate portal.',
              error_ar: 'تم رفض الوصول: هذا الحساب تابع لأعضاء المدرسة. استخدم البوابة المناسبة.',
              blocked_type: gateCheck[0].src
            }));
          }

          // ── Resolve the admin row ──
          // The admin may arrive from the generic /login screen with no school
          // context (no ?school= link, no cached brand). Those accounts still
          // belong to a school, so looking only at school_id IS NULL wrongly
          // answered "account not found". We now search by identifier alone and
          // fall back gracefully; the session is still bound to the row's own
          // school_id, so no cross-school access is granted.
          const idMatch = `(LOWER(email) = LOWER($1)
                   OR LOWER(username) = LOWER($1)
                   OR LOWER(portal_username) = LOWER($1))`;
          let rows = [];
          if (schoolId) {
            rows = await dbQuery(
              `SELECT * FROM system_admins WHERE ${idMatch} AND school_id = $2`,
              [identifier, schoolId]
            );
          }
          if (rows.length === 0) {
            // Global admins (school_id IS NULL) first, then any school admin
            // with this identifier (covers a missing or stale cached school).
            rows = await dbQuery(
              `SELECT * FROM system_admins
               WHERE ${idMatch}
               ORDER BY (school_id IS NULL) DESC, id
               LIMIT 5`,
              [identifier]
            );
          }
          if (rows.length === 0) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Admin account not found',
              error_ar: schoolId
                ? 'لم يتم العثور على حسابك كمدير نظام في هذه المدرسة. تأكد من البريد أو استخدم رابط مدرستك.'
                : 'لم يتم العثور على حسابك كمدير نظام. تأكد من أنك تستخدم البريد الصحيح، أو افتح رابط مدرستك.'
            }));
          }
          // The same login can exist in more than one school — accept the row
          // whose password verifies instead of guessing row[0].
          const passwordMatchesAdmin = (admin) => {
            for (const hash of [admin.password, admin.portal_password]) {
              if (!hash) continue;
              try {
                if (bcrypt.compareSync(password, hash)) return true;
              } catch { /* not a bcrypt hash — fall through to plaintext */ }
              if (!String(hash).startsWith('$2') && String(hash) === String(password)) return true;
            }
            return false;
          };
          const adminRow = rows.find(passwordMatchesAdmin);
          if (!adminRow) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Invalid admin credentials',
              error_ar: 'كلمة المرور غير صحيحة، يرجى المحاولة مرة أخرى.'
            }));
          }
          // ── Security: bind session to school_id ──
          // No hard mismatch check here: the credentials were verified against
          // this exact row and the token below is bound to adminRow.school_id.
          // A stale cached school on the browser must not lock a real admin out.
          if (schoolId && adminRow.school_id && String(adminRow.school_id) !== String(schoolId)) {
            console.warn('[auth/login] admin school context mismatch — using account school', {
              requested: schoolId, actual: adminRow.school_id, admin: adminRow.email
            });
          }
          const user = {
              id: adminRow.id,
              full_name: adminRow.full_name,
              email: adminRow.email,
              role: 'admin',
              school_id: adminRow.school_id || null
          };
          const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
          return res.end(JSON.stringify({
            success: true,
            user,
            token
          }));
        }

        // 2. Teacher login
        if (role === 'teacher') {
           let rows;
           if (schoolId) {
             rows = await dbQuery(
               `SELECT * FROM teachers
                WHERE (LOWER(email) = LOWER($1)
                    OR LOWER(employee_id) = LOWER($1)
                    OR LOWER(username) = LOWER($1))
                  AND school_id = $2 AND status = 'active'`,
               [identifier, schoolId]
             );
             if (rows.length === 0) {
               rows = await dbQuery(
                 `SELECT * FROM teachers
                  WHERE (LOWER(email) = LOWER($1)
                      OR LOWER(employee_id) = LOWER($1)
                      OR LOWER(username) = LOWER($1))
                    AND school_id IS NULL AND status = 'active'`,
                 [identifier]
               );
             }
           } else {
             rows = await dbQuery(
               `SELECT * FROM teachers
                WHERE (LOWER(email) = LOWER($1)
                    OR LOWER(employee_id) = LOWER($1)
                    OR LOWER(username) = LOWER($1))
                  AND school_id IS NULL AND status = 'active'`,
               [identifier]
             );
             if (rows.length === 0) {
               rows = await dbQuery(
                 `SELECT * FROM teachers
                  WHERE (LOWER(email) = LOWER($1)
                      OR LOWER(employee_id) = LOWER($1)
                      OR LOWER(username) = LOWER($1))
                    AND status = 'active'
                  LIMIT 1`,
                 [identifier]
               );
             }
           }
           if (rows.length === 0) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Teacher account not found or inactive',
              error_ar: 'لم يتم العثور على حساب المعلم أو أن الحساب غير نشط حالياً. تأكد من استخدام البريد أو الرقم الوظيفي الصحيح.'
            }));
          }
          const teacher = rows[0];
          if (!bcrypt.compareSync(password, teacher.portal_password)) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Invalid password',
              error_ar: 'كلمة المرور غير صحيحة، يرجى المحاولة مرة أخرى.'
            }));
          }
const user = {
               id: teacher.id,
               full_name: teacher.full_name,
               email: teacher.email,
               role: 'teacher',
               school_id: teacher.school_id || null,
               independent_teacher_id: teacher.independent_teacher_id || null
           };
           const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
           return res.end(JSON.stringify({
             success: true,
             user,
             token
           }));
        }

        // 3. Student login
        if (role === 'student') {
           if (!(await studentUsernameSchemaReady)) {
             res.statusCode = 503;
             return res.end(JSON.stringify({ error: 'Student login is temporarily unavailable' }));
           }
           let rows;
           if (schoolId) {
             rows = await dbQuery(
               `SELECT * FROM students
                WHERE (LOWER(user_email) = LOWER($1)
                    OR LOWER(student_id) = LOWER($1)
                    OR LOWER(username) = LOWER($1))
                  AND school_id = $2 AND status = 'active'`,
               [identifier, schoolId]
             );
             if (rows.length === 0) {
               rows = await dbQuery(
                 `SELECT * FROM students
                  WHERE (LOWER(user_email) = LOWER($1)
                      OR LOWER(student_id) = LOWER($1)
                      OR LOWER(username) = LOWER($1))
                    AND school_id IS NULL AND status = 'active'`,
                 [identifier]
               );
             }
           } else {
             rows = await dbQuery(
               `SELECT * FROM students
                WHERE (LOWER(user_email) = LOWER($1)
                    OR LOWER(student_id) = LOWER($1)
                    OR LOWER(username) = LOWER($1))
                  AND school_id IS NULL AND status = 'active'`,
               [identifier]
             );
             if (rows.length === 0) {
               rows = await dbQuery(
                 `SELECT * FROM students
                  WHERE (LOWER(user_email) = LOWER($1)
                      OR LOWER(student_id) = LOWER($1)
                      OR LOWER(username) = LOWER($1))
                    AND status = 'active'
                  LIMIT 1`,
                 [identifier]
               );
             }
           }
          if (rows.length === 0) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Student account not found or inactive',
              error_ar: 'لم يتم العثور على حساب الطالب أو أن الحساب غير نشط حالياً. تأكد من استخدام البريد أو الرقم الأكاديمي الصحيح.'
            }));
          }
          let student = null;
          for (const candidate of rows) {
            let passwordMatches = false;
            try {
              passwordMatches = !!candidate.portal_password && bcrypt.compareSync(password, candidate.portal_password);
            } catch {
              passwordMatches = false;
            }

            const legacyPlainPasswordMatches = candidate.portal_password_plain === password
              || (
                typeof candidate.portal_password === 'string'
                && !/^\$2[aby]\$\d{2}\$/.test(candidate.portal_password)
                && candidate.portal_password === password
              );
            if (!passwordMatches && legacyPlainPasswordMatches) {
              candidate.portal_password = hashPassword(password);
              await dbQuery(
                'UPDATE students SET portal_password = $1, portal_password_plain = $2 WHERE id = $3',
                [candidate.portal_password, password, candidate.id]
              );
              passwordMatches = true;
            }

            if (passwordMatches) {
              student = candidate;
              break;
            }
          }
          if (!student) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Invalid password',
              error_ar: 'كلمة المرور غير صحيحة، يرجى المحاولة مرة أخرى.'
            }));
          }
          const user = {
               id: student.id,
               full_name: student.full_name,
               email: student.user_email,
               role: 'student',
               school_id: student.school_id || null,
               independent_student_id: student.independent_student_id || null
           };
           const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
           return res.end(JSON.stringify({
             success: true,
             user,
             token
           }));
         }

        // 4. Parent login
        if (role === 'parent') {
          let rows;
          if (schoolId) {
            rows = await dbQuery(
              `SELECT * FROM students
               WHERE (LOWER(parent_email) = LOWER($1) OR LOWER(parent_name) = LOWER($1))
                 AND school_id = $2 AND status = 'active'`,
              [identifier, schoolId]
            );
            if (rows.length === 0) {
              rows = await dbQuery(
                `SELECT * FROM students
                 WHERE (LOWER(parent_email) = LOWER($1) OR LOWER(parent_name) = LOWER($1))
                   AND school_id IS NULL AND status = 'active'`,
                [identifier]
              );
            }
          } else {
            rows = await dbQuery(
              `SELECT * FROM students
               WHERE (LOWER(parent_email) = LOWER($1) OR LOWER(parent_name) = LOWER($1))
                 AND school_id IS NULL AND status = 'active'`,
              [identifier]
            );
            if (rows.length === 0) {
              rows = await dbQuery(
                `SELECT * FROM students
                 WHERE (LOWER(parent_email) = LOWER($1) OR LOWER(parent_name) = LOWER($1))
                   AND status = 'active'
                 LIMIT 1`,
                [identifier]
              );
            }
          }
          if (rows.length === 0) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'No student accounts found linked to this parent email',
              error_ar: 'لم يتم العثور على أي حساب طالب مرتبط بهذا البريد لولي الأمر.'
            }));
          }
          const student = rows[0];
          if (!bcrypt.compareSync(password, student.parent_password)) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Invalid password',
              error_ar: 'كلمة المرور غير صحيحة، يرجى المحاولة مرة أخرى.'
            }));
          }
          const user = {
              id: 'parent-' + student.id,
              full_name: student.parent_name || 'Parent',
              email: student.parent_email,
              role: 'parent',
              student_id: student.id,
              school_id: student.school_id || null
          };
          const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
          return res.end(JSON.stringify({
            success: true,
            user,
            token
          }));
        }

        // 5. Bus supervisor login
        if (role === 'bus') {
const rows = await dbQuery(
              `SELECT * FROM supervisors
               WHERE LOWER(email) = LOWER($1)
                 AND status = 'active'`,
              [identifier]
            );
          if (rows.length === 0) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Bus supervisor account not found or inactive',
              error_ar: 'لم يتم العثور على حساب مشرف الحافلة أو أن الحساب غير نشط حالياً.'
            }));
          }
          const supervisor = rows[0];
          if (!bcrypt.compareSync(password, supervisor.portal_password)) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Invalid password',
              error_ar: 'كلمة المرور غير صحيحة، يرجى المحاولة مرة أخرى.'
            }));
          }
          const user = {
              id: supervisor.id,
              full_name: supervisor.full_name,
              email: supervisor.email,
              role: 'bus',
              school_id: supervisor.school_id || null
          };
          const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
          return res.end(JSON.stringify({
            success: true,
            user,
            token
          }));
        }

        // 6. Staff members login (staff_members table)
        if (role === 'staff') {
          let rows;
          if (schoolId) {
            rows = await dbQuery(
              `SELECT * FROM staff_members
               WHERE (LOWER(email) = LOWER($1)
                   OR LOWER(employee_id) = LOWER($1))
                 AND school_id = $2 AND status = 'active'`,
              [identifier, schoolId]
            );
          } else {
            rows = await dbQuery(
              `SELECT * FROM staff_members
               WHERE (LOWER(email) = LOWER($1)
                   OR LOWER(employee_id) = LOWER($1))
                 AND status = 'active'`,
              [identifier]
            );
          }
          if (rows.length === 0) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Staff account not found or inactive',
              error_ar: 'لم يتم العثور على حساب الموظف أو أن الحساب غير نشط حالياً.'
            }));
          }
          const staff = rows[0];
          if (!bcrypt.compareSync(password, staff.portal_password)) {
            res.statusCode = 401;
            return res.end(JSON.stringify({
              error: 'Invalid password',
              error_ar: 'كلمة المرور غير صحيحة، يرجى المحاولة مرة أخرى.'
            }));
          }
          
          let staffRole = staff.role || 'staff';
          if (staffRole === 'store_keeper') staffRole = 'store';
          
          const user = {
              id: staff.id,
              full_name: staff.full_name,
              email: staff.email,
              role: staffRole,
              school_id: staff.school_id || null
          };
          const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
          return res.end(JSON.stringify({
            success: true,
            user,
            token
          }));
        }

        res.statusCode = 400;
        return res.end(JSON.stringify({ error: 'Invalid portal role selected' }));

      } catch (error) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── GET /api/health — public keep-alive health check (no auth, no DB) ──
    if (req.url === '/api/health' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      res.statusCode = 200;
      return res.end(JSON.stringify({ status: 'ok' }));
    }

    // ── Webhook routes (public, no auth) ──
    if (req.url.startsWith('/webhook/')) {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/webhook/subscription/renew' && req.method === 'POST') {
        return handleManualRenew(req, res);
      }
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: 'Webhook not found' }));
    }

    // ── POST /api/founder-login — server-side founder auth → JWT (fail closed if env missing) ──
    if (req.url === '/api/founder-login' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        // trim env (dashboard paste often adds stray whitespace/newlines)
        const FE = String(process.env.FOUNDER_EMAIL || '').trim(), FP = String(process.env.FOUNDER_PASSWORD || '').trim();
        if (!FE || !FP) {
          res.statusCode = 503;
          return res.end(JSON.stringify({ error: 'Founder credentials not configured on server (set FOUNDER_EMAIL/FOUNDER_PASSWORD)' }));
        }
        const body = await parseBody(req);
        if (!safeEqualStr(String(body.email || '').trim(), FE) || !safeEqualStr(body.password, FP)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Invalid founder credentials' }));
        }
        const token = jwt.sign({ role: 'founder', email: FE }, JWT_SECRET, { expiresIn: '24h' });
        return res.end(JSON.stringify({ success: true, token, user: { role: 'founder', email: FE } }));
      } catch (error) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Approve Student Endpoint (Founder action) ──
    if ((req.url === '/api/approve-student' || req.url === '/neon-db/approve-student') && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Founder auth required' }));
        }
        const body = await parseBody(req);
        const { requestId, username, password, school_id } = body;
        if (!requestId || !username || !password) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'requestId, username, and password are required' }));
        }

        const reqRows = await dbQuery('SELECT * FROM registration_requests WHERE id = $1', [requestId]);
        if (reqRows.length === 0) {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: 'Request not found' }));
        }
        const reg = reqRows[0];

        const hashedPassword = hashPassword(password);
        const studentId = `STU-${Date.now().toString().slice(-6)}`;
        const indStudentId = `IND-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 6)}`;
        const resolvedSchoolId = await resolveSchoolIdForRegistration(
          reg.school_id || school_id,
          reg.school_name
        );
        if (!resolvedSchoolId) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'School context is required to approve this student' }));
        }
        const branchId = await resolveBranchForSchool(resolvedSchoolId, reg.branch_id);
        const academicYearId = await getActiveAcademicYearId(resolvedSchoolId);

        // Check if student already exists with this user_email
        const existing = await dbQuery('SELECT id FROM students WHERE user_email = $1', [username.trim().toLowerCase()]);
        if (existing.length > 0) {
          await dbQuery(
            `UPDATE students
             SET full_name = $1, phone = $2, grade = $3, parent_name = $4, parent_phone = $5, parent_email = $6, school_name = $7, city = $8, portal_password = $9, portal_password_plain = $10, student_type = 'school', status = 'active', school_id = $11, branch_id = $12, academic_year_id = $13, username = $14, independent_student_id = $15
             WHERE user_email = $16`,
            [
              reg.full_name || 'طالب',
              reg.phone || null,
              reg.grade || null,
              reg.director_name || null,
              reg.phone || null,
              reg.email || null,
              reg.school_name || null,
              reg.country || null,
              hashedPassword,
              password,
              resolvedSchoolId,
              branchId,
              academicYearId,
              username.trim().toLowerCase(),
              indStudentId,
              username.trim().toLowerCase()
            ]
          );
        } else {
          await dbQuery(
            `INSERT INTO students (full_name, user_email, student_id, phone, grade, parent_name, parent_phone, parent_email, school_name, city, status, portal_password, portal_password_plain, student_type, school_id, username, independent_student_id, branch_id, academic_year_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active', $11, $12, 'school', $13, $14, $15, $16, $17)`,
            [
              reg.full_name || 'طالب جديد',
              username.trim().toLowerCase(),
              studentId,
              reg.phone || null,
              reg.grade || null,
              reg.director_name || null,
              reg.phone || null,
              reg.email || null,
              reg.school_name || null,
              reg.country || null,
              hashedPassword,
              password,
              resolvedSchoolId,
              username.trim().toLowerCase(),
              indStudentId,
              branchId,
              academicYearId
            ]
          );
        }

        // Update registration request
        await dbQuery(
          `UPDATE registration_requests
           SET status = 'approved', username_generated = $1, password_generated = $2, reviewed_at = CURRENT_TIMESTAMP
           WHERE id = $3`,
          [username.trim(), password, requestId]
        );

        return res.end(JSON.stringify({ success: true, message: 'Student approved successfully', studentId, independentStudentId: indStudentId }));
      } catch (error) {
        console.error('[approve-student] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Approve Teacher Endpoint (Founder action) ──
    if ((req.url === '/api/approve-teacher' || req.url === '/neon-db/approve-teacher') && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Founder auth required' }));
        }
        const body = await parseBody(req);
        const { requestId, username, password, school_id } = body;
        if (!requestId || !username || !password) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'requestId, username, and password are required' }));
        }

        const reqRows = await dbQuery('SELECT * FROM registration_requests WHERE id = $1', [requestId]);
        if (reqRows.length === 0) {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: 'Request not found' }));
        }
        const reg = reqRows[0];

        const hashedPassword = hashPassword(password);
        const empId = `TCH-${Date.now().toString().slice(-6)}`;
        const indTeacherId = `IND-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 6)}`;
        const resolvedSchoolId = await resolveSchoolIdForRegistration(
          reg.school_id || school_id,
          reg.school_name
        );
        const branchId = await resolveBranchForSchool(resolvedSchoolId, reg.branch_id);
        const academicYearId = await getActiveAcademicYearId(resolvedSchoolId);
        const teacherType = resolvedSchoolId ? 'school' : 'independent';

        const existing = await dbQuery('SELECT id FROM teachers WHERE email = $1', [username.trim().toLowerCase()]);
        if (existing.length > 0) {
          await dbQuery(
            `UPDATE teachers
             SET full_name = $1, phone = $2, subjects = $3, experience_years = $4, bio = $5, portal_password = $6, portal_password_plain = $7, teacher_type = $8, status = 'active', school_id = $9, branch_id = $10, academic_year_id = $11, username = $12, independent_teacher_id = $13
             WHERE email = $14`,
             [
               reg.full_name || 'معلم',
               reg.phone || null,
               reg.subjects || null,
               parseInt(reg.experience_years) || null,
               reg.bio || null,
               hashedPassword,
               password,
               teacherType,
               resolvedSchoolId,
               branchId,
               academicYearId,
               username.trim().toLowerCase(),
               indTeacherId,
               username.trim().toLowerCase()
             ]
           );
        } else {
          await dbQuery(
            `INSERT INTO teachers (full_name, email, employee_id, phone, subjects, experience_years, bio, status, portal_password, portal_password_plain, teacher_type, school_id, username, independent_teacher_id, branch_id, academic_year_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11, $12, $13, $14, $15)`,
            [
              reg.full_name || 'معلم جديد',
              username.trim().toLowerCase(),
              empId,
              reg.phone || null,
              reg.subjects || null,
              parseInt(reg.experience_years) || null,
              reg.bio || null,
              hashedPassword,
              password,
              teacherType,
              resolvedSchoolId,
              username.trim().toLowerCase(),
              indTeacherId,
              branchId,
              academicYearId
            ]
          );
        }

        // Update registration request
        await dbQuery(
          `UPDATE registration_requests
           SET status = 'approved', username_generated = $1, password_generated = $2, reviewed_at = CURRENT_TIMESTAMP
           WHERE id = $3`,
          [username.trim(), password, requestId]
        );

        return res.end(JSON.stringify({ success: true, message: 'Teacher approved successfully', empId, independentTeacherId: indTeacherId }));
      } catch (error) {
        console.error('[approve-teacher] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── POST /api/reset-portal-password — إعادة تعيين كلمة مرور معلم/طالب حالي (Founder) ──
    if ((req.url === '/api/reset-portal-password' || req.url === '/neon-db/reset-portal-password') && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Founder auth required' }));
        }
        const body = await parseBody(req);
        const { role, id, newPassword } = body;
        if ((role !== 'teacher' && role !== 'student') || !id || !newPassword || String(newPassword).length < 4) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'role (teacher|student), id, and newPassword (min 4 chars) are required' }));
        }
        const table = role === 'teacher' ? 'teachers' : 'students';
        const loginField = role === 'teacher' ? 'email' : 'user_email';
        const rows = await dbQuery(`SELECT id, ${loginField} AS login FROM ${table} WHERE id = $1`, [id]);
        if (rows.length === 0) {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: 'Account not found' }));
        }
        const hashedPassword = hashPassword(String(newPassword));
        await dbQuery(`UPDATE ${table} SET portal_password = $1, portal_password_plain = $2 WHERE id = $3`, [hashedPassword, String(newPassword), id]);
        // Sync the approved registration request so the credentials popup shows the new password
        try {
          await dbQuery(
            `UPDATE registration_requests SET password_generated = $1 WHERE status = 'approved' AND LOWER(username_generated) = LOWER($2)`,
            [String(newPassword), String(rows[0].login || '')]
          );
        } catch (e) { console.error('[reset-portal-password] request sync:', e.message); }
        return res.end(JSON.stringify({ success: true }));
      } catch (error) {
        console.error('[reset-portal-password] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Teacher Subscription Request ──
    if (req.url === '/api/teacher-subscription-request' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const { teacherName, teacherEmail, teacherPhone, planType, amount, receiptFile, receiptName } = body;
        if (!teacherName || !teacherEmail) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'teacherName and teacherEmail are required' }));
        }

        let receiptUrl = null;
        if (receiptFile) {
          const fs = await import('fs');
          const pathMod = await import('path');
          const uploadDir = pathMod.join(process.cwd(), 'public', 'uploads');
          if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
          const buffer = Buffer.from(receiptFile, 'base64');
          const safeName = `${Date.now()}_${(receiptName || 'receipt').replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
          const filePath = pathMod.join(uploadDir, safeName);
          fs.writeFileSync(filePath, buffer);
          receiptUrl = `/uploads/${safeName}`;
        }

         const teacherSchool = await dbQuery(`SELECT school_id FROM teachers WHERE email = $1 LIMIT 1`, [teacherEmail]);
         const subSchoolId = teacherSchool.length > 0 ? teacherSchool[0].school_id : null;

         const result = await dbQuery(
           `INSERT INTO teacher_subscription_requests (teacher_name, teacher_email, teacher_phone, plan_type, amount, receipt_url, school_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
           [teacherName, teacherEmail, teacherPhone || null, planType || 'monthly', amount || 0, receiptUrl, subSchoolId]
        );
        return res.end(JSON.stringify({ success: true, id: result[0].id }));
      } catch (error) {
        console.error('[teacher-subscription-request] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Student Bond Request ──
    if (req.url === '/api/student-bond-request' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const { studentId, studentName, studentEmail, teacherId, teacherName, requestMessage, receiptFile, receiptName } = body;
        if (!studentId || !studentName || !teacherId || !teacherName) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'studentId, studentName, teacherId, and teacherName are required' }));
        }

        let receiptUrl = null;
        if (receiptFile) {
          const fs = await import('fs');
          const pathMod = await import('path');
          const uploadDir = pathMod.join(process.cwd(), 'public', 'uploads');
          if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
          const buffer = Buffer.from(receiptFile, 'base64');
          const safeName = `${Date.now()}_${(receiptName || 'receipt').replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
          const filePath = pathMod.join(uploadDir, safeName);
          fs.writeFileSync(filePath, buffer);
          receiptUrl = `/uploads/${safeName}`;
        }

        let resolvedTeacherId = teacherId;
        if (typeof teacherId === 'string' && teacherId.startsWith('IND-')) {
          const resolved = await dbQuery(`SELECT id FROM teachers WHERE independent_teacher_id = $1 LIMIT 1`, [teacherId]);
          if (resolved.length > 0) resolvedTeacherId = resolved[0].id;
        }

        let resolvedStudentId = studentId;
        if (typeof studentId === 'string' && studentId.startsWith('STU-')) {
          const resolved = await dbQuery(`SELECT id FROM students WHERE independent_student_id = $1 LIMIT 1`, [studentId]);
          if (resolved.length > 0) resolvedStudentId = resolved[0].id;
        }

        const teacherSchool = await dbQuery(`SELECT school_id FROM teachers WHERE id = $1 LIMIT 1`, [resolvedTeacherId]);
        const bondSchoolId = teacherSchool.length > 0 ? teacherSchool[0].school_id : null;

        const result = await dbQuery(
          `INSERT INTO student_teacher_bonds (student_id, student_name, student_email, teacher_id, teacher_name, status, request_message, receipt_url, school_id)
           VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8) RETURNING id`,
          [resolvedStudentId, studentName, studentEmail || null, resolvedTeacherId, teacherName, requestMessage || null, receiptUrl, bondSchoolId]
        );
        return res.end(JSON.stringify({ success: true, id: result[0].id }));
      } catch (error) {
        console.error('[student-bond-request] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Teacher Bond Approve (own bonds only) ──
    if (req.url === '/api/teacher-bond-approve' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const me = getBearerUser(req);
        if (!me) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Auth required' }));
        }
        const body = await parseBody(req);
        const { bondId, portalUsername, portalPassword } = body;
        if (!bondId) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'bondId is required' }));
        }
        if (me.role !== 'founder') {
          const own = await dbQuery(
            `SELECT b.id FROM student_teacher_bonds b JOIN teachers t ON t.id = b.teacher_id WHERE b.id = $1 AND b.teacher_id = $2 AND (b.school_id = t.school_id OR t.school_id IS NULL)`,
            [bondId, me.id]
          );
          if (me.role !== 'teacher' || own.length === 0) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'Forbidden' }));
          }
        }

        const hashedPw = hashPassword(portalPassword);
        const teacherAcc = await dbQuery('SELECT bank_account FROM teachers WHERE id = $1', [me.id]);
        const bankAccount = teacherAcc[0]?.bank_account || null;
        await dbQuery(
          `UPDATE student_teacher_bonds SET status = 'approved', portal_username = $1, portal_password = $2, payment_status = 'pending_payment', teacher_bank_account = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $4`,
          [portalUsername || null, hashedPw, bankAccount, bondId]
        );
         return res.end(JSON.stringify({ success: true, bankAccount }));
       } catch (error) {
         console.error('[teacher-bond-approve] error:', error);
         res.statusCode = 500;
         return res.end(JSON.stringify({ error: error.message }));
       }
     }

      // ── Bond Upload Payment Receipt ──
      if (req.url === '/api/bond-upload-receipt' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const me = getBearerUser(req);
          if (!me) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
          const body = await parseBody(req);
          const { bondId, receiptFile, receiptName } = body;
           const bond = await dbQuery('SELECT id, student_id, school_id FROM student_teacher_bonds WHERE id = $1', [bondId]);
           if (!bond[0]) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Bond not found' })); }
           if (bond[0].student_id !== me.id && me.role !== 'founder') { res.statusCode = 403; return res.end(JSON.stringify({ error: 'Forbidden' })); }
           if (!receiptFile) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'receiptFile required' })); }
           const fs = await import('fs');
           const pathMod = await import('path');
           const uploadDir = pathMod.join(process.cwd(), 'public', 'uploads');
           if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
           const safeName = `${bondId}_receipt_${Date.now()}.png`;
           fs.writeFileSync(pathMod.join(uploadDir, safeName), Buffer.from(receiptFile, 'base64'));
           await dbQuery(
             `UPDATE student_teacher_bonds SET payment_receipt_url = $1, payment_status = 'receipt_uploaded', updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND school_id = $3`,
             [`/uploads/${safeName}`, bondId, bond[0].school_id]
           );
           await dbQuery(
             `INSERT INTO bond_payments (bond_id, student_id, teacher_id, receipt_url, status, school_id)
              SELECT $1, student_id, teacher_id, $2, 'receipt_uploaded', school_id FROM student_teacher_bonds WHERE id = $1`,
             [bondId, `/uploads/${safeName}`]
           );
          return res.end(JSON.stringify({ success: true }));
        } catch (error) {
          console.error('[bond-upload-receipt] error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

       // ── Teacher Profile (GET/UPDATE) ──
        if (req.url.startsWith('/api/teacher-profile') && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const me = getBearerUser(req);
          if (!me) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
          const lookupId = me.independent_teacher_id || me.id;
          const data = await dbQuery('SELECT id, full_name, email, bank_account, avatar_url, independent_teacher_id FROM teachers WHERE (id = $1 OR independent_teacher_id = $1) AND (school_id = $2 OR school_id IS NULL) LIMIT 1', [lookupId, me.school_id]);
          if (!data[0]) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Teacher not found' })); }
          return res.end(JSON.stringify({ success: true, ...data[0] }));
        } catch (error) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

       if (req.url.startsWith('/api/teacher-profile') && req.method === 'PATCH') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const me = getBearerUser(req);
          if (!me) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
          const meId = me.independent_teacher_id || me.id;
          const body = await parseBody(req);
          let { bank_account, avatar_url, avatarFile, avatarName } = body;
          if (avatarFile) {
            try {
              const fs = await import('fs');
              const pathMod = await import('path');
              const uploadDir = pathMod.join(process.cwd(), 'public', 'uploads');
              if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
              const safeName = `teacher_${meId}_avatar_${Date.now()}.png`;
              fs.writeFileSync(pathMod.join(uploadDir, safeName), Buffer.from(avatarFile, 'base64'));
            } catch {}
            const ext = (avatarName || '').toLowerCase().endsWith('.jpg') || (avatarName || '').toLowerCase().endsWith('.jpeg') ? 'jpeg' : 'png';
            avatar_url = `data:image/${ext};base64,${avatarFile}`;
          }
          const updates = [];
          const vals = [];
          let idx = 1;
          if (bank_account !== undefined) { updates.push(`bank_account = $${idx++}`); vals.push(bank_account); }
          if (avatar_url !== undefined) { updates.push(`avatar_url = $${idx++}`); vals.push(avatar_url); }
          if (updates.length === 0) return res.end(JSON.stringify({ success: true }));
          updates.push(`updated_at = CURRENT_TIMESTAMP`);
          vals.push(meId);
          if (bank_account) {
            await dbQuery(`UPDATE student_teacher_bonds SET teacher_bank_account = $1 WHERE teacher_id = $2 AND payment_status IN ('pending_payment','receipt_uploaded') AND (teacher_bank_account IS NULL OR teacher_bank_account = '')`, [bank_account, meId]).catch(()=>{});
          }
          await dbQuery(`UPDATE teachers SET ${updates.join(', ')} WHERE (id = $1 OR independent_teacher_id = $1) AND (school_id = $2 OR school_id IS NULL)`, [...vals.slice(0, -1), vals[vals.length - 1], meId, me.school_id]);
          return res.end(JSON.stringify({ success: true, avatar_url }));
        } catch (error) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── GET /api/teacher/dashboard-stats — إحصائيات وتنبيهات لوحة تحكم المعلم ──
      // All values are computed live from PostgreSQL for the authenticated teacher
      // (JWT identity). No mock/static values. Every query is scoped by school_id
      // (multi-tenancy) plus branch_id on tables that carry it.
      if ((req.url === '/api/teacher/dashboard-stats' || req.url.startsWith('/api/teacher/dashboard-stats?') || req.url === '/neon-db/teacher/dashboard-stats' || req.url.startsWith('/neon-db/teacher/dashboard-stats?')) && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const me = getBearerUser(req);
          if (!me) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
          if (me.role !== 'teacher') { res.statusCode = 403; return res.end(JSON.stringify({ error: 'Teacher access only' })); }

          const lookupId = String(me.independent_teacher_id || me.id || '');
          const teacherRows = await dbQuery(
            `SELECT id, full_name, school_id, branch_id, independent_teacher_id
             FROM teachers WHERE (id::text = $1 OR independent_teacher_id = $1) LIMIT 1`,
            [lookupId]
          );
          if (teacherRows.length === 0) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Teacher not found' })); }
          const teacher = teacherRows[0];
          const teacherUuid = String(teacher.id);
          const schoolId = teacher.school_id ? String(teacher.school_id) : null;
          const branchId = teacher.branch_id ? String(teacher.branch_id) : null;
          // Identity set for TEXT columns (student_grades.teacher_id, class_schedules.teacher_id, virtual_sessions.teacher_id)
          const textKeys = [teacherUuid, String(me.id || ''), teacher.independent_teacher_id ? String(teacher.independent_teacher_id) : null]
            .filter((v, i, a) => v && a.indexOf(v) === i);

          // Never let one failing aggregate break the whole dashboard: default to empty/zero.
          const safe = async (q, p, fb) => {
            try { return await dbQuery(q, p); } catch (e) { console.error('[teacher/dashboard-stats]', e.message); return fb; }
          };
          // Percentage expression shared by grade aggregates (score may be raw points or already a percent).
          const PCT = `CASE WHEN COALESCE(max_score, 0) <> 0 THEN (COALESCE(score, 0) / NULLIF(max_score, 0)) * 100 ELSE COALESCE(score, 0) END`;
          // Ownership predicate for tables with (teacher_id UUID, independent_teacher_id TEXT).
          const ownedBy = (alias, keysParam, indParam) => `(${alias}.teacher_id::text = ANY(${keysParam}) OR ${alias}.independent_teacher_id = ANY(${indParam}))`;
          const indKeys = textKeys.filter(Boolean);

          // 1) Total students — school (+branch) scope; independent teachers fall back to actually-linked students.
          let totalStudents = 0;
          if (schoolId) {
            const params = [schoolId];
            let q = `SELECT COUNT(*)::int AS n FROM students WHERE school_id = $1`;
            if (branchId) { params.push(branchId); q += ` AND branch_id = $2`; }
            totalStudents = (await safe(q, params, [{ n: 0 }]))[0]?.n ?? 0;
          } else {
            const linked = await safe(
              `SELECT COUNT(DISTINCT sid)::int AS n FROM (
                 SELECT student_id::text AS sid FROM student_grades WHERE teacher_id = ANY($1)
                 UNION
                 SELECT student_id::text AS sid FROM teacher_submissions WHERE ${ownedBy('teacher_submissions', '$1', '$1')}
               ) s`,
              [textKeys], [{ n: 0 }]
            );
            totalStudents = linked[0]?.n ?? 0;
          }

          // 2) Grades aggregate + performance distribution (real recorded scores only).
          const gradeScope = schoolId ? ` AND school_id = $2` : ``;
          const gradeParams = schoolId ? [textKeys, schoolId] : [textKeys];
          const gradeAgg = (await safe(
            `SELECT COUNT(*)::int AS n,
                    COALESCE(AVG(${PCT}), 0)::float AS avg_pct,
                    COALESCE(SUM(CASE WHEN ${PCT} >= 85 THEN 1 ELSE 0 END), 0)::int AS excellent,
                    COALESCE(SUM(CASE WHEN ${PCT} >= 60 AND ${PCT} < 85 THEN 1 ELSE 0 END), 0)::int AS good,
                    COALESCE(SUM(CASE WHEN ${PCT} < 60 THEN 1 ELSE 0 END), 0)::int AS needs_help
             FROM student_grades WHERE teacher_id = ANY($1)${gradeScope}`,
            gradeParams, [{ n: 0, avg_pct: 0, excellent: 0, good: 0, needs_help: 0 }]
          ))[0] || { n: 0, avg_pct: 0, excellent: 0, good: 0, needs_help: 0 };

          // Students needing academic support (distinct students averaging below 60%).
          const needHelpRows = await safe(
            `SELECT COUNT(*)::int AS n FROM (
               SELECT student_id FROM student_grades WHERE teacher_id = ANY($1)${gradeScope}
               GROUP BY student_id HAVING AVG(${PCT}) < 60
             ) s`,
            gradeParams, [{ n: 0 }]
          );
          const needHelpCount = needHelpRows[0]?.n ?? 0;

          // 3) Assignments: total created + completed (graded submissions) + pending grading.
          const assignParams = schoolId ? [textKeys, schoolId] : [textKeys];
          const assignTotal = (await safe(
            `SELECT COUNT(*)::int AS n FROM teacher_assignments WHERE ${ownedBy('teacher_assignments', '$1', '$1')}${schoolId ? ` AND teacher_assignments.school_id = $2` : ``}`,
            assignParams, [{ n: 0 }]
          ))[0]?.n ?? 0;
          const subBase = `FROM teacher_submissions WHERE ${ownedBy('teacher_submissions', '$1', '$1')}${schoolId ? ` AND teacher_submissions.school_id = $2` : ``}`;
          const completedAssignments = (await safe(`SELECT COUNT(*)::int AS n ${subBase} AND graded_at IS NOT NULL`, assignParams, [{ n: 0 }]))[0]?.n ?? 0;
          const pendingGrading = (await safe(`SELECT COUNT(*)::int AS n ${subBase} AND graded_at IS NULL`, assignParams, [{ n: 0 }]))[0]?.n ?? 0;

          // 4) Real teaching hours (live classes duration + completed virtual sessions duration).
          const liveMinutes = (await safe(
            `SELECT COALESCE(SUM(duration_minutes), 0)::int AS n FROM teacher_live_classes WHERE ${ownedBy('teacher_live_classes', '$1', '$1')}${schoolId ? ` AND teacher_live_classes.school_id = $2` : ``}`,
            assignParams, [{ n: 0 }]
          ))[0]?.n ?? 0;
          const virtualMinutes = (await safe(
            `SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (ended_at - started_at)) / 60), 0)::int AS n
             FROM virtual_sessions WHERE teacher_id = ANY($1) AND started_at IS NOT NULL AND ended_at IS NOT NULL${schoolId ? ` AND school_id = $2` : ``}`,
            gradeParams, [{ n: 0 }]
          ))[0]?.n ?? 0;
          const teachingHours = Math.round(((liveMinutes + virtualMinutes) / 60) * 10) / 10;

          // 5) Today's lessons (class schedules + live classes scheduled today).
          const weekday = new Date().toLocaleDateString('en-US', { weekday: 'long' });
          const schedParams = schoolId ? [textKeys, weekday, schoolId] : [textKeys, weekday];
          let scheduleRows = await safe(
            `SELECT id, subject_name, grade, section, start_time, end_time, room
             FROM class_schedules WHERE teacher_id = ANY($1) AND day_of_week = $2${schoolId ? ` AND school_id = $3` : ``}
             ORDER BY start_time LIMIT 10`,
            schedParams, []
          );
          const liveToday = await safe(
            `SELECT id, title AS subject_name, subject, scheduled_at, duration_minutes, status, room_token
             FROM teacher_live_classes WHERE ${ownedBy('teacher_live_classes', '$1', '$1')}
             AND scheduled_at::date = CURRENT_DATE${schoolId ? ` AND teacher_live_classes.school_id = $2` : ``}
             ORDER BY scheduled_at LIMIT 10`,
            assignParams, []
          );
          const nowHHMM = new Date().toTimeString().slice(0, 5);
          const timeStatus = (s, e) => {
            const t = String(s || '').slice(0, 5), x = String(e || '').slice(0, 5);
            if (!/^\d{2}:\d{2}$/.test(t) || !/^\d{2}:\d{2}$/.test(x)) return 'upcoming';
            if (nowHHMM < t) return 'upcoming';
            if (nowHHMM <= x) return 'active';
            return 'finished';
          };
          const todayLessons = [];
          for (const r of scheduleRows) {
            let enrolled = 0;
            if (schoolId && r.grade) {
              const p = [schoolId, String(r.grade)];
              let q = `SELECT COUNT(*)::int AS n FROM students WHERE school_id = $1 AND grade = $2`;
              if (r.section) { q += ` AND section = $3`; p.push(String(r.section)); }
              if (branchId) { q += ` AND branch_id = $${p.length + 1}`; p.push(branchId); }
              enrolled = (await safe(q, p, [{ n: 0 }]))[0]?.n ?? 0;
            }
            todayLessons.push({
              id: r.id, kind: 'schedule',
              name: [r.grade, r.section, r.subject_name].filter(Boolean).join(' — ') || r.subject_name,
              time: [r.start_time, r.end_time].filter(Boolean).join(' - '),
              room: r.room || null,
              status: timeStatus(r.start_time, r.end_time),
              enrolled,
            });
          }
          for (const r of liveToday) {
            todayLessons.push({
              id: r.id, kind: 'live',
              name: r.subject_name || r.subject,
              time: r.scheduled_at,
              room: r.room_token || null,
              status: r.status === 'live' ? 'active' : (r.status === 'ended' ? 'finished' : 'upcoming'),
              enrolled: 0,
            });
          }

          // 6) Star students — top 4 by average recorded score; fallback to attendance score.
          let starStudents = (await safe(
            `SELECT student_id AS id, MAX(student_name) AS name, AVG(${PCT})::float AS avg_score
             FROM student_grades WHERE teacher_id = ANY($1)${gradeScope}
             GROUP BY student_id ORDER BY avg_score DESC LIMIT 4`,
            gradeParams, []
          )).map((s) => ({ id: s.id, name: s.name, avgScore: Math.round(Number(s.avg_score || 0) * 10) / 10 }));
          if (starStudents.length === 0 && schoolId) {
            const fbParams = branchId ? [schoolId, branchId] : [schoolId];
            starStudents = (await safe(
              `SELECT id, full_name AS name, COALESCE(attendance_score, 0)::float AS avg_score
               FROM students WHERE school_id = $1${branchId ? ` AND branch_id = $2` : ``}
               ORDER BY avg_score DESC NULLS LAST, created_at DESC LIMIT 4`,
              fbParams, []
            )).map((s) => ({ id: s.id, name: s.name, avgScore: Math.round(Number(s.avg_score || 0) * 10) / 10 }));
          }

          // 7) Alerts — unread stored notifications for this teacher + live derived alerts.
          let stored = [];
          if (schoolId) {
            stored = await safe(
              `SELECT id, title, message, type, created_at FROM portal_notifications
               WHERE school_id = $1 AND COALESCE(is_read, false) = false AND (user_id = ANY($2) OR user_id IS NULL)
               ORDER BY created_at DESC LIMIT 10`,
              [schoolId, textKeys], []
            );
          } else {
            stored = await safe(
              `SELECT id, title, message, type, created_at FROM portal_notifications
               WHERE COALESCE(is_read, false) = false AND user_id = ANY($1)
               ORDER BY created_at DESC LIMIT 10`,
              [textKeys], []
            );
          }
          let absentToday = 0;
          if (schoolId) {
            absentToday = (await safe(
              `SELECT COUNT(DISTINCT student_id)::int AS n FROM attendance
               WHERE school_id = $1 AND date = CURRENT_DATE AND status = 'absent'`,
              [schoolId], [{ n: 0 }]
            ))[0]?.n ?? 0;
          }
          const derived = [];
          if (pendingGrading > 0) derived.push({ id: 'derived-grading', title: 'مهام بانتظار التصحيح', message: `${pendingGrading} مهمة بانتظار التصحيح`, type: 'grading', created_at: new Date().toISOString() });
          if (needHelpCount > 0) derived.push({ id: 'derived-help', title: 'طلاب يحتاجون دعماً', message: `${needHelpCount} من الطلاب يحتاجون دعماً أكاديمياً`, type: 'support', created_at: new Date().toISOString() });
          if (absentToday > 0) derived.push({ id: 'derived-absence', title: 'غياب اليوم', message: `${absentToday} من الطلاب غائبون اليوم`, type: 'attendance', created_at: new Date().toISOString() });
          const alerts = [...stored.map((n) => ({ id: n.id, title: n.title, message: n.message, type: n.type || 'info', created_at: n.created_at })), ...derived];

          return res.end(JSON.stringify({
            success: true,
            stats: {
              totalStudents,
              todayLessons: todayLessons.length,
              pendingGrading,
              avgPerformance: Math.round(Number(gradeAgg.avg_pct || 0) * 10) / 10,
              completedAssignments,
              totalAssignments: assignTotal,
              teachingHours,
              needHelpCount,
              absentToday,
              gradesRecorded: gradeAgg.n ?? 0,
            },
            performanceDistribution: {
              excellent: gradeAgg.excellent ?? 0,
              good: gradeAgg.good ?? 0,
              needsHelp: gradeAgg.needs_help ?? 0,
            },
            todayLessons,
            starStudents,
            alerts,
            unreadNotifications: stored.length,
          }));
        } catch (error) {
          console.error('[teacher/dashboard-stats] error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── Bond Confirm Payment ──
     if (req.url === '/api/bond-confirm-payment' && req.method === 'POST') {
       res.setHeader('Content-Type', 'application/json');
       try {
         const me = getBearerUser(req);
         if (!me) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
         const body = await parseBody(req);
         const { bondId } = body;
         if (!bondId) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'bondId required' })); }
           const own = await dbQuery(
              `SELECT b.id, b.school_id FROM student_teacher_bonds b JOIN teachers t ON t.id = b.teacher_id WHERE b.id = $1 AND b.teacher_id = $2 AND (b.school_id = t.school_id OR t.school_id IS NULL)`,
              [bondId, me.id]
            );
           if (own.length === 0) { res.statusCode = 403; return res.end(JSON.stringify({ error: 'Forbidden' })); }
           await dbQuery(
             `UPDATE student_teacher_bonds SET payment_status = 'confirmed', confirmed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
             [bondId]
           );
           await dbQuery(
             `UPDATE bond_payments SET status = 'confirmed', confirmed_at = CURRENT_TIMESTAMP, confirmed_by = $1 WHERE bond_id = $2 AND school_id = $3`,
             [me.id, bondId, own[0].school_id]
           );
         return res.end(JSON.stringify({ success: true }));
       } catch (error) {
         console.error('[bond-confirm-payment] error:', error);
         res.statusCode = 500;
         return res.end(JSON.stringify({ error: error.message }));
       }
     }
    if (req.url === '/api/teacher-bond-reject' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const me = getBearerUser(req);
        if (!me) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Auth required' }));
        }
        const body = await parseBody(req);
        const { bondId, reason } = body;
        if (!bondId) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'bondId is required' }));
        }
        if (me.role !== 'founder') {
           const own = await dbQuery(
            `SELECT b.id FROM student_teacher_bonds b JOIN teachers t ON t.id = b.teacher_id WHERE b.id = $1 AND b.teacher_id = $2 AND (b.school_id = t.school_id OR t.school_id IS NULL)`,
            [bondId, me.id]
          );
          if (me.role !== 'teacher' || own.length === 0) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'Forbidden' }));
          }
        }

        await dbQuery(
          `UPDATE student_teacher_bonds SET status = 'rejected', founder_notes = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
          [reason || null, bondId]
        );
        return res.end(JSON.stringify({ success: true }));
      } catch (error) {
        console.error('[teacher-bond-reject] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Get Teacher Bonds ──
    if (req.url.startsWith('/api/teacher-bonds') && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const me = getBearerUser(req);
        if (!me) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Auth required' }));
        }
        const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const teacherId = urlObj.searchParams.get('teacherId');
        const studentId = urlObj.searchParams.get('studentId');
        if (!teacherId && !studentId) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'teacherId or studentId query parameter is required' }));
        }
        // Ownership: callers may only read their own bonds (founder bypasses)
        const teacherLookupId = me.independent_teacher_id || me.id;
        const studentLookupId = me.independent_student_id || me.id;
        if (me.role !== 'founder') {
          if (teacherId && (me.role !== 'teacher' || (teacherId !== me.id && teacherId !== teacherLookupId))) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'Forbidden' }));
          }
          if (studentId && (me.role !== 'student' || (studentId !== me.id && studentId !== studentLookupId))) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'Forbidden' }));
          }
        }

        const bonds = teacherId
          ? await dbQuery(
              `SELECT b.* FROM student_teacher_bonds b
               JOIN teachers t ON t.id = b.teacher_id OR t.independent_teacher_id = b.teacher_id
               WHERE (b.teacher_id = $1 OR t.independent_teacher_id = $1) AND (b.school_id = t.school_id OR t.school_id IS NULL)
               ORDER BY b.created_at DESC`,
              [teacherId]
            )
          : await dbQuery(
              `SELECT b.* FROM student_teacher_bonds b
               JOIN students s ON s.id = b.student_id OR s.independent_student_id = b.student_id
               WHERE (b.student_id = $1 OR s.independent_student_id = $1) AND (b.school_id = s.school_id OR s.school_id IS NULL)
               ORDER BY b.created_at DESC`,
              [studentId]
            );
        return res.end(JSON.stringify(Array.isArray(bonds) ? bonds : []));
      } catch (error) {
        console.error('[teacher-bonds] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── GET /api/student/teacher-videos — secure retrieval of teacher recorded YouTube videos for approved students only ──
    if ((req.url === '/api/student/teacher-videos' || req.url.startsWith('/api/student/teacher-videos?')) && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const teacherId = urlObj.searchParams.get('teacherId');
        const user = getBearerUser(req);

        // Identity always comes from the token — the old ?studentId= query
        // fallback let anyone pull another student's library.
        if (!user || user.role !== 'student' || !UUID_RE.test(String(user.id || ''))) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Student authentication required', authorized: false, videos: [] }));
        }
        const actualStudentId = user.id;

        await ensureStudentRecordedVideoSchema();

        const studentRows = await dbQuery(
          `SELECT id, grade, section, school_id FROM students WHERE id = $1 LIMIT 1`,
          [actualStudentId]
        );
        const student = Array.isArray(studentRows) && studentRows.length > 0 ? studentRows[0] : null;
        const studentSchoolId = student?.school_id || user.school_id || null;

        // Class keys this student matches: "grade|section" plus the grade-only
        // key (teachers targeting a whole grade store the bare grade).
        const classKeys = [];
        const g = String(student?.grade || '').trim();
        const s = String(student?.section || '').trim();
        if (g) {
          if (s) classKeys.push(`${g}|${s}`.toLowerCase());
          classKeys.push(g.toLowerCase());
        }

        let resolvedTeacherId = null;
        if (teacherId && teacherId !== 'null' && teacherId !== 'undefined') {
          resolvedTeacherId = teacherId;
          if (teacherId.startsWith('IND-')) {
            const resolved = await dbQuery(`SELECT id FROM teachers WHERE independent_teacher_id = $1 LIMIT 1`, [teacherId]);
            if (resolved.length > 0) resolvedTeacherId = resolved[0].id;
          }
          if (!UUID_RE.test(String(resolvedTeacherId))) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'Invalid teacher id', authorized: false, videos: [] }));
          }

          const approvedRel = await dbQuery(
            `SELECT 1 FROM teacher_subscriptions WHERE teacher_id = $1 AND student_id = $2 AND status = 'approved'
             UNION
             SELECT 1 FROM student_teacher_bonds WHERE teacher_id = $1 AND student_id = $2 AND status = 'approved'`,
            [resolvedTeacherId, actualStudentId]
          );

          if (!approvedRel || approvedRel.length === 0) {
            res.statusCode = 403;
            return res.end(JSON.stringify({
              error: 'فيديوهات الحصص متاحة حصرياً للطلاب المشتركين والمفعلين مع المعلم.',
              authorized: false,
              videos: []
            }));
          }
        }

        // Approved teachers (subscriptions/bonds) — used both as an access grant
        // and as the default library scope when no school context exists.
        const approvedTeachers = studentSchoolId
          ? []
          : await dbQuery(
            `SELECT teacher_id FROM teacher_subscriptions WHERE student_id = $1 AND status = 'approved'
             UNION
             SELECT teacher_id FROM student_teacher_bonds WHERE student_id = $1 AND status = 'approved'`,
            [actualStudentId]
          );
        const approvedIds = (Array.isArray(approvedTeachers) ? approvedTeachers : [])
          .map(r => r.teacher_id)
          .filter(id => id && UUID_RE.test(String(id)));

        const conditions = [
          `(v.is_hidden IS FALSE OR v.is_hidden IS NULL)`
        ];
        const values = [actualStudentId, JSON.stringify(classKeys)];
        // $1 student id, $2 class keys (jsonb)

        // Access grant: a row is visible when it belongs to this student's school
        // OR to an approved/bonded teacher. Querying one teacher additionally
        // requires that teacher to be approved (checked above).
        const scopeParts = [];
        if (studentSchoolId && UUID_RE.test(String(studentSchoolId))) {
          values.push(studentSchoolId);
          scopeParts.push(`v.school_id = $${values.length}`);
        }
        if (approvedIds.length > 0) {
          const ph = approvedIds.map(id => { values.push(id); return `$${values.length}`; });
          scopeParts.push(`v.teacher_id IN (${ph.join(', ')})`);
        }
        if (resolvedTeacherId) {
          // Narrow to the requested teacher only.
          values.push(resolvedTeacherId);
          conditions.push(`v.teacher_id = $${values.length}`);
        }
        if (scopeParts.length === 0 && !resolvedTeacherId) {
          return res.end(JSON.stringify({ success: true, authorized: true, videos: [] }));
        }
        if (scopeParts.length > 0) conditions.push(`(${scopeParts.join(' OR ')})`);

        // Targeting: 'all' | 'classes' (JSONB array membership) | 'student'.
        // Legacy rows carry only target_student_id, so a set target wins over
        // the (possibly NULL) target_type column.
        conditions.push(`(
          CASE WHEN v.target_student_id IS NOT NULL THEN 'student'
               ELSE COALESCE(v.target_type, 'all')
          END = 'all'
          OR (
            CASE WHEN v.target_student_id IS NOT NULL THEN 'student'
                 ELSE COALESCE(v.target_type, 'all')
            END = 'student' AND v.target_student_id = $1
          )
          OR (
            CASE WHEN v.target_student_id IS NOT NULL THEN 'student'
                 ELSE COALESCE(v.target_type, 'all')
            END = 'classes' AND EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(
                CASE
                  WHEN jsonb_typeof(v.target_classes) = 'array' THEN v.target_classes
                  ELSE '[]'::jsonb
                END
              ) AS target_key(class_key)
              WHERE $2::jsonb ? target_key.class_key
            )
          )
        )`);

        const videos = await dbQuery(
          `SELECT v.*, t.full_name as teacher_name
           FROM teacher_youtube_videos v
           LEFT JOIN teachers t ON t.id = v.teacher_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY v.order_index ASC, v.created_at DESC`,
          values
        );

        return res.end(JSON.stringify({ success: true, authorized: true, videos: Array.isArray(videos) ? videos : [] }));
      } catch (error) {
        console.error('[student/teacher-videos] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message, videos: [] }));
      }
    }

    // ── Student Dashboard APIs (لوحة تحكم الطالب — بيانات حقيقية) ──
    // All endpoints require a valid student JWT (getBearerUser). Identity is
    // ALWAYS taken from the token, never from query/body, to prevent IDOR.
    function requireStudent(req) {
      const u = getBearerUser(req);
      if (!u) return { error: 'Unauthorized: Missing or invalid token', status: 401 };
      const role = String(u.role || '').toLowerCase();
      if (role !== 'student' && role !== 'admin' && role !== 'founder' && role !== 'school_admin') {
        return { error: 'Student authentication required', status: 403 };
      }
      return { user: u };
    }

    // ── GET /api/student/profile — الملف الشخصي + XP + الأوسمة + المحفظة ──
    if ((req.url === '/api/student/profile' || req.url.startsWith('/api/student/profile?')) && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const auth = requireStudent(req);
        if (auth.error) { res.statusCode = auth.status; return res.end(JSON.stringify({ error: auth.error })); }
        const studentId = auth.user.id;
        const rows = await dbQuery(
          `SELECT id, full_name, user_email, student_id, phone, grade, section, school_name, city, status, school_id, profile_image, avatar_url
           FROM students WHERE id = $1 LIMIT 1`, [studentId]);
        if (!rows.length) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Student not found' })); }
        const s = rows[0];
        // XP: awards points + 50 per present attendance + submissions score
        let xp = 500;
        let awards = [];
        try {
          awards = await dbQuery(`SELECT id, title, points, date, badge FROM student_awards WHERE student_id = $1 OR student_id = $2 ORDER BY date DESC LIMIT 50`, [s.student_id, s.id]);
          xp += awards.reduce((sum, a) => sum + (Number(a.points) || 0), 0);
        } catch { awards = []; }
        let presentCount = 0;
        try {
          const att = await dbQuery(`SELECT COUNT(*)::int AS n FROM attendance WHERE (student_id = $1 OR student_id = $2) AND (status = 'present' OR type IN ('gate_in','IN','in'))`, [s.id, s.student_id]);
          presentCount = att[0]?.n || 0;
          xp += presentCount * 50;
        } catch { /* attendance table may differ */ }
        try {
          const subs = await dbQuery(`SELECT COALESCE(SUM(score),0)::int AS total FROM teacher_submissions WHERE student_id = $1 AND status = 'graded'`, [s.id]);
          xp += Number(subs[0]?.total) || 0;
        } catch { /* submissions optional */ }
        let wallet = { balance: 0, currency: 'SDG', card_status: 'active' };
        try {
          const w = await dbQuery(`SELECT balance, currency FROM student_wallet WHERE student_id = $1 LIMIT 1`, [s.id]);
          if (w.length) wallet = { balance: Number(w[0].balance) || 0, currency: w[0].currency || 'SDG', card_status: 'active' };
        } catch { /* wallet optional */ }
        const level = Math.floor(xp / 500) + 1;
        return res.end(JSON.stringify({
          success: true,
          profile: {
            id: s.id, full_name: s.full_name, student_id: s.student_id, email: s.user_email,
            phone: s.phone, grade: s.grade, section: s.section, school_name: s.school_name,
            city: s.city, status: s.status, school_id: s.school_id,
            avatar: s.profile_image || s.avatar_url || null,
            xp, level, attendance_days: presentCount, wallet,
          },
          awards: Array.isArray(awards) ? awards : [],
        }));
      } catch (error) {
        console.error('[student/profile] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── GET /api/student/wallet — المحفظة الرقمية EduWallet ──
    if ((req.url === '/api/student/wallet' || req.url.startsWith('/api/student/wallet?')) && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const auth = requireStudent(req);
        if (auth.error) { res.statusCode = auth.status; return res.end(JSON.stringify({ error: auth.error })); }
        const studentId = auth.user.id;
        let wallet = { balance: 0, currency: 'SDG', card_status: 'active' };
        let transactions = [];
        try {
          const w = await dbQuery(`SELECT balance, currency FROM student_wallet WHERE student_id = $1 LIMIT 1`, [studentId]);
          if (w.length) wallet = { balance: Number(w[0].balance) || 0, currency: w[0].currency || 'SDG', card_status: 'active' };
          else {
            await dbQuery(`INSERT INTO student_wallet (student_id, balance, currency) VALUES ($1, 0, 'SDG') ON CONFLICT DO NOTHING`, [studentId]).catch(()=>{});
          }
        } catch (e) { console.error('[student/wallet] wallet read:', e.message); }
        try {
          transactions = await dbQuery(`SELECT id, type, amount, currency, created_at FROM wallet_transactions WHERE student_id = $1 ORDER BY created_at DESC LIMIT 20`, [studentId]);
        } catch { transactions = []; }
        return res.end(JSON.stringify({ success: true, wallet, transactions: Array.isArray(transactions) ? transactions : [] }));
      } catch (error) {
        console.error('[student/wallet] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── POST /api/attendance/scan — محاكي بوابات NFC (IN/OUT) ──
    if ((req.url === '/api/attendance/scan' || req.url.startsWith('/api/attendance/scan?')) && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const auth = requireStudent(req);
        if (auth.error) { res.statusCode = auth.status; return res.end(JSON.stringify({ error: auth.error })); }
        const body = await parseBody(req);
        const direction = String(body.direction || body.type || '').toUpperCase();
        if (!['IN', 'OUT'].includes(direction)) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'direction must be IN or OUT' }));
        }
        const studentId = auth.user.id;
        const sRows = await dbQuery(`SELECT id, full_name, student_id, grade, section, school_id FROM students WHERE id = $1 LIMIT 1`, [studentId]);
        if (!sRows.length) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Student not found' })); }
        const st = sRows[0];
        const now = new Date();
        const dateStr = now.toISOString().split('T')[0];
        const timeStr = now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
        // Prevent duplicate same-direction scan within 2 minutes (double-tap guard)
        try {
          const recent = await dbQuery(
            `SELECT type, created_at FROM attendance WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1`, [st.id]);
          if (recent.length && String(recent[0].type).toUpperCase() === direction) {
            const diffMs = now - new Date(recent[0].created_at);
            if (diffMs < 2 * 60 * 1000) {
              res.statusCode = 429;
              return res.end(JSON.stringify({ error: 'تم تسجيل هذه الحركة للتو — انتظر دقيقتين قبل إعادة المسح', error_en: 'Duplicate scan blocked (2-min guard)', last_scan: recent[0] }));
            }
          }
        } catch { /* guard is best-effort */ }
        const inserted = await dbQuery(
          `INSERT INTO attendance (student_id, student_name, student_card_id, date, type, status, time, recorded_by, notes, school_id)
           VALUES ($1,$2,$3,$4,$5,'present',$6,'NFC Smart Gate Simulator',$7,$8) RETURNING id, date, type, time, created_at`,
          [st.id, st.full_name, st.student_id || st.id, dateStr, direction, timeStr,
           direction === 'IN' ? 'دخول الطالب عبر البوابة الذكية' : 'خروج الطالب عبر البوابة الذكية',
           st.school_id || null]);
        const record = inserted[0] || { date: dateStr, type: direction, time: timeStr };
        const assumedLocation = direction === 'IN' ? 'داخل المدرسة' : 'خارج المدرسة';
        return res.end(JSON.stringify({
          success: true, direction,
          last_scan: { date: record.date, time: record.time, type: record.type },
          assumed_location: assumedLocation,
          scanned_at: now.toISOString(),
        }));
      } catch (error) {
        console.error('[attendance/scan] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── GET /api/attendance/last — آخر مسح مسجل ──
    if ((req.url === '/api/attendance/last' || req.url.startsWith('/api/attendance/last?')) && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const auth = requireStudent(req);
        if (auth.error) { res.statusCode = auth.status; return res.end(JSON.stringify({ error: auth.error })); }
        const rows = await dbQuery(`SELECT date, type, time, created_at FROM attendance WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1`, [auth.user.id]);
        const last = rows[0] || null;
        const assumed_location = !last ? 'غير معروف' : (String(last.type).toUpperCase() === 'IN' || String(last.type) === 'gate_in' ? 'داخل المدرسة' : 'خارج المدرسة');
        return res.end(JSON.stringify({ success: true, last_scan: last, assumed_location }));
      } catch (error) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── GET /api/schedule/today & /api/schedule/week ──
    async function handleStudentSchedule(req, res, mode) {
      res.setHeader('Content-Type', 'application/json');
      try {
        const auth = requireStudent(req);
        if (auth.error) { res.statusCode = auth.status; return res.end(JSON.stringify({ error: auth.error })); }
        const sRows = await dbQuery(`SELECT grade, section FROM students WHERE id = $1 LIMIT 1`, [auth.user.id]);
        const grade = sRows[0]?.grade;
        if (!grade) return res.end(JSON.stringify({ success: true, day: null, classes: [], week: {} }));
        const dayEn = new Date().toLocaleDateString('en-US', { weekday: 'long' });
        if (mode === 'today') {
          const classes = await dbQuery(
            `SELECT id, subject_name, teacher_name, room, start_time, end_time, day_of_week, grade, section
             FROM class_schedules WHERE grade = $1 ORDER BY start_time ASC`, [String(grade)]);
          const todays = classes.filter(c => String(c.day_of_week || '').toLowerCase() === dayEn.toLowerCase());
          return res.end(JSON.stringify({ success: true, day: dayEn, classes: todays, total: todays.length }));
        }
        const all = await dbQuery(
          `SELECT id, subject_name, teacher_name, room, start_time, end_time, day_of_week, grade, section
           FROM class_schedules WHERE grade = $1 ORDER BY start_time ASC`, [String(grade)]);
        const week = {};
        for (const c of (Array.isArray(all) ? all : [])) {
          const d = c.day_of_week || 'Unknown';
          if (!week[d]) week[d] = [];
          week[d].push(c);
        }
        return res.end(JSON.stringify({ success: true, day: dayEn, week }));
      } catch (error) {
        console.error('[schedule] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }
    if ((req.url === '/api/schedule/today' || req.url.startsWith('/api/schedule/today?')) && req.method === 'GET') {
      return await handleStudentSchedule(req, res, 'today');
    }
    if ((req.url === '/api/schedule/week' || req.url.startsWith('/api/schedule/week?')) && req.method === 'GET') {
      return await handleStudentSchedule(req, res, 'week');
    }

    // ── GET /api/homework/student — الواجبات + الاختبارات الخاصة بالطالب ──
    if ((req.url === '/api/homework/student' || req.url.startsWith('/api/homework/student?')) && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const auth = requireStudent(req);
        if (auth.error) { res.statusCode = auth.status; return res.end(JSON.stringify({ error: auth.error })); }
        const sRows = await dbQuery(`SELECT id, student_id, grade, section FROM students WHERE id = $1 LIMIT 1`, [auth.user.id]);
        const st = sRows[0];
        if (!st) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Student not found' })); }
        let assignments = [];
        try {
          assignments = await dbQuery(
            `SELECT id, teacher_id, title, description, subject, grade, section, due_date, total_points, questions, status, created_at
             FROM teacher_assignments WHERE status = 'active' AND (grade IS NULL OR grade = $1 OR grade = '') ORDER BY created_at DESC LIMIT 50`,
            [String(st.grade || '')]);
        } catch (e) { console.error('[homework] assignments:', e.message); assignments = []; }
        let exams = [];
        try {
          exams = await dbQuery(
            `SELECT id, teacher_id, title, description, subject, grade, duration_minutes, total_points, questions, due_date, status, created_at
             FROM teacher_exams WHERE status = 'active' AND (grade IS NULL OR grade = $1 OR grade = '') ORDER BY created_at DESC LIMIT 50`,
            [String(st.grade || '')]);
        } catch (e) { console.error('[homework] exams:', e.message); exams = []; }
        let submissions = [];
        try {
          submissions = await dbQuery(`SELECT assignment_id, exam_id, score, status FROM teacher_submissions WHERE student_id = $1`, [st.id]);
        } catch { submissions = []; }
        const subMap = {};
        for (const sb of (Array.isArray(submissions) ? submissions : [])) {
          if (sb.assignment_id) subMap['a:' + sb.assignment_id] = sb;
          if (sb.exam_id) subMap['e:' + sb.exam_id] = sb;
        }
        const withStatus = (list, prefix) => (Array.isArray(list) ? list : []).map(item => ({
          ...item,
          submission: subMap[prefix + item.id] || null,
          is_submitted: !!subMap[prefix + item.id],
        }));
        const aList = withStatus(assignments, 'a:');
        const pending = aList.filter(a => !a.is_submitted).length;
        return res.end(JSON.stringify({
          success: true,
          assignments: aList, exams: withStatus(exams, 'e:'),
          summary: { total_assignments: aList.length, pending, submitted: aList.length - pending, total_exams: exams.length },
        }));
      } catch (error) {
        console.error('[homework/student] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── POST /api/homework/submit — تسليم واجب أو اختبار (طالب) ──
    // Identity always comes from the JWT: a student can only submit as
    // themselves, and the score is recomputed server-side from the stored
    // questions (the client value is ignored). Works for both school and
    // independent students (the generic entity POST rejects independent ones
    // because their token has no school_id).
    if ((req.url === '/api/homework/submit' || req.url.startsWith('/api/homework/submit?')) && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const auth = requireStudent(req);
        if (auth.error) { res.statusCode = auth.status; return res.end(JSON.stringify({ error: auth.error })); }
        const body = await parseBody(req);
        const kind = body.kind === 'assignment' ? 'assignment' : 'exam';
        const itemId = String(body.item_id || '').trim();
        if (!itemId) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'item_id مطلوب' })); }

        const sRows = await dbQuery(`SELECT id, full_name, student_id, grade, school_id FROM students WHERE id = $1 LIMIT 1`, [auth.user.id]);
        const st = sRows[0];
        if (!st) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Student not found' })); }

        const table = kind === 'assignment' ? 'teacher_assignments' : 'teacher_exams';
        const itemRows = await dbQuery(
          `SELECT id, teacher_id, subject, grade, questions, total_points FROM ${table} WHERE id = $1 AND status = 'active' LIMIT 1`,
          [itemId]
        );
        const item = itemRows[0];
        if (!item) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'الواجب أو الاختبار غير موجود' })); }
        if (item.grade && String(item.grade) !== String(st.grade || '')) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'هذا الاختبار غير مخصص لصفك' }));
        }

        const fkColumn = kind === 'assignment' ? 'assignment_id' : 'exam_id';
        const existing = await dbQuery(
          `SELECT id, score, status FROM teacher_submissions WHERE student_id = $1 AND ${fkColumn} = $2 LIMIT 1`,
          [st.id, itemId]
        );
        if (existing.length > 0) {
          res.statusCode = 409;
          return res.end(JSON.stringify({
            error: 'تم تسليم هذا العنصر مسبقاً',
            submission: { id: existing[0].id, score: existing[0].score, status: existing[0].status }
          }));
        }

        let questions = item.questions || [];
        if (typeof questions === 'string') { try { questions = JSON.parse(questions); } catch { questions = []; } }
        if (!Array.isArray(questions)) questions = [];

        const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
        let autoScore = 0;
        let needsManual = false;
        for (const q of questions) {
          const ans = answers[q.id];
          if (q.type === 'mcq') {
            if (ans === q.correctAnswer) autoScore += Number(q.points || 1);
          } else if (q.type === 'checkbox') {
            const correct = Array.isArray(q.correctAnswer) ? q.correctAnswer : [];
            const a = Array.isArray(ans) ? ans : [];
            if (correct.length === a.length && correct.every(v => a.includes(v))) autoScore += Number(q.points || 1);
          } else {
            needsManual = true;
          }
        }
        if (needsManual) {
          needsManual = true;
        }
        const totalPoints = Number(item.total_points) || 0;
        const score = needsManual ? null : Math.max(0, Math.min(autoScore, totalPoints || autoScore));
        const status = needsManual ? 'submitted' : 'graded';

        const rows = await dbQuery(
          `INSERT INTO teacher_submissions
             (teacher_id, ${fkColumn}, student_id, student_name, school_id, answers, score, status, submitted_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, CURRENT_TIMESTAMP)
           RETURNING id, score, status, submitted_at`,
          [item.teacher_id, itemId, st.id, st.full_name || null, st.school_id || null, JSON.stringify(answers), score, status]
        );
        return res.end(JSON.stringify({ success: true, submission: rows[0] }));
      } catch (error) {
        console.error('[homework/submit] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── GET /api/teacher/school-videos — school library published by the administration ──
    // Lets a teacher browse videos published for their whole school (teacher_id IS NULL
    // or owned by another teacher of the same school). Read-only: copying into the
    // teacher's own library is done through the generic entity POST.
    if ((req.url === '/api/teacher/school-videos' || req.url.startsWith('/api/teacher/school-videos?')) && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const ownerUuid = await resolveTeacherUuid(req.user);
        if (!req.user || req.user.role !== 'teacher' || !ownerUuid) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Teacher authentication required', videos: [] }));
        }
        const teacherRows = await dbQuery(`SELECT school_id FROM teachers WHERE id = $1 LIMIT 1`, [ownerUuid]);
        const schoolId = teacherRows.length > 0 ? teacherRows[0].school_id : (req.user.school_id || null);
        if (!schoolId) {
          return res.end(JSON.stringify({ success: true, videos: [] }));
        }
        const videos = await dbQuery(
          `SELECT v.*, t.full_name as teacher_name, t.full_name as owner_name
           FROM teacher_youtube_videos v
           LEFT JOIN teachers t ON t.id = v.teacher_id
           WHERE v.school_id = $1
             AND (v.teacher_id IS NULL OR v.teacher_id <> $2)
             AND (v.is_hidden IS FALSE OR v.is_hidden IS NULL)
           ORDER BY v.created_at DESC
           LIMIT 200`,
          [schoolId, ownerUuid]
        );
        return res.end(JSON.stringify({ success: true, videos: Array.isArray(videos) ? videos : [] }));
      } catch (error) {
        console.error('[teacher/school-videos] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message, videos: [] }));
      }
    }

    // ── GET /api/independent-teachers — list active independent teachers for students to browse ──
    if (req.url === '/api/independent-teachers' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const rows = await dbQuery(
          `SELECT id, full_name, employee_id, independent_teacher_id, subjects, experience_years, bio, city, avatar_url, phone, email, created_at
           FROM teachers WHERE status = 'active' AND school_id IS NULL ORDER BY created_at DESC`
        );
        return res.end(JSON.stringify(Array.isArray(rows) ? rows : []));
      } catch (error) {
        console.error('[independent-teachers] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify([]));
      }
    }

    // ── Get Teacher Subscription Requests (founder only — contains PII) ──
    if (req.url === '/api/teacher-subscription-requests' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Founder auth required' }));
        }
        const requests = await dbQuery(
          `SELECT * FROM teacher_subscription_requests ORDER BY created_at DESC`
        );
        return res.end(JSON.stringify({ success: true, requests }));
      } catch (error) {
        console.error('[teacher-subscription-requests] error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── POST /api/teacher-subscription-requests/:id/approve (founder only, live) ──
    if (req.url?.startsWith('/api/teacher-subscription-requests/') && req.url.endsWith('/approve') && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Founder auth required' }));
        }
        const requestId = req.url.split('/api/teacher-subscription-requests/')[1].split('/')[0];
        const body = await parseBody(req);
        const { trial_days, founder_notes, is_trial } = body;

        const rows = await dbQuery('SELECT * FROM teacher_subscription_requests WHERE id = $1', [requestId]);
        if (rows.length === 0) {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: 'Request not found' }));
        }

        const request = rows[0];
        const trialDuration = trial_days || 30;
        const now = new Date();
        const trialEnd = new Date(now);
        trialEnd.setDate(trialEnd.getDate() + trialDuration);

        if (is_trial) {
          await dbQuery(
            `UPDATE teacher_subscription_requests SET status = 'trial_active', trial_start_date = $1, trial_end_date = $2, approved_at = NOW(), founder_notes = $3, updated_at = NOW() WHERE id = $4`,
            [now.toISOString(), trialEnd.toISOString(), founder_notes || `Free trial for ${trialDuration} days`, requestId]
          );
        } else {
          const expiresAt = new Date(now);
          if (request.plan_type === 'yearly') expiresAt.setFullYear(expiresAt.getFullYear() + 1);
          else expiresAt.setMonth(expiresAt.getMonth() + 1);

          await dbQuery(
            `UPDATE teacher_subscription_requests SET status = 'active', approved_at = NOW(), activated_at = NOW(), expires_at = $1, founder_notes = $2, updated_at = NOW() WHERE id = $3`,
            [expiresAt.toISOString(), founder_notes || 'Paid subscription activated', requestId]
          );
        }

        return res.end(JSON.stringify({ success: true, message: is_trial ? 'Trial activated' : 'Subscription activated' }));
      } catch (error) {
        console.error('[teacher-subscription-requests] approve error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── POST /api/teacher-subscription-requests/:id/reject (founder only, live) ──
    if (req.url?.startsWith('/api/teacher-subscription-requests/') && req.url.endsWith('/reject') && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Founder auth required' }));
        }
        const requestId = req.url.split('/api/teacher-subscription-requests/')[1].split('/')[0];
        const body = await parseBody(req);
        const { founder_notes } = body;

        await dbQuery(
          `UPDATE teacher_subscription_requests SET status = 'rejected', founder_notes = $1, updated_at = NOW() WHERE id = $2`,
          [founder_notes || 'Rejected by founder', requestId]
        );

        return res.end(JSON.stringify({ success: true, message: 'Request rejected' }));
      } catch (error) {
        console.error('[teacher-subscription-requests] reject error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── POST /api/subscription-pricing — Create/update pricing plan (founder only, live) ──
    if (req.url === '/api/subscription-pricing' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Founder auth required' }));
        }
        const body = await parseBody(req);
        const { id, plan_name, plan_name_ar, plan_type, price_monthly, price_yearly, currency, trial_days, features, is_active } = body;
        if (!plan_name) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'plan_name is required' }));
        }
        if (id) {
          const result = await dbQuery(
            `UPDATE subscription_pricing SET plan_name=$1, plan_name_ar=$2, plan_type=$3, price_monthly=$4, price_yearly=$5, currency=$6, trial_days=$7, features=$8, is_active=$9, updated_at=NOW() WHERE id=$10 RETURNING *`,
            [plan_name, plan_name_ar || null, plan_type || 'teacher', price_monthly || 0, price_yearly || 0, currency || 'EGP', trial_days || 30, JSON.stringify(features || []), is_active !== false, id]
          );
          if (result.length === 0) {
            res.statusCode = 404;
            return res.end(JSON.stringify({ error: 'Plan not found' }));
          }
          return res.end(JSON.stringify(result[0]));
        } else {
          const result = await dbQuery(
            `INSERT INTO subscription_pricing (plan_name, plan_name_ar, plan_type, price_monthly, price_yearly, currency, trial_days, features, is_active) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
            [plan_name, plan_name_ar || null, plan_type || 'teacher', price_monthly || 0, price_yearly || 0, currency || 'EGP', trial_days || 30, JSON.stringify(features || []), is_active !== false]
          );
          return res.end(JSON.stringify(result[0]));
        }
      } catch (error) {
        console.error('[subscription-pricing] POST error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── DELETE /api/subscription-pricing/:id (founder only, live) ──
    if (req.url?.startsWith('/api/subscription-pricing/') && req.method === 'DELETE') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Founder auth required' }));
        }
        const planId = req.url.split('/api/subscription-pricing/')[1];
        await dbQuery('UPDATE subscription_pricing SET is_active = false, updated_at = NOW() WHERE id = $1', [planId]);
        return res.end(JSON.stringify({ success: true }));
      } catch (error) {
        console.error('[subscription-pricing] DELETE error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Get Subscription Pricing (public read) ──
    if (req.url === '/api/subscription-pricing' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const rows = await dbQuery('SELECT * FROM subscription_pricing WHERE is_active = true ORDER BY price_monthly ASC, price_yearly ASC');
        return res.end(JSON.stringify(rows));
      } catch (error) {
        console.error('[subscription-pricing] GET error:', error);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Public API routes (no auth) ──
    if (req.url.startsWith('/api/landing-content') && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const rows = await dbQuery('SELECT content_key, value_ar, value_en, content_type FROM landing_content ORDER BY content_key');
        return res.end(JSON.stringify({ items: rows }));
      } catch (error) {
        console.error('[landing-content] GET error:', error.message);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // ── Landing Content: PUT (founder only, bulk upsert) ──
    if (req.url === '/api/landing-content' && req.method === 'PUT') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const me = isFounderUser(req);
        if (!me) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'Founder access required' }));
        }
        const body = await parseBody(req);
        const { items } = body;
        if (!Array.isArray(items)) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'items array required' }));
        }
        let updated = 0;
        for (const item of items) {
          if (!item.content_key) continue;
          const ar = item.value_ar != null ? String(item.value_ar) : '';
          const en = item.value_en != null ? String(item.value_en) : '';
          const ct = item.content_type || 'text';
          await dbQuery(
            `INSERT INTO landing_content (content_key, value_ar, value_en, content_type, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (content_key) DO UPDATE SET value_ar = $2, value_en = $3, content_type = $4, updated_at = NOW()`,
            [item.content_key, ar, en, ct]
          );
          updated++;
        }
        return res.end(JSON.stringify({ success: true, updated }));
      } catch (error) {
        console.error('[landing-content] PUT error:', error.message);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: error.message }));
      }
    }

    // لا توجد بوابة تصفية عامة هنا.
    // كان السطر التالي يتجاهل كل مسار /api/* غير المُدرج صراحةً عبر return next()،
    // فتصلك الطلبات إلى معالج SPA في server.js بدل JSON (‏200 + text/html)،
    // فيفشل res.json() في الواجهة ويظهر خطأ «تعذر تحميل التذاكر».
    // الآن: /neon-db/* وحده يخضع لفحص JWT وتوجيه الكيانات، وبقية /api/* تُعالَج أدناه.

    // Web Vitals endpoint — public (sendBeacon has no auth header), handled BEFORE JWT guard
    if (req.url === '/api/vitals' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        console.log('[Web Vitals]', JSON.stringify({
          metric: body.name,
          value: body.value,
          rating: body.rating,
          page: body.page,
          timestamp: body.timestamp ? new Date(body.timestamp).toISOString() : new Date().toISOString()
        }));
        // Optional: persist to DB for dashboards
        // await dbQuery('INSERT INTO web_vitals (metric_name, value, rating, page, user_agent, created_at) VALUES ($1,$2,$3,$4,$5,NOW())',
        //   [body.name, body.value, body.rating, body.page, body.userAgent]);
      } catch (e) {
        console.error('[vitals] error:', e.message);
      }
      return res.end(JSON.stringify({ success: true })); // Always succeed — never block the beacon
    }

    // DEBUG: Log all RegistrationRequest traffic to trace browser submissions
    if (req.url.includes('RegistrationRequest')) {
      console.log(`[DEBUG-REG] ${req.method} ${req.url} | origin=${req.headers.origin} | x-founder-auth=${req.headers['x-founder-auth']} | content-type=${req.headers['content-type']}`);
    }

    // Parse entity early to allow public registration + founder cross-tenant operations
    const earlyUrlParts = req.url.split('?');
    const earlyPath = earlyUrlParts[0];
    const isApiPath = earlyPath.startsWith('/api/') || earlyPath.startsWith('/neon-db/');

    // Only API paths get a JSON content type here. SPA routes fall through to the
    // static/SPA handlers in server.js and must not inherit this header.
    if (isApiPath) {
      res.setHeader('Content-Type', 'application/json');
    }

    const earlyMatch = earlyPath.match(/^\/neon-db\/entities\/([^\/]+)(?:\/(.+))?$/);
    const earlyEntity = earlyMatch ? earlyMatch[1] : null;
    const isPublicRegistrationPost = earlyEntity === 'RegistrationRequest' && req.method === 'POST';
    const isPublicRegisterPath = earlyPath.startsWith('/neon-db/public-register/') && req.method === 'POST';
    const isFounderEntity = earlyEntity === 'School' || earlyEntity === 'RegistrationRequest' || earlyEntity === 'SystemAdmin' || earlyEntity === 'Teacher' || earlyEntity === 'Student';
    // Phase 1: founder access = verified JWT with role 'founder' ONLY.
    // Public reads of founder entities REMOVED. Forgeable X-Founder-Auth header REMOVED (ignored).
    const earlyJwtUser = getBearerUser(req);
    const isFounderJwt = earlyJwtUser && earlyJwtUser.role === 'founder';
    const authHeader = req.headers.authorization;
    const allowWithoutAuth = isPublicRegistrationPost || isPublicRegisterPath || (isFounderEntity && isFounderJwt);

    // JWT Authentication Middleware
    // Scoped to /neon-db/* only. /api/* routes run their own checks per handler
    // (isFounderUser / getBearerUser), and many are intentionally public
    // (login, webhooks, tier-features, school-features, vitals).
    if (!allowWithoutAuth && earlyPath.startsWith('/neon-db/')) {
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ error: 'Unauthorized: Missing or invalid token' }));
      }
      const token = authHeader.split(' ')[1];
      try {
        req.user = jwt.verify(token, JWT_SECRET);
      } catch (err) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ error: 'Unauthorized: Invalid or expired token' }));
      }
    } else if (authHeader && authHeader.startsWith('Bearer ')) {
      // حتى في المسارات العامة، إن وُجد توكن نحاول فكه لمعرفة المستأجر
      try { req.user = jwt.verify(authHeader.split(' ')[1], JWT_SECRET); } catch { req.user = null; }
    } else {
      req.user = null;
    }

    try {
      const urlParts = req.url.split('?');
      const path = urlParts[0];
      const searchParams = new URLSearchParams(urlParts[1] || '');
      
      // ── Public Registration Links: handle BEFORE entity routing (no auth, school-scoped) ──
      if (path.match(/^\/neon-db\/public-register\//)) {
        async function resolveSchoolPublicEarly(slug) {
          const key = String(slug || '').trim();
          const rows = await dbQuery(
            `SELECT id, name, name_ar, name_en, slug, domain_subdomain, logo_url, subscription_status 
             FROM schools 
             WHERE (slug = $1 OR domain_subdomain = $1 OR id::text = $1) 
             AND subscription_status = 'active' 
             LIMIT 1`,
            [key]
          );
          if (rows.length > 0) return rows[0];
          // Branch slug → parent school (public-school GET resolves branches the same way,
          // otherwise the form loads but submit would 404)
          const bRows = await dbQuery(
            `SELECT s.id, s.name, s.name_ar, s.name_en, s.slug, s.domain_subdomain, s.logo_url, s.subscription_status,
                    b.id AS branch_id
             FROM school_branches b
             JOIN schools s ON s.id::text = b.school_id::text
             WHERE (b.slug = $1 OR b.id::text = $1)
             AND s.subscription_status = 'active'
             LIMIT 1`,
            [key]
          );
          return bRows.length > 0 ? bRows[0] : null;
        }
        // Collision-safe sequential public ID.
        // student_id / employee_id carry GLOBAL unique constraints, while the
        // old COUNT(*) ran per school — so a school with 0 students always
        // retried STU-0001 (already taken by another school) and every submit
        // died with duplicate-key 500 'خطأ داخلي أثناء التسجيل'.
        async function nextPublicId(table, prefix, schoolId, idCol) {
          const rows = await dbQuery(`SELECT COUNT(*) AS c FROM ${table} WHERE school_id = $1`, [schoolId]);
          let n = parseInt(rows[0]?.c || '0', 10) + 1;
          for (let i = 0; i < 200; i++) {
            const candidate = `${prefix}-${String(n).padStart(4, '0')}`;
            // Global check (no school filter): the unique index is global.
            const exists = await dbQuery(`SELECT 1 FROM ${table} WHERE ${idCol} = $1 LIMIT 1`, [candidate]);
            if (exists.length === 0) return candidate;
            n++;
          }
          return `${prefix}-${String(n).padStart(4, '0')}-${Date.now().toString(36)}`;
        }
        // INSERT with one retry on global-unique race (SQLSTATE 23505):
        // two concurrent submits may pick the same free ID.
        async function insertWithIdRetry(insertFn) {
          try {
            return await insertFn();
          } catch (e) {
            const msg = String(e?.message || '');
            if (e?.code !== '23505' && !msg.includes('duplicate key')) throw e;
            return await insertFn(true);
          }
        }
        if (path.match(/^\/neon-db\/public-register\/student\/[^/]+$/) && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const slug = decodeURIComponent(path.split('/').pop());
          try {
            const school = await resolveSchoolPublicEarly(slug);
            if (!school) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'المدرسة غير موجودة أو غير نشطة' })); }
            const branchId = await resolveBranchForSchool(school.id, school.branch_id);
            const academicYearId = await getActiveAcademicYearId(school.id);
            const body = await parseBody(req);
            const { 
              full_name, user_email, phone, grade, section, date_of_birth,
              previous_school, last_result_document_url, national_id_document_url,
              parent_name, parent_phone, parent_email, address, city, notes,
              has_chronic_conditions, chronic_conditions_details,
              has_surgeries, surgery_details,
              has_regular_medications, medication_details
            } = body;
            if (!full_name || !parent_name || !parent_phone) {
              res.statusCode = 400;
              return res.end(JSON.stringify({ error: 'اسم الطالب واسم ولي الأمر ورقم الهاتف مطلوبة' }));
            }
            const portalPassword = generateSecurePassword();
            const hashedPassword = bcrypt.hashSync(portalPassword, 10);
            const studentId = await insertWithIdRetry(async () => {
              const sid = await nextPublicId('students', 'STU', school.id, 'student_id');
              await dbQuery(
              `INSERT INTO students (
                full_name, user_email, student_id, phone, grade, section, date_of_birth,
                previous_school, last_result_document_url, national_id_document_url,
                parent_name, parent_phone, parent_email, address, school_name, city, school_id,
                has_chronic_conditions, chronic_conditions_details,
                has_surgeries, surgery_details,
                has_regular_medications, medication_details,
                portal_password, portal_password_plain, branch_id, academic_year_id, status
              )
               VALUES (
                $1, $2, $3, $4, $5, $6, $7,
                $8, $9, $10,
                $11, $12, $13, $14, $15, $16, $17,
                $18, $19,
                $20, $21,
                $22, $23,
                $24, $25, $26, $27, 'active'
              )
               RETURNING id`,
              [
                full_name.trim(),
                (user_email || '').trim().toLowerCase() || null,
                sid,
                (phone || '').trim() || null,
                (grade || '').trim() || null,
                (section || '').trim() || null,
                date_of_birth ? date_of_birth.substring(0, 10) : null,
                (previous_school || '').trim() || null,
                last_result_document_url || null,
                national_id_document_url || null,
                parent_name.trim(),
                parent_phone.trim(),
                (parent_email || '').trim().toLowerCase() || null,
                (address || '').trim() || null,
                school.name_ar || school.name || school.name_en,
                (city || '').trim() || null,
                school.id,
                !!has_chronic_conditions,
                (chronic_conditions_details || '').trim() || null,
                !!has_surgeries,
                (surgery_details || '').trim() || null,
                !!has_regular_medications,
                (medication_details || '').trim() || null,
                hashedPassword,
                portalPassword,
                branchId,
                academicYearId
              ]
              );
              return sid;
            });
            return res.end(JSON.stringify({ success: true, message: 'تم التسجيل بنجاح', student_id: studentId, portal_password: portalPassword, school_name: school.name_ar || school.name }));
          } catch (e) {
            console.error('[public-register] student error:', e.message);
            res.statusCode = 500;
            return res.end(JSON.stringify({ error: 'خطأ داخلي أثناء التسجيل' }));
          }
        }
        if (path.match(/^\/neon-db\/public-register\/teacher\/[^/]+$/) && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const slug = decodeURIComponent(path.split('/').pop());
          try {
            const school = await resolveSchoolPublicEarly(slug);
            if (!school) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'المدرسة غير موجودة أو غير نشطة' })); }
            const branchId = await resolveBranchForSchool(school.id, school.branch_id);
            const academicYearId = await getActiveAcademicYearId(school.id);
            const body = await parseBody(req);
            const { full_name, email, phone, subjects, experience_years, bio, city, notes, cv_document_url, certificates_urls } = body;
            if (!full_name) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'الاسم الكامل مطلوب' })); }
            // ensure new columns exist (hot-fix for running prod without restart)
            await dbQuery(`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS city TEXT`).catch(()=>{});
            await dbQuery(`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS notes TEXT`).catch(()=>{});
            await dbQuery(`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS cv_document_url TEXT`).catch(()=>{});
            await dbQuery(`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS certificates_urls TEXT`).catch(()=>{});
            const portalPassword = generateSecurePassword();
            const hashedPassword = bcrypt.hashSync(portalPassword, 10);
            const certsValue = Array.isArray(certificates_urls) ? JSON.stringify(certificates_urls) : (certificates_urls || null);
            let empId;
            await insertWithIdRetry(async () => {
              empId = await nextPublicId('teachers', 'TCH', school.id, 'employee_id');
              await dbQuery(
              `INSERT INTO teachers (full_name, email, employee_id, phone, subjects, experience_years, bio, city, notes, cv_document_url, certificates_urls, school_id, portal_password, portal_password_plain, status, branch_id, academic_year_id)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'active', $15, $16)
               RETURNING id`,
              [full_name.trim(), (email || '').trim().toLowerCase() || null, empId, (phone || '').trim() || null, (subjects || '').trim() || null, experience_years ? parseInt(experience_years) : null, (bio || '').trim() || null, (city || '').trim() || null, (notes || '').trim() || null, cv_document_url || null, certsValue, school.id, hashedPassword, portalPassword, branchId, academicYearId]
            );
            });
            return res.end(JSON.stringify({ success: true, message: 'تم التسجيل بنجاح', employee_id: empId, portal_password: portalPassword, school_name: school.name_ar || school.name }));
          } catch (e) {
            console.error('[public-register] teacher error:', e.message);
            res.statusCode = 500;
            return res.end(JSON.stringify({ error: 'خطأ داخلي أثناء التسجيل' }));
          }
        }
        if (path.match(/^\/neon-db\/public-register\/staff\/[^/]+$/) && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const slug = decodeURIComponent(path.split('/').pop());
          try {
            const school = await resolveSchoolPublicEarly(slug);
            if (!school) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'المدرسة غير موجودة أو غير نشطة' })); }
            const branchId = await resolveBranchForSchool(school.id, school.branch_id);
            const academicYearId = await getActiveAcademicYearId(school.id);
            const body = await parseBody(req);
            const { full_name, email, phone, role, notes, date_of_birth, specialty, cv_document_url, certificates_urls } = body;
            if (!full_name) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'الاسم الكامل مطلوب' })); }
            // Public staff registrations belong to staff_members (NOT system_admins):
            // they show up in StaffControl immediately and log in via the staff
            // portal. system_admins rows would get full-admin access via the
            // admin login, which must never be granted through a public link.
            await dbQuery(`ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS date_of_birth TEXT`).catch(()=>{});
            await dbQuery(`ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS specialty TEXT`).catch(()=>{});
            await dbQuery(`ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS cv_document_url TEXT`).catch(()=>{});
            await dbQuery(`ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS certificates_urls TEXT`).catch(()=>{});
            const portalPassword = generateSecurePassword();
            const hashedPassword = bcrypt.hashSync(portalPassword, 10);
            const certsValue = Array.isArray(certificates_urls) ? JSON.stringify(certificates_urls) : (certificates_urls || null);
            // A public link must never be able to mint an 'admin' role.
            let staffRole = String(role || 'staff').trim().toLowerCase() || 'staff';
            if (staffRole === 'admin') staffRole = 'staff';
            let staffId;
            await insertWithIdRetry(async () => {
              staffId = await nextPublicId('staff_members', 'STF', school.id, 'employee_id');
              await dbQuery(
              `INSERT INTO staff_members (full_name, employee_id, email, phone, role, notes, date_of_birth, specialty, cv_document_url, certificates_urls, school_id, portal_password, status, branch_id, academic_year_id)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'active', $13, $14)
               RETURNING id`,
              [full_name.trim(), staffId, (email || '').trim().toLowerCase() || null, (phone || '').trim() || null, staffRole, (notes || '').trim() || null, date_of_birth || null, (specialty || '').trim() || null, cv_document_url || null, certsValue, school.id, hashedPassword, branchId, academicYearId]
            );
            });
            return res.end(JSON.stringify({ success: true, message: 'تم التسجيل بنجاح', staff_id: staffId, portal_password: portalPassword, school_name: school.name_ar || school.name }));
          } catch (e) {
            console.error('[public-register] staff error:', e.message);
            res.statusCode = 500;
            return res.end(JSON.stringify({ error: 'خطأ داخلي أثناء التسجيل' }));
          }
        }
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: 'Route not found' }));
      }
      
      const entityMatch = path.match(/^\/neon-db\/entities\/([^\/]+)(?:\/(.+))?$/);

      // الرقم المدرسي: التالي المتاح ضمن نطاق المدرسة الحالية فقط
      // (يجب أن يسبق حارس 404 لمسارات /neon-db/ غير المطابقة للكيانات)
      if ((path === '/neon-db/next-student-id' || path === '/api/next-student-id') && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        const effSchool = req.user?.school_id || new URL(req.url, 'http://localhost').searchParams.get('school_id') || null;
        const nextId = await getNextSchoolStudentId(effSchool);
        return res.end(JSON.stringify({ student_id: nextId, school_id: effSchool }));
      }

      // ── Delete Virtual Class — معلم (مالك الحصة) أو مدير نظام ──
      // Dedicated endpoint so permission is enforced explicitly (a plain
      // /entities/VirtualSession DELETE would only scope by school_id and let a
      // teacher remove any class in the school). Must run BEFORE the /neon-db
      // 404 guard below, otherwise it is unreachable.
      const virtualClassDeleteMatch = path.match(/^\/(api|neon-db)\/virtual-classes\/([^/]+)$/);
      if (virtualClassDeleteMatch && req.method === 'DELETE') {
        res.setHeader('Content-Type', 'application/json');
        const actor = getBearerUser(req) || req.user;
        if (!actor) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: 'Auth required' }));
        }
        const classId = virtualClassDeleteMatch[2];
        try {
          const rows = await dbQuery(
            `SELECT id, teacher_id, school_id FROM virtual_sessions WHERE id = $1 LIMIT 1`,
            [classId]
          );
          if (rows.length === 0) {
            res.statusCode = 404;
            return res.end(JSON.stringify({ error: 'Virtual class not found' }));
          }
          const session = rows[0];

          // Permission: founder → any; admin/school_admin → same school;
          // teacher → only their own class.
          const role = actor.role;
          let allowed = false;
          if (role === 'founder') {
            allowed = true;
          } else if (role === 'admin' || role === 'school_admin') {
            allowed = !session.school_id || !actor.school_id || String(session.school_id) === String(actor.school_id);
          } else if (role === 'teacher') {
            const ownerUuid = await resolveTeacherUuid(actor);
            allowed = !!ownerUuid && String(session.teacher_id) === String(ownerUuid);
          }
          if (!allowed) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'You do not have permission to delete this class' }));
          }

          // Remove dependent rows first (chat + participants), then the session.
          await dbQuery(`DELETE FROM room_messages WHERE room_id = $1`, [classId]).catch(() => {});
          await dbQuery(`DELETE FROM session_participants WHERE session_id = $1`, [classId]).catch(() => {});
          await dbQuery(`DELETE FROM virtual_sessions WHERE id = $1`, [classId]);

          return res.end(JSON.stringify({ success: true, deleted: classId }));
        } catch (e) {
          console.error('[delete-virtual-class]', e);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: e.message || 'Delete failed' }));
        }
      }

      // Only /neon-db/* paths are subject to entity routing; /api/* paths must
      // fall through to the route handlers below. An unmatched /api/* path used
      // to be rejected here with 404, which is what made every route after this
      // point unreachable dead code.
      if (!entityMatch && path.startsWith('/neon-db/')) {
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: 'Route not found' }));
      }

      // ── Delete School (Founder action) — حذف المدرسة وجميع بياناتها ──
      const deleteSchoolMatch = path.match(/^\/(api|neon-db)\/delete-school\/([^/]+)$/);
      if (deleteSchoolMatch && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        if (!isFounderUser(req)) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
        const schoolId = deleteSchoolMatch[2];
        try {
          const schoolRows = await dbQuery('SELECT name FROM schools WHERE id::text = $1', [schoolId]);
          const schoolName = schoolRows.length ? schoolRows[0].name : null;
          // حذف جميع السجلات التي تحتوي على school_id في أي جدول
          const cols = await dbQuery(`SELECT table_name FROM information_schema.columns WHERE column_name = 'school_id' AND table_schema = 'public'`);
          for (const c of cols) {
            const t = c.table_name;
            if (!/^[a-z_]+$/.test(t)) continue;
            await dbQuery(`DELETE FROM ${t} WHERE school_id::text = $1`, [schoolId]);
          }
          // حذف طلبات التسجيل المرتبطة باسم المدرسة (إن وُجد)
          if (schoolName) {
            await dbQuery('DELETE FROM registration_requests WHERE school_name = $1', [schoolName]);
          }
          // حذف المدرسة نفسها
          await dbQuery('DELETE FROM schools WHERE id::text = $1', [schoolId]);
          return res.end(JSON.stringify({ success: true }));
        } catch (e) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: e.message || 'Delete failed' }));
        }
      }

      // Entity dispatch (/neon-db/entities/* only). Its body also issues a batch
      // of CREATE TABLE IF NOT EXISTS statements, so it must not run for /api/*.
      if (entityMatch) {
        const entityName = entityMatch[1];
        const entityId = entityMatch[2];
        const table = getTableName(entityName);

        // Lazy migration: some deployments predate class_schedules. Ensure the
        // table and columns exist before add/edit operations use it.
        if (table === 'class_schedules' && !globalThis.__classSchedulesMigrated) {
          try {
            await sql.query(`
              CREATE TABLE IF NOT EXISTS class_schedules (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                grade TEXT,
                section TEXT,
                academic_track TEXT DEFAULT 'sudanese',
                day_of_week TEXT,
                start_time TEXT,
                end_time TEXT,
                room TEXT,
                subject_id TEXT,
                subject_name TEXT,
                teacher_id TEXT,
                teacher_name TEXT,
                school_id UUID,
                branch_id UUID,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
              )
            `);
            await sql.query(`ALTER TABLE class_schedules ADD COLUMN IF NOT EXISTS academic_track TEXT DEFAULT 'sudanese'`);
            await sql.query(`ALTER TABLE class_schedules ADD COLUMN IF NOT EXISTS school_id UUID`);
            await sql.query(`ALTER TABLE class_schedules ADD COLUMN IF NOT EXISTS branch_id UUID`);
            globalThis.__classSchedulesMigrated = true;
          } catch (e) {
            console.error('[class_schedules migration]', e.message);
          }
        }

        // Lazy migration for room_messages: ensures columns exist even if the
        // server started before the schema update (avoids "column does not exist").
        if (table === 'room_messages' && !globalThis.__roomMessagesMigrated) {
          try {
            await sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS room_id TEXT`;
            await sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS sender_id TEXT`;
            await sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS content TEXT`;
            await sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'text'`;
            await sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS file_url TEXT`;
            await sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS file_name TEXT`;
            await sql`ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS file_size TEXT`;
            await sql`ALTER TABLE room_messages ALTER COLUMN room_name DROP NOT NULL`.catch(() => {});
            await sql`ALTER TABLE room_messages ALTER COLUMN message_text DROP NOT NULL`.catch(() => {});
            await sql`ALTER TABLE room_messages ALTER COLUMN sender_role DROP NOT NULL`.catch(() => {});
          } catch (e) { console.warn('[room_messages migration]', e.message); }
          globalThis.__roomMessagesMigrated = true;
        }

        if (!table || !ALLOWED_TABLES.has(table)) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: `Unknown entity: ${entityName}` }));
        }

        if (table === 'study_materials') {
          let studyMaterialsReady = await studyMaterialsSchemaReady;
          if (!studyMaterialsReady) {
            // Startup migrations can fail while Neon is temporarily unreachable.
            // Retry schema setup at the first material request instead of
            // permanently treating every later upload as unavailable.
            try {
              await sql`
                CREATE TABLE IF NOT EXISTS study_materials (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  title TEXT NOT NULL,
                  subject_name TEXT,
                  subject_id UUID,
                  grade TEXT,
                  type TEXT DEFAULT 'document',
                  curriculum TEXT DEFAULT 'sudanese',
                  content TEXT,
                  file_url TEXT,
                  external_url TEXT,
                  description TEXT,
                  teacher_name TEXT,
                  author TEXT,
                  is_published BOOLEAN DEFAULT TRUE,
                  thumbnail_url TEXT,
                  cover_image_url TEXT,
                  school_id UUID,
                  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                )
              `;
              await sql`
                ALTER TABLE study_materials
                ADD COLUMN IF NOT EXISTS subject_name TEXT,
                ADD COLUMN IF NOT EXISTS subject_id UUID,
                ADD COLUMN IF NOT EXISTS curriculum TEXT DEFAULT 'sudanese',
                ADD COLUMN IF NOT EXISTS teacher_name TEXT,
                ADD COLUMN IF NOT EXISTS content TEXT,
                ADD COLUMN IF NOT EXISTS external_url TEXT,
                ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT TRUE,
                ADD COLUMN IF NOT EXISTS author TEXT,
                ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
                ADD COLUMN IF NOT EXISTS cover_image_url TEXT,
                ADD COLUMN IF NOT EXISTS school_id UUID
              `;
              await sql`CREATE INDEX IF NOT EXISTS idx_study_materials_school_id ON study_materials(school_id)`;
              await sql`CREATE INDEX IF NOT EXISTS idx_study_materials_curriculum ON study_materials(curriculum)`;
              await sql`UPDATE study_materials SET curriculum = 'sudanese' WHERE curriculum IS NULL OR curriculum = ''`;
              studyMaterialsSchemaReady = Promise.resolve(true);
              studyMaterialsReady = true;
            } catch (retryError) {
              console.error('[neon] retry study_materials schema:', retryError.message);
              studyMaterialsReady = false;
            }
          }
          if (!studyMaterialsReady) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Study materials database is unavailable' }));
          }
        }
        if (table === 'teachers') {
          let teachersReady = await teacherSchemaReady;
          if (!teachersReady) {
            try {
              await ensureTeacherFormColumns();
              teacherSchemaReady = Promise.resolve(true);
              teachersReady = true;
            } catch (retryError) {
              console.error('[neon] retry teachers schema:', retryError.message);
              teachersReady = false;
            }
          }
          if (!teachersReady) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Teacher database is unavailable' }));
          }
        }
        if (table === 'students' && !(await studentUsernameSchemaReady)) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json');
          return res.end(JSON.stringify({ error: 'Student database is unavailable' }));
        }

        // Multi-tenant helpers
         const TENANT_TABLES_SET = new Set(['students','teachers','attendance','subjects','library_books','financial_records','activity_posts','activity_comments','activity_chats','audit_logs','bus_drivers','bus_driver_reports','card_top_ups','class_schedules','donations','friend_requests','store_items','purchases','study_rooms','study_groups','study_group_posts','study_materials','student_awards','student_grades','student_reports','supervisors','staff_members','teacher_ratings','teacher_tasks','portal_access_configs','portal_groups','portal_group_messages','portal_notifications','private_messages','room_messages','room_videos','book_reviews','message_read_receipts','typing_indicators','fines','parent_link_requests','virtual_sessions','session_participants','official_announcements','counseling_cases','case_assessments','intervention_plans','follow_ups','case_visibility_logs','fee_structures','student_fees','fee_payments','activity_fees','student_activity_fees','student_wallet','wallet_transactions','hall_rentals','other_revenue','expenses','salary_records','purchase_orders','visitors','system_admins','system_settings','student_teacher_bonds','bond_payments','school_subscriptions','school_branches']);
         const isTenantTable = TENANT_TABLES_SET.has(table);
        const tenantId = req.user?.school_id || null;
        const ACADEMIC_YEAR_SCOPED_TABLES = new Set(['students', 'teachers', 'staff_members']);

        // CRIT-2: Reject requests for tenant tables when JWT has no school_id (prevents cross-tenant data leak)
        if (isTenantTable && !tenantId && req.user && req.user.role !== 'founder') {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'school_id is required in your account to access this resource' }));
        }

        // ===== Recorded (unlisted YouTube) videos: role + ownership guard =====
        // This table mixes two audiences: teachers manage their own rows, students
        // read rows aimed at them. Neither should touch the generic entity API
        // blindly, so every verb is gated here before any SQL runs.
        const isVideoTable = table === 'teacher_youtube_videos';
        let forcedVideoTeacherId = null;
        if (isVideoTable) {
          const role = req.user?.role;
          if (role === 'student') {
            if (req.method !== 'GET') {
              res.statusCode = 403;
              return res.end(JSON.stringify({ error: 'Students have read-only access to recorded videos' }));
            }
            // Students read through /api/student/teacher-videos (scoped + target
            // filtered); the raw entity list would leak hidden/other-class rows.
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'Use /api/student/teacher-videos to list recorded videos' }));
          }
          if (role === 'teacher') {
            forcedVideoTeacherId = await resolveTeacherUuid(req.user);
            if (!forcedVideoTeacherId) {
              res.statusCode = 403;
              return res.end(JSON.stringify({ error: 'Teacher profile not found' }));
            }
          } else if (role !== 'founder' && role !== 'school_admin' && role !== 'admin') {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'Not authorized for recorded videos' }));
          }
          // Existing rows were created before school_id was populated on insert;
          // every write (and every single-row read) re-verifies ownership here so
          // a stolen/guessed id can never be read or mutated across teachers.
          if (entityId && (req.method === 'PUT' || req.method === 'DELETE' || req.method === 'GET')) {
            const existingVideo = await loadVideoForWrite(entityId);
            if (!existingVideo) {
              res.statusCode = 404;
              return res.end(JSON.stringify({ error: 'Video not found' }));
            }
            if (!(await canManageVideo(req, existingVideo, tenantId))) {
              res.statusCode = 403;
              return res.end(JSON.stringify({ error: 'You do not own this video' }));
            }
          }
        }

        // ===== Independent Teacher Portal Tables =====
         sql`
           CREATE TABLE IF NOT EXISTS teacher_own_students (
             id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
             teacher_id UUID NOT NULL,
             independent_teacher_id VARCHAR(50),
             school_id UUID,
             student_name TEXT NOT NULL,
             student_email TEXT,
             student_phone TEXT,
             grade TEXT,
             parent_name TEXT,
             parent_phone TEXT,
             parent_email TEXT,
             status TEXT DEFAULT 'active',
             joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
             created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
           )
        `.then(() => console.log('[neon] teacher_own_students table verified'))
          .catch(err => console.error('[neon] teacher_own_students:', err.message));

         sql`
           CREATE TABLE IF NOT EXISTS teacher_assignments (
             id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
             teacher_id UUID NOT NULL,
             independent_teacher_id VARCHAR(50),
             school_id UUID,
             title TEXT NOT NULL,
             description TEXT,
             subject TEXT,
             grade TEXT,
             class_id VARCHAR(100),
             grade_id VARCHAR(100),
             section TEXT,
             target_classes JSONB DEFAULT '[]',
             questions JSONB DEFAULT '[]',
             due_date TIMESTAMP WITH TIME ZONE,
             total_points INTEGER DEFAULT 100,
             attachment_url TEXT,
             status TEXT DEFAULT 'active',
             created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
           )
         `.then(() => console.log('[neon] teacher_assignments table verified'))
           .catch(err => console.error('[neon] teacher_assignments:', err.message));

         sql`
           CREATE TABLE IF NOT EXISTS teacher_exams (
             id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
             teacher_id UUID NOT NULL,
             independent_teacher_id VARCHAR(50),
             school_id UUID,
            title TEXT NOT NULL,
            description TEXT,
            subject TEXT,
            grade TEXT,
            duration_minutes INTEGER DEFAULT 60,
            total_points INTEGER DEFAULT 100,
             questions JSONB DEFAULT '[]',
             due_date TIMESTAMP WITH TIME ZONE,
             status TEXT DEFAULT 'active',
             created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
           )
         `.then(() => console.log('[neon] teacher_exams table verified'))
           .catch(err => console.error('[neon] teacher_exams:', err.message));

         sql`
           CREATE TABLE IF NOT EXISTS teacher_submissions (
             id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
             teacher_id UUID NOT NULL,
             independent_teacher_id VARCHAR(50),
             assignment_id UUID,
             exam_id UUID,
             student_id UUID,
             student_name TEXT,
             school_id UUID,
             answers JSONB DEFAULT '{}',
             score NUMERIC,
             feedback TEXT,
             status TEXT DEFAULT 'submitted',
             submitted_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
             graded_at TIMESTAMP WITH TIME ZONE
           )
         `.then(() => console.log('[neon] teacher_submissions table verified'))
           .catch(err => console.error('[neon] teacher_submissions:', err.message));

         sql`
           CREATE TABLE IF NOT EXISTS teacher_live_classes (
             id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
             teacher_id UUID NOT NULL,
             independent_teacher_id VARCHAR(50),
             school_id UUID,
            title TEXT NOT NULL,
            description TEXT,
            subject TEXT,
            grade TEXT,
            scheduled_at TIMESTAMP WITH TIME ZONE,
            duration_minutes INTEGER DEFAULT 60,
            room_token TEXT,
            room_url TEXT,
            status TEXT DEFAULT 'scheduled',
            max_students INTEGER DEFAULT 30,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          )
        `.then(() => console.log('[neon] teacher_live_classes table verified'))
          .catch(err => console.error('[neon] teacher_live_classes:', err.message));

        sql`
           CREATE TABLE IF NOT EXISTS class_participants (
             id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
             class_id UUID NOT NULL,
             student_id UUID,
             independent_student_id VARCHAR(50),
             student_name TEXT,
             school_id UUID,
             joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
             left_at TIMESTAMP WITH TIME ZONE
           )
         `.then(() => console.log('[neon] class_participants table verified'))
           .catch(err => console.error('[neon] class_participants:', err.message));

         sql`
           CREATE TABLE IF NOT EXISTS teacher_youtube_videos (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            teacher_id UUID NOT NULL,
            school_id UUID,
            title TEXT NOT NULL,
            description TEXT,
            youtube_url TEXT NOT NULL,
            thumbnail_url TEXT,
            subject TEXT,
            grade TEXT,
            is_hidden BOOLEAN DEFAULT FALSE,
            order_index INTEGER DEFAULT 0,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          )
        `.then(async () => {
          await sql.query(`ALTER TABLE teacher_youtube_videos ADD COLUMN IF NOT EXISTS target_type TEXT DEFAULT 'all'`).catch(()=>{});
          await sql.query(`ALTER TABLE teacher_youtube_videos ADD COLUMN IF NOT EXISTS target_student_id UUID`).catch(()=>{});
          await sql.query(`ALTER TABLE teacher_youtube_videos ADD COLUMN IF NOT EXISTS target_student_name TEXT`).catch(()=>{});
          await sql.query(`ALTER TABLE teacher_youtube_videos ADD COLUMN IF NOT EXISTS video_duration TEXT`).catch(()=>{});
          // Class targeting: array of "grade|section" keys (lower-cased), shared with the student match key
          await sql.query(`ALTER TABLE teacher_youtube_videos ADD COLUMN IF NOT EXISTS target_classes JSONB DEFAULT '[]'`).catch(()=>{});
          // Same independent-id columns every teacher-owned table carries, so the
          // generic IND- resolution on create stays valid for this table too.
          await sql.query(`ALTER TABLE teacher_youtube_videos ADD COLUMN IF NOT EXISTS independent_teacher_id VARCHAR(50)`).catch(()=>{});
          // Admin school-level videos: teacher_id may be NULL (school-wide library
          // published by the administration). Teachers see them read-only and
          // students receive them through the school_id scope.
          await sql.query(`ALTER TABLE teacher_youtube_videos ALTER COLUMN teacher_id DROP NOT NULL`).catch(()=>{});
          console.log('[neon] teacher_youtube_videos table verified with target columns');
        })
          .catch(err => console.error('[neon] teacher_youtube_videos:', err.message));

        sql`
          CREATE TABLE IF NOT EXISTS teacher_subscriptions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            teacher_id UUID NOT NULL,
            student_id UUID NOT NULL,
            student_name TEXT,
            student_email TEXT,
            school_id UUID,
            plan TEXT DEFAULT 'monthly',
            amount NUMERIC DEFAULT 0,
            status TEXT DEFAULT 'pending',
            payment_method TEXT,
            started_at TIMESTAMP WITH TIME ZONE,
            expires_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          )
        `.then(() => console.log('[neon] teacher_subscriptions table verified'))
          .catch(err => console.error('[neon] teacher_subscriptions:', err.message));

        sql`
          CREATE TABLE IF NOT EXISTS curriculum_books (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            title TEXT NOT NULL,
            title_ar TEXT,
            subject TEXT NOT NULL,
            grade TEXT NOT NULL,
            author TEXT,
            publisher TEXT,
            year TEXT,
            cover_url TEXT,
            file_url TEXT,
            description TEXT,
            description_ar TEXT,
            is_public BOOLEAN DEFAULT TRUE,
            school_id UUID,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          )
         `.then(() => console.log('[neon] curriculum_books table verified'))
           .catch(err => console.error('[neon] curriculum_books:', err.message));

         // Add independent_teacher_id/independent_student_id columns to entity tables for tenant isolation
         const IND_COLS_SQL = `
           DO $$ BEGIN
             ALTER TABLE teacher_own_students ADD COLUMN IF NOT EXISTS independent_teacher_id VARCHAR(50);
             ALTER TABLE teacher_assignments ADD COLUMN IF NOT EXISTS independent_teacher_id VARCHAR(50);
              ALTER TABLE teacher_assignments ADD COLUMN IF NOT EXISTS class_id VARCHAR(100);
              ALTER TABLE teacher_assignments ADD COLUMN IF NOT EXISTS grade_id VARCHAR(100);
              ALTER TABLE teacher_assignments ADD COLUMN IF NOT EXISTS section TEXT;
              ALTER TABLE teacher_assignments ADD COLUMN IF NOT EXISTS target_classes JSONB DEFAULT '[]';
              ALTER TABLE teacher_assignments ADD COLUMN IF NOT EXISTS questions JSONB DEFAULT '[]';
             ALTER TABLE teacher_exams ADD COLUMN IF NOT EXISTS independent_teacher_id VARCHAR(50);
             ALTER TABLE teacher_submissions ADD COLUMN IF NOT EXISTS independent_teacher_id VARCHAR(50);
             ALTER TABLE teacher_live_classes ADD COLUMN IF NOT EXISTS independent_teacher_id VARCHAR(50);
             ALTER TABLE class_participants ADD COLUMN IF NOT EXISTS independent_teacher_id VARCHAR(50);
           EXCEPTION WHEN duplicate_column THEN END $$;`;
         dbQuery(IND_COLS_SQL).catch(()=>{});

         // ===== LIST =====
        if (req.method === 'GET' && !entityId) {
          let orderBy = searchParams.get('order') || '-created_at';
          const limit = parseInt(searchParams.get('limit')) || 200;
          const offset = parseInt(searchParams.get('offset')) || 0;
          const filterStr = searchParams.get('filters');

          let orderColumn = orderBy.startsWith('-') ? orderBy.slice(1) : orderBy;
          if (orderColumn === 'created_date') orderColumn = 'created_at';
          orderColumn = sanitizeColumn(orderColumn) || 'created_at';
          const orderDir = orderBy.startsWith('-') ? 'DESC' : 'ASC';

          const conditions = [];
          const values = [];
          let paramIdx = 1;

          if (filterStr && filterStr !== 'null') {
            try {
              const filters = JSON.parse(filterStr);
              if (filters && typeof filters === 'object') {
                for (const [key, val] of Object.entries(filters)) {
                  // Resolve independent_teacher_id to database teacher_id
                  if (key === 'teacher_id' && typeof val === 'string' && val.startsWith('IND-')) {
                    const resolved = await dbQuery(`SELECT id FROM teachers WHERE independent_teacher_id = $1 LIMIT 1`, [val]);
                    if (resolved.length > 0) {
                      const actualKey = sanitizeColumn('teacher_id');
                      conditions.push(`${actualKey} = $${paramIdx}`);
                      values.push(resolved[0].id);
                      paramIdx++;
                    }
                    continue;
                  }
                  // Resolve independent_student_id to database student_id
                  if (key === 'student_id' && typeof val === 'string' && val.startsWith('STU-')) {
                    const resolved = await dbQuery(`SELECT id FROM students WHERE independent_student_id = $1 LIMIT 1`, [val]);
                    if (resolved.length > 0) {
                      const actualKey = sanitizeColumn('student_id');
                      conditions.push(`${actualKey} = $${paramIdx}`);
                      values.push(resolved[0].id);
                      paramIdx++;
                    }
                    continue;
                  }
                  let actualKey = key;
                  if (table === 'portal_notifications' && key === 'recipient_id') {
                    actualKey = 'user_id';
                  }
                  const col = sanitizeColumn(actualKey);
                  if (!col || val === null || val === undefined) continue;

                  if (typeof val === 'object' && val.$in) {
                    const ph = val.$in.map((_, i) => `$${paramIdx + i}`);
                    conditions.push(`${col} IN (${ph.join(', ')})`);
                    values.push(...val.$in);
                    paramIdx += val.$in.length;
                  } else if (Array.isArray(val)) {
                    const ph = val.map((_, i) => `$${paramIdx + i}`);
                    conditions.push(`${col} IN (${ph.join(', ')})`);
                    values.push(...val);
                    paramIdx += val.length;
                  } else if (typeof val === 'object' && val.$ne) {
                    conditions.push(`${col} != $${paramIdx}`);
                    values.push(val.$ne); paramIdx++;
                  } else if (typeof val === 'object' && val.$gte) {
                    conditions.push(`${col} >= $${paramIdx}`);
                    values.push(val.$gte); paramIdx++;
                  } else if (typeof val === 'object' && val.$lte) {
                    conditions.push(`${col} <= $${paramIdx}`);
                    values.push(val.$lte); paramIdx++;
                  } else if (typeof val === 'object' && val.$like) {
                    conditions.push(`${col} ILIKE $${paramIdx}`);
                    values.push(`%${val.$like}%`); paramIdx++;
                  } else {
                    conditions.push(`${col} = $${paramIdx}`);
                    values.push(val); paramIdx++;
                  }
                }
              }
            } catch (e) { /* ignore filter errors */ }
          }
          // Multi-tenant: حقن school_id تلقائياً للمستأجر
          if (isTenantTable && tenantId) {
            conditions.push(`school_id = $${paramIdx}`);
            values.push(tenantId);
            paramIdx++;
          }
          if (ACADEMIC_YEAR_SCOPED_TABLES.has(table)) {
            const academicYearId = await getActiveAcademicYearId(tenantId);
            conditions.push(`(academic_year_id = $${paramIdx} OR academic_year_id IS NULL)`);
            values.push(academicYearId);
            paramIdx++;
          }
          // Recorded videos: a teacher JWT only ever lists its own rows (the
          // filter value can't be spoofed — it comes from the token, not the
          // query string). School admins fall back to school scoping.
          if (isVideoTable) {
            if (forcedVideoTeacherId) {
              conditions.push(`teacher_id = $${paramIdx}`);
              values.push(forcedVideoTeacherId);
              paramIdx++;
            } else if (tenantId) {
              conditions.push(`(school_id = $${paramIdx} OR school_id IS NULL)`);
              values.push(tenantId);
              paramIdx++;
            }
          }
          // Gateway lock accounts: each school admin sees only their school's accounts
          // Multi-branch: فلترة السجلات حسب الفرع إذا تم اختياره (وليس 'all')
          const branchHeader = req.headers['x-branch-id'];
          const branchParam = searchParams.get('branch_id');
          const activeBranchFilter = (branchHeader && branchHeader !== 'all') ? branchHeader : (branchParam && branchParam !== 'all' ? branchParam : null);
          const BRANCH_SCOPED_TABLES = new Set([
            'students', 'teachers', 'subjects', 'study_rooms', 'class_schedules',
            'expenses', 'fee_payments', 'student_fees', 'system_admins', 'system_settings', 'staff_members'
          ]);
          if (BRANCH_SCOPED_TABLES.has(table) && activeBranchFilter) {
            const selectedBranch = (await dbQuery(
              `SELECT id, school_id FROM school_branches WHERE id = $1${tenantId ? ' AND school_id = $2' : ''} LIMIT 1`,
              tenantId ? [activeBranchFilter, tenantId] : [activeBranchFilter]
            ).catch(() => []))[0];
            if (selectedBranch) {
              const mainBranch = (await dbQuery(
                `SELECT id FROM school_branches WHERE school_id = $1 AND is_main = true LIMIT 1`,
                [selectedBranch.school_id]
              ).catch(() => []))[0];
              const visibleBranchIds = [...new Set([activeBranchFilter, mainBranch?.id].filter(Boolean).map(String))];
              const branchPlaceholders = visibleBranchIds.map((_, index) => `$${paramIdx + index}`);
              conditions.push(`(branch_id IN (${branchPlaceholders.join(', ')}) OR branch_id IS NULL)`);
              values.push(...visibleBranchIds);
              paramIdx += visibleBranchIds.length;
            } else {
              conditions.push(`branch_id = $${paramIdx}`);
              values.push(activeBranchFilter);
              paramIdx++;
            }
          }

          if (table === 'gateway_accounts' && tenantId) {
            conditions.push(`school_id = $${paramIdx}`);
            values.push(tenantId);
            paramIdx++;
          }

          const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
          const limitParam = paramIdx;
          const offsetParam = paramIdx + 1;
          const finalValues = [...values, limit, offset];
        
          const q = `SELECT * FROM ${table} ${whereClause} ORDER BY ${orderColumn} ${orderDir} LIMIT $${limitParam} OFFSET $${offsetParam}`;
          const rows = await dbQuery(q, finalValues);
          if (!rows) {
            console.error(`[neon] SELECT from ${table} returned null — DATABASE_URL may be missing`);
            return res.end(JSON.stringify([]));
          }
          if (table === 'registration_requests') {
            console.log(`[DEBUG-REG] LIST OK: ${rows.length} rows returned`);
          }
          return res.end(JSON.stringify(rows));
        }

        // ===== GET ONE =====
        if (req.method === 'GET' && entityId) {
          let rows;
          if (isTenantTable && tenantId && ACADEMIC_YEAR_SCOPED_TABLES.has(table)) {
            const academicYearId = await getActiveAcademicYearId(tenantId);
            rows = await dbQuery(
              `SELECT * FROM ${table} WHERE id = $1 AND school_id = $2 AND (academic_year_id = $3 OR academic_year_id IS NULL)`,
              [entityId, tenantId, academicYearId]
            );
          } else if (isTenantTable && tenantId) {
            rows = await dbQuery(`SELECT * FROM ${table} WHERE id = $1 AND school_id = $2`, [entityId, tenantId]);
          } else if (ACADEMIC_YEAR_SCOPED_TABLES.has(table)) {
            const academicYearId = await getActiveAcademicYearId(null);
            rows = await dbQuery(
              `SELECT * FROM ${table} WHERE id = $1 AND (academic_year_id = $2 OR academic_year_id IS NULL)`,
              [entityId, academicYearId]
            );
          } else if (table === 'gateway_accounts' && tenantId) {
            rows = await dbQuery(`SELECT * FROM ${table} WHERE id = $1 AND school_id = $2`, [entityId, tenantId]);
          } else {
            rows = await dbQuery(`SELECT * FROM ${table} WHERE id = $1`, [entityId]);
          }
          if (rows.length === 0) {
            res.statusCode = 404;
            return res.end(JSON.stringify({ error: 'Not found' }));
          }
          return res.end(JSON.stringify(rows[0]));
        }

        // ===== CREATE =====
        if (req.method === 'POST') {
          const body = await parseBody(req);
          // Resolve independent IDs to database UUIDs for entity tables
          const IND_PREFIX = 'IND-';
          const STU_PREFIX = 'STU-';
          const teacherTables = new Set(['teacher_own_students', 'teacher_assignments', 'teacher_exams', 'teacher_submissions', 'teacher_live_classes', 'class_participants', 'teacher_subscriptions', 'teacher_subscription_requests', 'teacher_youtube_videos']);
          const bothIdTables = new Set(['teacher_subscriptions', 'teacher_subscription_requests']);
          const isTeacherTable = teacherTables.has(table);
          const idCols = isTeacherTable ? ['teacher_id'] : ['student_id'];
          const resolveCols = bothIdTables.has(table) ? ['teacher_id', 'student_id'] : idCols;
          for (const col of resolveCols) {
            if (body[col] && typeof body[col] === 'string' && body[col].startsWith(IND_PREFIX)) {
              const indCol = `independent_${col}`;
              const indVal = body[col];
              const resolved = await dbQuery(`SELECT id FROM teachers WHERE independent_teacher_id = $1 LIMIT 1`, [indVal]);
              if (resolved.length > 0) {
                body[col] = resolved[0].id;
                body[indCol] = indVal;
              }
            } else if (body[col] && typeof body[col] === 'string' && body[col].startsWith(STU_PREFIX)) {
              const indCol = `independent_${col}`;
              const indVal = body[col];
              const resolved = await dbQuery(`SELECT id FROM students WHERE independent_student_id = $1 LIMIT 1`, [indVal]);
              if (resolved.length > 0) {
                body[col] = resolved[0].id;
                body[indCol] = indVal;
              }
            }
          }
          // Multi-tenant: حقن school_id تلقائياً (الأولوية لـ req.user school_id)
          // CRITICAL: Always force school_id to prevent cross-school record creation
          const tenantIdFromUser = req.user?.school_id;
          if (isTenantTable && tenantIdFromUser) {
            body.school_id = tenantIdFromUser;
          }
          // تعبئة school_name تلقائياً من جدول schools لمنع الخلط بين المدارس
          if ((table === 'students' || table === 'teachers') && body.school_id && !body.school_name) {
            try {
              const sch = await dbQuery('SELECT name FROM schools WHERE id::text = $1', [body.school_id]);
              if (sch.length > 0) body.school_name = sch[0].name;
            } catch (e) { /* ignore */ }
          }
          if (['students', 'teachers', 'staff_members'].includes(table)) {
            body.academic_year_id = await getActiveAcademicYearId(body.school_id || tenantIdFromUser);
          }
          // Gateway lock accounts: scope to the admin's school automatically (Option A shared credential)
          // Multi-branch: حقن branch_id إن وُجد في الطلب أو الترويسة
          const BRANCH_SCOPED_TABLES_POST = new Set([
            'students', 'teachers', 'subjects', 'study_rooms', 'class_schedules',
            'expenses', 'fee_payments', 'student_fees', 'system_admins', 'system_settings', 'staff_members'
          ]);
          const branchHeaderPost = req.headers['x-branch-id'];
          const branchFromUser = req.user?.branch_id;
          if (BRANCH_SCOPED_TABLES_POST.has(table)) {
            const requestedBranchId = branchFromUser || (branchHeaderPost && branchHeaderPost !== 'all' ? branchHeaderPost : null) || body.branch_id;
            const schoolIdForBranch = tenantIdFromUser || body.school_id;
            const targetBranchId = await resolveBranchForSchool(schoolIdForBranch, requestedBranchId);
            if (targetBranchId) body.branch_id = targetBranchId;
            else delete body.branch_id;
          }

          if (table === 'gateway_accounts' && tenantIdFromUser) {
            body.school_id = tenantIdFromUser;
          }
        
          if (body.portal_password !== undefined) {
            if (body.portal_password === '') {
              delete body.portal_password;
            } else {
              if (table === 'teachers' || table === 'students' || table === 'staff_members') {
                body.portal_password_plain = String(body.portal_password);
              }
              body.portal_password = hashPassword(body.portal_password);
            }
          }
          if (body.parent_password !== undefined) {
            if (body.parent_password === '') {
              delete body.parent_password;
            } else {
              body.parent_password = hashPassword(body.parent_password);
            }
          }
          if (table === 'gateway_accounts' && body.password !== undefined) {
            if (body.password === '') {
              delete body.password;
            } else {
              body.password = hashPassword(body.password);
            }
          }
          if (table === 'system_admins' && body.password !== undefined) {
            if (body.password === '') {
              delete body.password;
            } else {
              body.password = hashPassword(body.password);
            }
          }

          if (table === 'portal_notifications' && body.recipient_id !== undefined) {
            body.user_id = body.recipient_id;
            delete body.recipient_id;
          }

          // Recorded videos: ownership comes from the token, targeting is
          // normalised (and target_classes serialised) before the insert.
          if (isVideoTable) {
            if (forcedVideoTeacherId) body.teacher_id = forcedVideoTeacherId;
            if (!body.title || !String(body.title).trim()) {
              res.statusCode = 400;
              return res.end(JSON.stringify({ error: 'title is required' }));
            }
            if (!body.youtube_url || !String(body.youtube_url).trim()) {
              res.statusCode = 400;
              return res.end(JSON.stringify({ error: 'youtube_url is required' }));
            }
            if (tenantIdFromUser && !body.school_id) body.school_id = tenantIdFromUser;
            await normaliseVideoTargets(body, true);
          }

          // Hook: Automatically default remaining to amount for student_fees
          if (table === 'student_fees' && body.remaining === undefined) {
            body.remaining = body.amount;
          }

          // Hook: Automatically default payment_type to 'yearly' for fee_structures
          if (table === 'fee_structures' && !body.payment_type) {
            body.payment_type = 'yearly';
          }

          // Hook: Synchronize meeting_url and meet_link for virtual_sessions
          if (table === 'virtual_sessions') {
            if (body.meeting_url !== undefined && body.meet_link === undefined) {
              body.meet_link = body.meeting_url;
            } else if (body.meet_link !== undefined && body.meeting_url === undefined) {
              body.meeting_url = body.meet_link;
            }
          }

          // الرقم المدرسي: تسلسل مستقل لكل مدرسة — يُولّد تلقائياً ضمن نطاق school_id فقط
          if (table === 'students' && body.student_type !== 'independent') {
            const effectiveSchoolId = body.school_id || tenantIdFromUser || null;
            const rawSid = body.student_id !== undefined && body.student_id !== null ? String(body.student_id).trim() : '';
            // IND-… هو معرّف المستقل وليس رقماً مدرسياً — لا نولّد فوقه
            const isIndependentMarker = rawSid.startsWith('IND-');
            if (!isIndependentMarker) {
              if (!rawSid) {
                body.student_id = await getNextSchoolStudentId(effectiveSchoolId);
              } else if (await isSchoolStudentIdTaken(effectiveSchoolId, rawSid)) {
                // الرقم مكرر داخل نفس المدرسة → امنح التالي المتاح تلقائياً (نفس الرقم مسموح في مدرسة أخرى)
                let candidate = await getNextSchoolStudentId(effectiveSchoolId);
                let guard = 0;
                while (await isSchoolStudentIdTaken(effectiveSchoolId, candidate) && guard < 20) {
                  const n = parseSchoolStudentNum(candidate) + 1;
                  candidate = `STU-${String(n).padStart(4, '0')}`;
                  guard++;
                }
                body.student_id = candidate;
              }
            }
          }

          // Sanitize: convert empty strings to null for UUID/ID columns to avoid PostgreSQL type errors
          // ملاحظة: student_id في جدول students هو الرقم المدرسي (TEXT) وليس UUID — لا نصفّره هنا
          const UUID_COLUMNS = table === 'students'
            ? ['subject_id', 'session_id', 'teacher_id', 'expense_id', 'parent_id', 'case_id', 'target_student_id']
            : ['subject_id', 'session_id', 'student_id', 'teacher_id', 'expense_id', 'parent_id', 'case_id', 'target_student_id'];
          for (const col of UUID_COLUMNS) {
            if (body[col] !== undefined && body[col] === '') {
              body[col] = null;
            }
          }
          // Sanitize: convert empty strings for INTEGER columns (Postgres يرفض "" للأعمدة الصحيحة)
          if (table === 'students') {
            for (const col of ['siblings_count', 'sibling_order']) {
              if (body[col] !== undefined && body[col] === '') {
                body[col] = col === 'siblings_count' ? 0 : null;
              }
            }
          }

          const keys = Object.keys(body).filter(k => body[k] !== undefined && sanitizeColumn(k));
          if (keys.length === 0) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'Empty body' }));
          }
          const buildInsert = (payload) => {
            const ks = Object.keys(payload).filter(k => payload[k] !== undefined && sanitizeColumn(k));
            return {
              ks,
              columns: ks.map(k => sanitizeColumn(k)).join(', '),
              placeholders: ks.map((_, i) => `$${i + 1}`).join(', '),
              values: ks.map(k => payload[k])
            };
          };
          let ins = buildInsert(body);
          let rows;
          try {
            rows = await dbQuery(`INSERT INTO ${table} (${ins.columns}) VALUES (${ins.placeholders}) RETURNING *`, ins.values);
          } catch (e) {
            // سباق توليد الرقم المدرسي: أعد التوليد ضمن نفس المدرسة وحاول مرة واحدة
            const msg = String(e?.message || '');
            if (table === 'students' && (msg.includes('idx_students_school_studentid') || msg.includes('duplicate key') || e?.code === '23505')) {
              const effectiveSchoolId = body.school_id || tenantIdFromUser || null;
              body.student_id = await getNextSchoolStudentId(effectiveSchoolId);
              ins = buildInsert(body);
              rows = await dbQuery(`INSERT INTO ${table} (${ins.columns}) VALUES (${ins.placeholders}) RETURNING *`, ins.values);
            } else { throw e; }
          }

          if (!rows || rows.length === 0) {
            console.error(`[neon] INSERT into ${table} returned no rows — DATABASE_URL may be missing or query failed`);
            res.statusCode = 500;
            return res.end(JSON.stringify({ error: 'Database not configured or INSERT failed. Check DATABASE_URL in Render env vars.' }));
          }

          // student_fees balances are maintained atomically by the
          // trigger_update_fee_status DB trigger (see boot SQL) — no app-level
          // update here to avoid double-counting and GENERATED-column errors.

          res.statusCode = 201;
          if (table === 'registration_requests') {
            console.log(`[DEBUG-REG] INSERT OK: id=${rows[0].id} email=${rows[0].email} school=${rows[0].school_name} plan=${rows[0].plan}`);
          }
          return res.end(JSON.stringify(rows[0]));
        }

        // ===== UPDATE =====
        if (req.method === 'PUT' && entityId) {
          const body = await parseBody(req);

          // Sanitize: convert empty strings to null for UUID/ID columns to avoid PostgreSQL type errors
          const UUID_COLUMNS = ['subject_id', 'session_id', 'student_id', 'teacher_id', 'expense_id', 'parent_id', 'case_id', 'target_student_id'];
          for (const col of UUID_COLUMNS) {
            if (body[col] !== undefined && body[col] === '') {
              body[col] = null;
            }
          }
          // Sanitize: convert empty strings for INTEGER columns (Postgres يرفض "" للأعمدة الصحيحة)
          if (table === 'students') {
            for (const col of ['siblings_count', 'sibling_order']) {
              if (body[col] !== undefined && body[col] === '') {
                body[col] = col === 'siblings_count' ? 0 : null;
              }
            }
          }

          if (body.portal_password !== undefined) {
            if (body.portal_password === '') {
              delete body.portal_password;
            } else {
              if (table === 'teachers' || table === 'students' || table === 'staff_members') {
                body.portal_password_plain = String(body.portal_password);
              }
              body.portal_password = hashPassword(body.portal_password);
            }
          }
          if (body.parent_password !== undefined) {
            if (body.parent_password === '') {
              delete body.parent_password;
            } else {
              body.parent_password = hashPassword(body.parent_password);
            }
          }
          if (table === 'gateway_accounts' && body.password !== undefined) {
            if (body.password === '') {
              delete body.password;
            } else {
              body.password = hashPassword(body.password);
            }
          }
          if (table === 'system_admins' && body.password !== undefined) {
            if (body.password === '') {
              delete body.password;
            } else {
              body.password = hashPassword(body.password);
            }
          }

          if (table === 'portal_notifications' && body.recipient_id !== undefined) {
            body.user_id = body.recipient_id;
            delete body.recipient_id;
          }

          // Recorded videos: normalise targeting (JSONB-safe) and freeze ownership.
          if (isVideoTable) {
            if (forcedVideoTeacherId) {
              body.teacher_id = forcedVideoTeacherId;
            } else {
              delete body.teacher_id;
            }
            delete body.school_id;
            await normaliseVideoTargets(body, false);
          }

          // Hook: Synchronize meeting_url and meet_link for virtual_sessions
          if (table === 'virtual_sessions') {
            if (body.meeting_url !== undefined && body.meet_link === undefined) {
              body.meet_link = body.meeting_url;
            } else if (body.meet_link !== undefined && body.meeting_url === undefined) {
              body.meeting_url = body.meet_link;
            }
          }

          const keys = Object.keys(body).filter(k =>
            k !== 'id' && k !== 'created_at' && k !== 'updated_at' && body[k] !== undefined && sanitizeColumn(k)
          );
          if (keys.length === 0) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'No fields to update' }));
          }
          // Multi-tenant: CRITICAL - force school_id in SET to prevent cross-school record tampering
          if (isTenantTable && tenantId) {
            body.school_id = tenantId;
          }
          // الرقم المدرسي: منع التكرار داخل نفس المدرسة عند التعديل (مسموح بين مدارس مختلفة)
          if (table === 'students' && body.student_id !== undefined && body.student_id !== null) {
            const newSid = String(body.student_id).trim();
            if (newSid && !newSid.startsWith('IND-')) {
              const effSchool = body.school_id || tenantId || null;
              if (await isSchoolStudentIdTaken(effSchool, newSid, entityId)) {
                res.statusCode = 409;
                return res.end(JSON.stringify({ error: 'الرقم المدرسي مستخدم بالفعل داخل هذه المدرسة', code: 'DUPLICATE_SCHOOL_STUDENT_ID' }));
              }
            }
          }
          const sets = keys.map((k, i) => `${sanitizeColumn(k)} = $${i + 1}`);
          const values = keys.map(k => {
            const val = body[k];
            if (val !== null && typeof val === 'object' && !Buffer.isBuffer(val)) {
              return JSON.stringify(val);
            }
            return val;
          });
          values.push(entityId);
          let q = `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`;
          // Multi-tenant: منع تعديل سجل لمستأجر آخر (يشمل حسابات القفل المحدودة بالمدرسة)
          if ((table === 'gateway_accounts' || isTenantTable) && tenantId) {
            q = `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $${values.length} AND school_id = $${values.length + 1} RETURNING *`;
            values.push(tenantId);
          } else {
            q = `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`;
          }
          console.log(`[neon] Updating ${table} ID ${entityId}:`, keys.join(', '));
          const rows = await dbQuery(q, values);
          if (rows.length === 0) {
            console.error(`[neon] Update failed: ${table} ID ${entityId} not found`);
            res.statusCode = 404;
            return res.end(JSON.stringify({ error: 'Not found' }));
          }
          console.log(`[neon] Update successful for ${table} ID ${entityId}`);
          return res.end(JSON.stringify(rows[0]));
        }

          // ===== DELETE =====
          if (req.method === 'DELETE' && entityId) {
            if ((table === 'gateway_accounts' || isTenantTable) && tenantId) {
              await dbQuery(`DELETE FROM ${table} WHERE id = $1 AND school_id = $2`, [entityId, tenantId]);
            } else {
              await dbQuery(`DELETE FROM ${table} WHERE id = $1`, [entityId]);
            }
            return res.end(JSON.stringify({ success: true }));
          }
      } // end of /neon-db/entities/* dispatch

      // ── POST /api/approve-teacher — الموافقة على تسجيل معلم + إنشاء حساب ──
      if (req.url === '/api/approve-teacher' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const approver = getBearerUser(req);
          if (!approver) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
          if (approver.role !== 'admin' && approver.role !== 'founder') {
            res.statusCode = 403; return res.end(JSON.stringify({ error: 'Admin or founder role required' }));
          }
          const body = await parseBody(req);
          const { requestId, username, password, school_id } = body;
          if (!requestId || !username || !password) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'requestId, username, and password are required' }));
          }

          // Fetch the registration request
           const reqRows = await dbQuery(
             `SELECT * FROM registration_requests WHERE id = $1 AND role_requested = 'teacher' AND status = 'pending'`,
             [requestId]
           );
          if (reqRows.length === 0) {
            res.statusCode = 404;
            return res.end(JSON.stringify({ error: 'Registration request not found or already processed' }));
          }
          const reg = reqRows[0];

          const resolvedSchoolId = approver.role === 'founder'
            ? await resolveSchoolIdForRegistration(reg.school_id || school_id, reg.school_name)
            : approver.school_id;
          if (approver.role !== 'founder' && !resolvedSchoolId) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'School context is required to approve this teacher' }));
          }
          if (approver.role !== 'founder' && reg.school_id && String(approver.school_id) !== String(reg.school_id)) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'Cannot approve teacher for another school' }));
          }
          const branchId = await resolveBranchForSchool(resolvedSchoolId, reg.branch_id || approver.branch_id);
          const academicYearId = await getActiveAcademicYearId(resolvedSchoolId);

          // Check username uniqueness
          const existingTeacher = await dbQuery(
            `SELECT id FROM teachers WHERE email = $1 OR employee_id = $1`,
            [username]
          );
          if (existingTeacher.length > 0) {
            res.statusCode = 409;
            return res.end(JSON.stringify({ error: 'Username already exists — choose a different one' }));
          }

          // Create teacher account in teachers table
          const teacherId = crypto.randomUUID();
          const hashedPassword = hashPassword(password);
          const subjects = Array.isArray(reg.subjects) ? reg.subjects.join(', ') : (reg.subjects || '');

           await dbQuery(
             `INSERT INTO teachers (id, full_name, email, employee_id, subjects, status, portal_password, school_id, created_at, branch_id, academic_year_id)
              VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, NOW(), $8, $9)`,
             [teacherId, reg.full_name, reg.email, username, subjects, hashedPassword, resolvedSchoolId, branchId, academicYearId]
           );

          // Mark registration request as accepted
          await dbQuery(
            `UPDATE registration_requests SET status = 'accepted', reviewed_at = NOW() WHERE id = $1`,
            [requestId]
          );

          return res.end(JSON.stringify({
            success: true,
            teacherId,
            message: 'Teacher account created — credentials ready for login'
          }));
        } catch (error) {
          console.error('[approve-teacher] error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── POST /api/approve-student — الموافقة على تسجيل طالب + إنشاء حساب ──
      if (req.url === '/api/approve-student' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const approver = getBearerUser(req);
          if (!approver) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
          if (approver.role !== 'admin' && approver.role !== 'founder') {
            res.statusCode = 403; return res.end(JSON.stringify({ error: 'Admin or founder role required' }));
          }
          const body = await parseBody(req);
          const { requestId, username, password, school_id } = body;
          if (!requestId || !username || !password) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'requestId, username, and password are required' }));
          }

           const reqRows = await dbQuery(
             `SELECT * FROM registration_requests WHERE id = $1 AND role_requested = 'student' AND status = 'pending'`,
             [requestId]
           );
          if (reqRows.length === 0) {
            res.statusCode = 404;
            return res.end(JSON.stringify({ error: 'Registration request not found or already processed' }));
          }
          const reg = reqRows[0];

          const resolvedSchoolId = approver.role === 'founder'
            ? await resolveSchoolIdForRegistration(reg.school_id || school_id, reg.school_name)
            : approver.school_id;
          if (approver.role !== 'founder' && !resolvedSchoolId) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'School context is required to approve this student' }));
          }
          if (approver.role !== 'founder' && reg.school_id && String(approver.school_id) !== String(reg.school_id)) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: 'Cannot approve student for another school' }));
          }
          const branchId = await resolveBranchForSchool(resolvedSchoolId, reg.branch_id || approver.branch_id);
          const academicYearId = await getActiveAcademicYearId(resolvedSchoolId);

          const existingStudent = await dbQuery(
            `SELECT id FROM students WHERE user_email = $1 OR student_id = $1`,
            [username]
          );
          if (existingStudent.length > 0) {
            res.statusCode = 409;
            return res.end(JSON.stringify({ error: 'Username already exists — choose a different one' }));
          }

          const studentId = crypto.randomUUID();
          const hashedPassword = hashPassword(password);

           await dbQuery(
             `INSERT INTO students (id, full_name, user_email, student_id, phone, grade, parent_name, parent_phone, parent_email, school_name, city, status, portal_password, school_id, created_at, branch_id, academic_year_id)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'active', $12, $13, NOW(), $14, $15)`,
             [studentId, reg.full_name, reg.email, username, reg.phone, reg.grade || null, reg.director_name || null, null, reg.email, reg.school_name || null, reg.country || null, hashedPassword, resolvedSchoolId, branchId, academicYearId]
           );

          await dbQuery(
            `UPDATE registration_requests SET status = 'accepted', reviewed_at = NOW() WHERE id = $1`,
            [requestId]
          );

          return res.end(JSON.stringify({
            success: true,
            studentId,
            message: 'Student account created — credentials ready for login'
          }));
        } catch (error) {
          console.error('[approve-student] error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── GET /api/subscription-pricing — List pricing plans ──
      if (req.url === '/api/subscription-pricing' && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const rows = await dbQuery('SELECT * FROM subscription_pricing WHERE is_active = true ORDER BY price_monthly ASC, price_yearly ASC');
          return res.end(JSON.stringify(rows));
        } catch (error) {
          console.error('[subscription-pricing] GET error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── POST /api/subscription-pricing — Create/update pricing plan (founder) ──
      if (req.url === '/api/subscription-pricing' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const body = await parseBody(req);
          const { id, plan_name, plan_name_ar, plan_type, price_monthly, price_yearly, currency, trial_days, features, is_active } = body;
          if (!plan_name) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'plan_name is required' }));
          }
          if (id) {
            // Update existing
            const result = await dbQuery(
              `UPDATE subscription_pricing SET plan_name=$1, plan_name_ar=$2, plan_type=$3, price_monthly=$4, price_yearly=$5, currency=$6, trial_days=$7, features=$8, is_active=$9, updated_at=NOW() WHERE id=$10 RETURNING *`,
              [plan_name, plan_name_ar || null, plan_type || 'teacher', price_monthly || 0, price_yearly || 0, currency || 'EGP', trial_days || 30, JSON.stringify(features || []), is_active !== false, id]
            );
            if (result.length === 0) {
              res.statusCode = 404;
              return res.end(JSON.stringify({ error: 'Plan not found' }));
            }
            return res.end(JSON.stringify(result[0]));
          } else {
            // Create new
            const result = await dbQuery(
              `INSERT INTO subscription_pricing (plan_name, plan_name_ar, plan_type, price_monthly, price_yearly, currency, trial_days, features, is_active) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
              [plan_name, plan_name_ar || null, plan_type || 'teacher', price_monthly || 0, price_yearly || 0, currency || 'EGP', trial_days || 30, JSON.stringify(features || []), is_active !== false]
            );
            return res.end(JSON.stringify(result[0]));
          }
        } catch (error) {
          console.error('[subscription-pricing] POST error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── DELETE /api/subscription-pricing/:id — Delete pricing plan ──
      if (req.url?.startsWith('/api/subscription-pricing/') && req.method === 'DELETE') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const planId = req.url.split('/api/subscription-pricing/')[1];
          await dbQuery('UPDATE subscription_pricing SET is_active = false, updated_at = NOW() WHERE id = $1', [planId]);
          return res.end(JSON.stringify({ success: true }));
        } catch (error) {
          console.error('[subscription-pricing] DELETE error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ══════════════════════════════════════════════════════════
      // ── TIER FEATURES: GET /api/tier-features — List all feature flags with tier assignments ──
      // ══════════════════════════════════════════════════════════
      if (req.url === '/api/tier-features' && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const features = await dbQuery('SELECT * FROM feature_flags ORDER BY category, feature_key');
          const tiers = await dbQuery('SELECT tier, feature_key, enabled FROM tier_features');
          const tierMap = {};
          tiers.forEach(t => {
            if (!tierMap[t.tier]) tierMap[t.tier] = {};
            tierMap[t.tier][t.feature_key] = t.enabled;
          });
          const result = features.map(f => ({
            ...f,
            tiers: {
              starter: !!tierMap.starter?.[f.feature_key],
              professional: !!tierMap.professional?.[f.feature_key],
              enterprise: !!tierMap.enterprise?.[f.feature_key],
            }
          }));
          return res.end(JSON.stringify(result));
        } catch (error) {
          console.error('[tier-features] GET error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── GET /api/tier-features/:tier — Get features for a specific tier ──
      if (req.url?.startsWith('/api/tier-features/') && req.method === 'GET' && !req.url.includes('/all')) {
        const tier = req.url.split('/api/tier-features/')[1];
        res.setHeader('Content-Type', 'application/json');
        try {
          const rows = await dbQuery(
            `SELECT f.feature_key, f.name_ar, f.name_en, f.category, COALESCE(tf.enabled, false) as enabled
             FROM feature_flags f
             LEFT JOIN tier_features tf ON f.feature_key = tf.feature_key AND tf.tier = $1
             ORDER BY f.category, f.feature_key`,
            [tier]
          );
          return res.end(JSON.stringify(rows));
        } catch (error) {
          console.error('[tier-features/:tier] GET error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── POST /api/tier-features — Update tier features (founder only) ──
      if (req.url === '/api/tier-features' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        const founder = isFounderUser(req);
        if (!founder) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
        try {
          const body = await parseBody(req);
          const { tier, features } = body; // features = { feature_key: true/false, ... }
          if (!tier || !features || typeof features !== 'object') {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'tier and features object required' }));
          }
          for (const [key, enabled] of Object.entries(features)) {
            await dbQuery(
              `INSERT INTO tier_features (tier, feature_key, enabled)
               VALUES ($1, $2, $3)
               ON CONFLICT (tier, feature_key) DO UPDATE SET enabled = $3`,
              [tier, key, enabled]
            );
          }
          console.log(`[tier-features] Updated ${tier}:`, Object.keys(features).length, 'features');
          return res.end(JSON.stringify({ ok: true, tier, updated: Object.keys(features).length }));
        } catch (error) {
          console.error('[tier-features] POST error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── POST /api/tier-features/bulk — Bulk update all tiers at once (founder only) ──
      if (req.url === '/api/tier-features/bulk' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        const founder = isFounderUser(req);
        if (!founder) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
        try {
          const body = await parseBody(req);
          const { tiers } = body; // tiers = { starter: { key: bool }, professional: {...}, enterprise: {...} }
          if (!tiers || typeof tiers !== 'object') {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'tiers object required' }));
          }
          let count = 0;
          for (const [tier, features] of Object.entries(tiers)) {
            if (!features || typeof features !== 'object') continue;
            for (const [key, enabled] of Object.entries(features)) {
              await dbQuery(
                `INSERT INTO tier_features (tier, feature_key, enabled)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (tier, feature_key) DO UPDATE SET enabled = $3`,
                [tier, key, enabled]
              );
              count++;
            }
          }
          console.log(`[tier-features] Bulk updated ${count} feature-tier mappings`);
          return res.end(JSON.stringify({ ok: true, updated: count }));
        } catch (error) {
          console.error('[tier-features] BULK POST error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

// ── POST /api/tier-features/:tier/:featureKey — Toggle single feature for a tier (founder only) ──
        if (req.url?.startsWith('/api/tier-features/') && req.method === 'POST' && !req.url.includes('/bulk')) {
          res.setHeader('Content-Type', 'application/json');
          const founder = isFounderUser(req);
          if (!founder) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
          try {
            const parts = req.url.split('/api/tier-features/')[1].split('/');
            const tier = parts[0];
            const featureKey = parts[1];
            const body = await parseBody(req);
            const { enabled } = body;
            if (!tier || !featureKey || typeof enabled !== 'boolean') {
              res.statusCode = 400;
              return res.end(JSON.stringify({ error: 'tier, featureKey and enabled required' }));
            }
            await dbQuery(
              `INSERT INTO tier_features (tier, feature_key, enabled)
               VALUES ($1, $2, $3)
               ON CONFLICT (tier, feature_key) DO UPDATE SET enabled = $3`,
              [tier, featureKey, enabled]
            );
            return res.end(JSON.stringify({ ok: true, tier, feature_key: featureKey, enabled }));
          } catch (error) {
            console.error('[tier-features/toggle] error:', error);
            res.statusCode = 500;
            return res.end(JSON.stringify({ error: error.message }));
          }
        }

        // ── POST /api/tier-features/:tier/bulk — Bulk update single tier (founder only) ──
        if (req.url?.startsWith('/api/tier-features/') && req.url.includes('/bulk') && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const founder = isFounderUser(req);
          if (!founder) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
          try {
            const parts = req.url.split('/api/tier-features/')[1].split('/');
            const tier = parts[0];
            const body = await parseBody(req);
            const { features } = body;
            if (!tier || !features || typeof features !== 'object') {
              res.statusCode = 400;
              return res.end(JSON.stringify({ error: 'tier and features object required' }));
            }
            let count = 0;
            for (const [key, enabled] of Object.entries(features)) {
              await dbQuery(
                `INSERT INTO tier_features (tier, feature_key, enabled)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (tier, feature_key) DO UPDATE SET enabled = $3`,
                [tier, key, enabled]
              );
              count++;
            }
            console.log(`[tier-features/${tier}/bulk] Updated ${count} features`);
            return res.end(JSON.stringify({ ok: true, tier, updated: count }));
          } catch (error) {
            console.error('[tier-features/tier-bulk] error:', error);
            res.statusCode = 500;
            return res.end(JSON.stringify({ error: error.message }));
          }
        }

        // ── GET /api/school-features/:schoolId — Get enabled features for a school ──
        if (req.url?.startsWith('/api/school-features/') && req.method === 'GET') {
          const schoolId = req.url.split('/api/school-features/')[1];
        res.setHeader('Content-Type', 'application/json');
        try {
          const schoolRows = await dbQuery('SELECT plan FROM schools WHERE id = $1', [schoolId]);
          if (schoolRows.length === 0) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'School not found' })); }
          const plan = schoolRows[0].plan || 'starter';
          const features = await dbQuery(
            `SELECT tf.feature_key, f.name_ar, f.name_en, f.category
             FROM tier_features tf
             JOIN feature_flags f ON f.feature_key = tf.feature_key
             WHERE tf.tier = $1 AND tf.enabled = true
             ORDER BY f.category, f.feature_key`,
            [plan]
          );
          return res.end(JSON.stringify({ plan, features }));
        } catch (error) {
          console.error('[school-features] GET error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── POST /api/founder/school-plan — Change a school's plan (founder only) ──
      if (req.url === '/api/founder/school-plan' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        const founder = isFounderUser(req);
        if (!founder) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
        try {
          const body = await parseBody(req);
          const { school_id, plan, billing_cycle } = body;
          if (!school_id || !plan) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'school_id and plan required' }));
          }
          await dbQuery(
            'UPDATE schools SET plan = $1, billing_cycle = COALESCE($2, billing_cycle), updated_at = NOW() WHERE id = $3',
            [plan, billing_cycle, school_id]
          );
          console.log(`[founder/school-plan] School ${school_id} → plan: ${plan}`);
          return res.end(JSON.stringify({ ok: true, school_id, plan }));
         } catch (error) {
           console.error('[founder/school-plan] POST error:', error);
           res.statusCode = 500;
           return res.end(JSON.stringify({ error: error.message }));
         }
       }

       // ── POST /api/school-subscription-request — School requests plan upgrade ──
       if (req.url === '/api/school-subscription-request' && req.method === 'POST') {
         res.setHeader('Content-Type', 'application/json');
         try {
           const me = getBearerUser(req);
           if (!me) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
           const body = await parseBody(req);
           const { requested_plan, billing_cycle, payment_receipt_url, payment_receipt_filename, sender_name, transfer_reference, bank_name } = body;
           if (!requested_plan || !['starter','professional','enterprise'].includes(requested_plan)) {
             res.statusCode = 400; return res.end(JSON.stringify({ error: 'Invalid requested_plan' }));
           }
           const schoolInfo = await dbQuery('SELECT id, plan FROM schools WHERE id = $1', [me.school_id]);
           if (schoolInfo.length === 0) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'School not found' })); }
           const currentPlan = schoolInfo[0].plan;
           if (requested_plan === currentPlan) {
             res.statusCode = 400; return res.end(JSON.stringify({ error: 'Already on this plan' }));
           }
           const result = await dbQuery(
             `INSERT INTO school_subscriptions (school_id, current_plan, requested_plan, billing_cycle, payment_receipt_url, payment_receipt_filename, sender_name, transfer_reference, bank_name, status, created_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', NOW())
              RETURNING *`,
             [me.school_id, currentPlan, requested_plan, billing_cycle || 'monthly', payment_receipt_url || null, payment_receipt_filename || null, sender_name || null, transfer_reference || null, bank_name || null]
           );
           return res.end(JSON.stringify({ success: true, subscription: result[0] }));
         } catch (error) {
           console.error('[school-subscription-request] error:', error);
           res.statusCode = 500;
           return res.end(JSON.stringify({ error: error.message }));
         }
       }

       // ── GET /api/school-subscription-requests — List all school subscription requests (founder) ──
       if (req.url === '/api/school-subscription-requests' && req.method === 'GET') {
         res.setHeader('Content-Type', 'application/json');
         const founder = isFounderUser(req);
         if (!founder) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
         try {
           const rows = await dbQuery(`
             SELECT ss.*, s.name_ar, s.name_en, s.name AS school_name
             FROM school_subscriptions ss
             JOIN schools s ON s.id = ss.school_id
             ORDER BY ss.created_at DESC
           `);
           return res.end(JSON.stringify(rows));
         } catch (error) {
           console.error('[school-subscription-requests] GET error:', error);
           res.statusCode = 500;
           return res.end(JSON.stringify({ error: error.message }));
         }
       }

       // ── POST /api/school-subscription-requests/:id/approve — Approve school subscription ──
       if (req.url?.startsWith('/api/school-subscription-requests/') && req.url.endsWith('/approve') && req.method === 'POST') {
         res.setHeader('Content-Type', 'application/json');
         const founder = isFounderUser(req);
         if (!founder) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
         try {
           const me = getBearerUser(req);
           const requestId = req.url.split('/api/school-subscription-requests/')[1].split('/')[0];
           const body = await parseBody(req);
           const { founder_notes } = body;
           const rows = await dbQuery('SELECT * FROM school_subscriptions WHERE id = $1', [requestId]);
           if (rows.length === 0) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'Request not found' })); }
           const sub = rows[0];
           await dbQuery(
             `UPDATE school_subscriptions SET status = 'approved', founder_notes = $1, approved_at = NOW(), approved_by = $2, updated_at = NOW() WHERE id = $3`,
             [founder_notes || 'Approved by founder', me?.id || 'founder', requestId]
           );
           await dbQuery(
             `UPDATE schools SET plan = $1, subscription_status = 'active', updated_at = NOW() WHERE id = $2`,
             [sub.requested_plan, sub.school_id]
           );
           return res.end(JSON.stringify({ success: true, school_id: sub.school_id, new_plan: sub.requested_plan }));
         } catch (error) {
           console.error('[school-subscription-requests/approve] error:', error);
           res.statusCode = 500;
           return res.end(JSON.stringify({ error: error.message }));
         }
       }

       // ── POST /api/school-subscription-requests/:id/reject — Reject school subscription ──
       if (req.url?.startsWith('/api/school-subscription-requests/') && req.url.endsWith('/reject') && req.method === 'POST') {
         res.setHeader('Content-Type', 'application/json');
         const founder = isFounderUser(req);
         if (!founder) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Founder auth required' })); }
         try {
           const me = getBearerUser(req);
           const requestId = req.url.split('/api/school-subscription-requests/')[1].split('/')[0];
           const body = await parseBody(req);
           const { founder_notes } = body;
           await dbQuery(
             `UPDATE school_subscriptions SET status = 'rejected', founder_notes = $1, rejected_at = NOW(), approved_by = $2, updated_at = NOW() WHERE id = $3`,
             [founder_notes || 'Rejected by founder', me?.id || 'founder', requestId]
           );
           return res.end(JSON.stringify({ success: true }));
         } catch (error) {
           console.error('[school-subscription-requests/reject] error:', error);
           res.statusCode = 500;
           return res.end(JSON.stringify({ error: error.message }));
         }
       }

       // ── GET /api/my-subscription-request — My school's subscription request ──
       if (req.url === '/api/my-subscription-request' && req.method === 'GET') {
         res.setHeader('Content-Type', 'application/json');
         try {
           const me = getBearerUser(req);
           if (!me) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Auth required' })); }
           const rows = await dbQuery('SELECT * FROM school_subscriptions WHERE school_id = $1 ORDER BY created_at DESC LIMIT 5', [me.school_id]);
           return res.end(JSON.stringify(rows));
         } catch (error) {
           console.error('[my-subscription-request] error:', error);
           res.statusCode = 500;
           return res.end(JSON.stringify({ error: error.message }));
         }
       }

       // ── GET /api/teacher-subscription-requests — List all teacher subscription requests (founder) ──
      if (req.url === '/api/teacher-subscription-requests' && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const rows = await dbQuery('SELECT * FROM teacher_subscription_requests ORDER BY created_at DESC');
          return res.end(JSON.stringify(rows));
        } catch (error) {
          console.error('[teacher-subscription-requests] GET error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── POST /api/teacher-subscription-requests/:id/approve — Approve teacher subscription with trial ──
      if (req.url?.startsWith('/api/teacher-subscription-requests/') && req.url.endsWith('/approve') && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const requestId = req.url.split('/api/teacher-subscription-requests/')[1].split('/')[0];
          const body = await parseBody(req);
          const { trial_days, founder_notes, is_trial } = body;

          const rows = await dbQuery('SELECT * FROM teacher_subscription_requests WHERE id = $1', [requestId]);
          if (rows.length === 0) {
            res.statusCode = 404;
            return res.end(JSON.stringify({ error: 'Request not found' }));
          }

          const request = rows[0];
          const trialDuration = trial_days || 30;
          const now = new Date();
          const trialEnd = new Date(now);
          trialEnd.setDate(trialEnd.getDate() + trialDuration);

          if (is_trial) {
            // Approve with free trial
            await dbQuery(
              `UPDATE teacher_subscription_requests SET status = 'trial_active', trial_start_date = $1, trial_end_date = $2, approved_at = NOW(), founder_notes = $3, updated_at = NOW() WHERE id = $4`,
              [now.toISOString(), trialEnd.toISOString(), founder_notes || `Free trial for ${trialDuration} days`, requestId]
            );
          } else {
            // Approve paid subscription
            const expiresAt = new Date(now);
            if (request.plan_type === 'yearly') expiresAt.setFullYear(expiresAt.getFullYear() + 1);
            else expiresAt.setMonth(expiresAt.getMonth() + 1);

            await dbQuery(
              `UPDATE teacher_subscription_requests SET status = 'active', approved_at = NOW(), activated_at = NOW(), expires_at = $1, founder_notes = $2, updated_at = NOW() WHERE id = $3`,
              [expiresAt.toISOString(), founder_notes || 'Paid subscription activated', requestId]
            );
          }

          return res.end(JSON.stringify({ success: true, message: is_trial ? 'Trial activated' : 'Subscription activated' }));
        } catch (error) {
          console.error('[teacher-subscription-requests] approve error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

      // ── POST /api/teacher-subscription-requests/:id/reject — Reject teacher subscription ──
      if (req.url?.startsWith('/api/teacher-subscription-requests/') && req.url.endsWith('/reject') && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        try {
          const requestId = req.url.split('/api/teacher-subscription-requests/')[1].split('/')[0];
          const body = await parseBody(req);
          const { founder_notes } = body;

          await dbQuery(
            `UPDATE teacher_subscription_requests SET status = 'rejected', founder_notes = $1, updated_at = NOW() WHERE id = $2`,
            [founder_notes || 'Rejected by founder', requestId]
          );

          return res.end(JSON.stringify({ success: true, message: 'Request rejected' }));
        } catch (error) {
          console.error('[teacher-subscription-requests] reject error:', error);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: error.message }));
        }
      }

    // ══════════════════════════════════════════════════════════════
    // الدعم Tickets — الدعم الفني (unified across all portals)
    // ══════════════════════════════════════════════════════════════

    // POST /api/support-tickets — إنشاء تذكرة دعم فني
    if (req.url === '/api/support-tickets' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = await parseBody(req);
        const bearer = getBearerUser(req);

        const subject = String(body.subject || '').trim();
        const message = String(body.message || '').trim();
        const category = String(body.category || '').trim() || null;

        if (!subject) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'عنوان التذكرة مطلوب' }));
        }
        if (!message) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'نص التذكرة مطلوب' }));
        }
        if (subject.length > 200) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'عنوان التذكرة طويل جداً' }));
        }
        if (message.length > 5000) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'نص التذكرة طويل جداً' }));
        }

        // school_id resolution order: JWT → header → body
        const schoolId =
          bearer?.school_id ||
          req.headers['x-school-id'] ||
          body.school_id ||
          null;

        const userType = String(body.user_type || bearer?.role || 'user').trim();
        const userId = String(body.user_id || bearer?.id || bearer?.user_id || '').trim() || null;
        const userName = String(body.user_name || bearer?.name || bearer?.full_name || '').trim() || null;
        const userEmail = String(body.user_email || bearer?.email || '').trim() || null;

        const rows = await dbQuery(
          `INSERT INTO support_tickets
             (school_id, user_type, user_id, user_name, user_email, subject, category, message, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new')
           RETURNING id, subject, category, message, status, created_at`,
          [schoolId, userType, userId, userName, userEmail, subject, category, message]
        );

        return res.end(JSON.stringify({ success: true, ticket: rows[0] || null }));
      } catch (e) {
        console.error('[support-tickets] POST error:', e.message);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: 'تعذر إرسال التذكرة' }));
      }
    }

    // GET /api/support-tickets/mine — تذاكر المستخدم الحالي
    if (req.url.startsWith('/api/support-tickets/mine') && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        const bearer = getBearerUser(req);
        const q = req.query || {};
        const userId = String(q.user_id || bearer?.id || bearer?.user_id || '').trim();
        const userEmail = String(q.user_email || bearer?.email || '').trim();

        // Identify the requester: by id when available, otherwise by email.
        if (!userId && !userEmail) {
          return res.end(JSON.stringify({ tickets: [] }));
        }

        const rows = await dbQuery(
          userId
            ? `SELECT id, subject, category, message, status, founder_reply, replied_at, created_at, updated_at
               FROM support_tickets
               WHERE user_id = $1
               ORDER BY created_at DESC
               LIMIT 100`
            : `SELECT id, subject, category, message, status, founder_reply, replied_at, created_at, updated_at
               FROM support_tickets
               WHERE user_email = $1
               ORDER BY created_at DESC
               LIMIT 100`,
          [userId || userEmail]
        );

        return res.end(JSON.stringify({ tickets: rows }));
      } catch (e) {
        console.error('[support-tickets] GET mine error:', e.message);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: 'تعذر تحميل التذاكر' }));
      }
    }

    // GET /api/support-tickets — كل التذاكر (founder فقط)
    if (req.url.startsWith('/api/support-tickets') && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'صلاحية غير مصرح بها' }));
        }
        const q = req.query || {};
        const params = [];
        const where = [];

        if (q.status && q.status !== 'all') {
          params.push(q.status);
          where.push(`st.status = $${params.length}`);
        }
        if (q.school_id) {
          params.push(q.school_id);
          where.push(`st.school_id = $${params.length}`);
        }
        if (q.school) {
          params.push(q.school);
          where.push(`st.school_id::text = $${params.length}`);
        }

        const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
        params.push(Math.min(parseInt(q.limit, 10) || 500, 1000));

        const rows = await dbQuery(
          `SELECT st.id, st.school_id, st.user_type, st.user_id, st.user_name, st.user_email,
                  st.subject, st.category, st.message, st.status, st.founder_reply,
                  st.replied_at, st.resolved_at, st.created_at, st.updated_at,
                  COALESCE(s.name_ar, s.name, s.name_en) AS school_name
           FROM support_tickets st
           LEFT JOIN schools s ON s.id::text = st.school_id
           ${whereSql}
           ORDER BY st.created_at DESC
           LIMIT $${params.length}`,
          params
        );

        // Aggregate counts for the summary header
        const stats = await dbQuery(
          `SELECT status, COUNT(*)::int AS count FROM support_tickets GROUP BY status`
        );

        return res.end(JSON.stringify({ tickets: rows, stats }));
      } catch (e) {
        console.error('[support-tickets] GET error:', e.message);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: 'تعذر تحميل التذاكر' }));
      }
    }

    // PATCH /api/support-tickets/:id — تحديث الحالة / إضافة رد (founder فقط)
    if (req.url.startsWith('/api/support-tickets/') && req.method === 'PATCH') {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (!isFounderUser(req)) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: 'صلاحية غير مصرح بها' }));
        }
        const ticketId = String(req.url.split('?')[0].replace('/api/support-tickets/', '')).trim();
        if (!/^[0-9a-fA-F-]{36}$/.test(ticketId)) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'معرّف التذكرة غير صالح' }));
        }

        const body = await parseBody(req);
        const validStatuses = ['new', 'in_progress', 'resolved'];
        const nextStatus = body.status ? String(body.status).trim() : null;
        if (nextStatus && !validStatuses.includes(nextStatus)) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'حالة غير صالحة' }));
        }
        const reply = body.founder_reply !== undefined ? String(body.founder_reply || '').trim() : null;

        const rows = await dbQuery(
          `UPDATE support_tickets
           SET status = COALESCE($1, status),
               founder_reply = COALESCE($2, founder_reply),
               replied_at = CASE WHEN $2::text IS NOT NULL THEN CURRENT_TIMESTAMP ELSE replied_at END,
               resolved_at = CASE
                 WHEN $1 = 'resolved' THEN CURRENT_TIMESTAMP
                 WHEN $1 IS NOT NULL AND $1 <> 'resolved' THEN NULL
                 ELSE resolved_at
               END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3
           RETURNING *`,
          [nextStatus, reply, ticketId]
        );

        if (!rows.length) {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: 'التذكرة غير موجودة' }));
        }
        return res.end(JSON.stringify({ success: true, ticket: rows[0] }));
      } catch (e) {
        console.error('[support-tickets] PATCH error:', e.message);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: 'تعذر تحديث التذكرة' }));
      }
    }

    // مسارات الواجهة الأمامية (مثل /dashboard) لا يغطيها هذا المعالج إطلاقًا.
    // نمرّرها إلى معالج SPA في server.js بدل إعادة خطأ 405 خاطئ.
    if (!path.startsWith('/api/') && !path.startsWith('/neon-db/')) {
      return next();
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));

    } catch (error) {
      if (error.message && error.message.includes('invalid input syntax for type uuid')) {
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: 'Not found (Invalid UUID format)' }));
      }
      console.error('API Error:', error.message);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: error.message }));
    }
  };
}

export function setupApiRoutes(server) {
  server.middlewares.use(createApiHandler());
}

// ── تطبيع school_name لمنع الخلط بين المدارس (مرة عند الإقلاع، بعد جاهزية DB) ──
setTimeout(() => {
  (async () => {
    try {
      await dbQuery(`UPDATE students SET school_name = (SELECT name FROM schools WHERE id::text = students.school_id::text) WHERE school_id IS NOT NULL AND (school_name IS NULL OR school_name = '' OR school_name <> (SELECT name FROM schools WHERE id::text = students.school_id::text))`);
      await dbQuery(`UPDATE teachers SET school_name = (SELECT name FROM schools WHERE id::text = teachers.school_id::text) WHERE school_id IS NOT NULL AND (school_name IS NULL OR school_name = '' OR school_name <> (SELECT name FROM schools WHERE id::text = teachers.school_id::text))`);
      console.log('[neon] normalized school_name for students/teachers');
    } catch (e) { console.error('[neon] normalize school_name:', e.message); }
  })();
}, 5000);

export function setupWebSocket(server) {
  const io = new SocketIOServer(server, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });

  io.on('connection', (socket) => {
    console.log('[Socket.io] New connection established:', socket.id);
    
    // حفظ الـ userId و الـ roomId من الـ handshake query
    const { userId, roomId } = socket.handshake.query;
    if (userId) socket.userId = String(userId);
    if (roomId) socket.roomId = String(roomId);

    // ── غرف اللوح التفاعلي (Whiteboard) ──
    socket.on('join-room', (rId) => {
      socket.join(rId);
      console.log(`[Socket.io] Socket ${socket.id} joined drawing room ${rId}`);
    });

    socket.on('draw-event', (data) => {
      const { roomId: rId } = data;
      if (rId) {
        socket.broadcast.to(rId).emit('draw-event', data);
      }
    });

    // ── غرف الفصول الافتراضية الذكية (Smart WebRTC Virtual Classrooms) ──
    socket.on('join-webrtc-room', (payload) => {
      let rId = payload;
      let userData = {};

      if (typeof payload === 'object' && payload !== null) {
        rId = payload.roomId;
        userData = payload;
      }

      if (!rId) return;

      socket.join(rId);
      socket.roomId = String(rId);
      if (userData.userId) socket.userId = String(userData.userId);
      if (userData.userName) socket.userName = userData.userName;
      if (userData.role) socket.role = userData.role;
      if (userData.photo) socket.photo = userData.photo;
      if (userData.micActive !== undefined) socket.micActive = Boolean(userData.micActive);
      if (userData.videoActive !== undefined) socket.videoActive = Boolean(userData.videoActive);

      // جمع قائمة المشتركين المتواجدين حالياً في الغرفة
      const roomSockets = io.sockets.adapter.rooms.get(rId);
      const existingParticipants = [];
      if (roomSockets) {
        for (const sId of roomSockets) {
          if (sId !== socket.id) {
            const client = io.sockets.sockets.get(sId);
            if (client && client.userId) {
              existingParticipants.push({
                socketId: client.id,
                userId: client.userId,
                userName: client.userName || 'مشارك',
                role: client.role || 'student',
                photo: client.photo || null,
                micActive: client.micActive !== undefined ? client.micActive : true,
                videoActive: client.videoActive !== undefined ? client.videoActive : true,
                isScreenSharing: Boolean(client.isScreenSharing),
                handRaised: Boolean(client.handRaised)
              });
            }
          }
        }
      }

      // إرسال قائمة المشتركين الحاليين للوافد الجديد فوراً
      socket.emit('room-users', { participants: existingParticipants });

      // إشعار جميع الحاضرين في الغرفة بانضمام المشترك الجديد
      socket.broadcast.to(rId).emit('user-joined', {
        socketId: socket.id,
        userId: socket.userId,
        userName: socket.userName || userData.userName || 'مشارك',
        role: socket.role || userData.role || 'student',
        photo: socket.photo || userData.photo || null,
        micActive: socket.micActive !== undefined ? socket.micActive : true,
        videoActive: socket.videoActive !== undefined ? socket.videoActive : true
      });

      console.log(`[Socket.io WebRTC] Socket ${socket.id} (User: ${socket.userId}, Role: ${socket.role}) joined room: ${rId}. Total peers: ${roomSockets ? roomSockets.size : 1}`);
    });

    // تبادل إشارات WebRTC (Offer, Answer, ICE Candidates)
    socket.on('signal', (data) => {
      const { roomId: rId, targetUserId, targetSocketId } = data;
      const targetRoom = rId || socket.roomId;
      if (!targetRoom) return;

      if (targetSocketId) {
        const client = io.sockets.sockets.get(targetSocketId);
        if (client) {
          client.emit('signal', { ...data, senderSocketId: socket.id });
          return;
        }
      }

      if (targetUserId) {
        const roomSockets = io.sockets.adapter.rooms.get(targetRoom);
        if (roomSockets) {
          for (const sId of roomSockets) {
            const client = io.sockets.sockets.get(sId);
            if (client && String(client.userId) === String(targetUserId)) {
              client.emit('signal', { ...data, senderSocketId: socket.id });
            }
          }
        }
      } else {
        // بث الإشارة للجميع ما عدا المرسل
        socket.broadcast.to(targetRoom).emit('signal', { ...data, senderSocketId: socket.id });
      }
    });

    // مزامنة حالة الوسائط (كتم الصوت، إيقاف الكاميرا، مشاركة الشاشة، رفع اليد)
    socket.on('media-toggle', (data) => {
      const { roomId: rId, type, status } = data;
      const targetRoom = rId || socket.roomId;
      if (type === 'audio') socket.micActive = status;
      if (type === 'video') socket.videoActive = status;
      if (type === 'screen') socket.isScreenSharing = status;
      if (type === 'hand') socket.handRaised = status;

      if (targetRoom) {
        socket.broadcast.to(targetRoom).emit('user-media-toggled', {
          userId: socket.userId,
          socketId: socket.id,
          type,
          status
        });
      }
    });

    // مزامنة حالة التحدث (Active Speaker Voice Activity Indicator)
    socket.on('speaking-state', (data) => {
      const { roomId: rId, isSpeaking } = data;
      const targetRoom = rId || socket.roomId;
      if (targetRoom) {
        socket.broadcast.to(targetRoom).emit('user-speaking-state', {
          userId: socket.userId,
          isSpeaking
        });
      }
    });

    // إنهاء الحصة لجميع الطلاب والمعلمين من قِبل المعلم
    socket.on('end-class-for-all', (data) => {
      const { roomId: rId } = data || {};
      const targetRoom = rId || socket.roomId;
      if (targetRoom) {
        io.to(targetRoom).emit('class-ended-by-teacher', {
          teacherId: socket.userId,
          teacherName: socket.userName
        });
      }
    });

    // عند انقطاع الاتصال أو خروج المشترك
    socket.on('disconnect', async () => {
      console.log(`[Socket.io WebRTC] Disconnected: ${socket.id} (User: ${socket.userId})`);

      if (socket.roomId) {
        // إشعار كافة الأقران فوراً لمسح تيار الفيديو وإغلاق اتصال الـ RTCPeerConnection
        socket.broadcast.to(socket.roomId).emit('user-left', {
          socketId: socket.id,
          userId: socket.userId
        });
      }

      if (socket.userId && socket.roomId && sql) {
        try {
          await sql`
            UPDATE session_participants 
            SET left_at = NOW() 
            WHERE user_id = ${socket.userId} AND session_id = ${socket.roomId} AND left_at IS NULL
          `;
          console.log(`[Socket.io] Marked user ${socket.userId} as left in room ${socket.roomId}`);
        } catch (err) {
          console.error('[Socket.io] Error updating left_at on disconnect:', err.message);
        }
      }
    });
  });
}


// ── Webhook Handlers ──

async function parseRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

async function handleManualRenew(req, res) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: 'Unauthorized' }));
  }
  const token = authHeader.split(' ')[1];
  let user;
  try { user = jwt.verify(token, JWT_SECRET); } catch { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Invalid token' })); }
  
  const rawBody = await parseRawBody(req);
  const { provider, provider_payment_id, billing_cycle, plan } = JSON.parse(rawBody || '{}');
  
  const schoolId = user.school_id || user.id;
  if (!schoolId) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'No school_id' })); }
  
  try {
    await processSuccessfulPayment({
      provider: provider || 'manual',
      providerPaymentId: provider_payment_id || `manual_${Date.now()}`,
      schoolId,
      amount: 0,
      currency: 'USD',
      plan: plan || 'starter',
      billingCycle: billing_cycle || 'monthly',
      metadata: { manual: true, admin_id: user.id },
    });
    res.end(JSON.stringify({ success: true }));
  } catch (e) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: e.message }));
  }
}

async function processSuccessfulPayment({ provider, providerPaymentId, providerSessionId, schoolId, amount, currency, plan, billingCycle, metadata }) {
  if (!schoolId) {
    console.warn('[payment] no school_id in metadata, skipping');
    return;
  }
  
  await sql`
    INSERT INTO subscription_payments (school_id, provider, provider_payment_id, provider_session_id, amount, currency, status, billing_cycle, plan, metadata)
    VALUES (${schoolId}, ${provider}, ${providerPaymentId}, ${providerSessionId || null}, ${amount}, ${currency}, 'succeeded', ${billingCycle}, ${plan}, ${JSON.stringify(metadata)})
    ON CONFLICT (provider, provider_payment_id) DO UPDATE SET status = 'succeeded', updated_at = NOW()
  `.catch(e => console.error('[payment] insert failed:', e.message));
  
  await renewSchoolSubscription(schoolId, billingCycle);
  
  await sql`
    INSERT INTO subscription_notifications (school_id, type, channel, status, payload, sent_at)
    VALUES (${schoolId}, 'renewed', 'in_app', 'sent', ${JSON.stringify({ provider, amount, billingCycle, plan })}, NOW())
  `.catch(()=>{});
  
  console.log(`[payment] renewed school ${schoolId} for ${billingCycle} (${plan})`);
}

async function recordFailedPayment({ provider, providerPaymentId, schoolId, metadata }) {
  if (!schoolId) return;
  await sql`
    INSERT INTO subscription_payments (school_id, provider, provider_payment_id, amount, currency, status, billing_cycle, plan, metadata)
    VALUES (${schoolId}, ${provider}, ${providerPaymentId}, 0, 'USD', 'failed', 'monthly', 'starter', ${JSON.stringify(metadata)})
    ON CONFLICT (provider, provider_payment_id) DO UPDATE SET status = 'failed', updated_at = NOW()
  `.catch(()=>{});
  await sql`
    INSERT INTO subscription_notifications (school_id, type, channel, status, payload)
    VALUES (${schoolId}, 'payment_failed', 'in_app', 'sent', ${JSON.stringify({ provider, providerPaymentId })})
  `.catch(()=>{});
}

function calculateExpiryDate(startDate, billingCycle) {
  const end = new Date(startDate);
  if (billingCycle === 'yearly') end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + 1);
  return end;
}

async function renewSchoolSubscription(schoolId, billingCycle = 'monthly') {
  const rows = await sql`SELECT expires_at, subscription_status FROM schools WHERE id = ${schoolId}`.catch(()=>[]);
  if (!rows.length) return;
  
  const current = rows[0];
  const start = current.expires_at && new Date(current.expires_at) > new Date() ? new Date(current.expires_at) : new Date();
  const end = calculateExpiryDate(start, billingCycle);
  
  await sql`
    UPDATE schools 
    SET subscription_status = 'active', 
        subscription_start_date = ${start.toISOString()}, 
        expires_at = ${end.toISOString()},
        billing_cycle = ${billingCycle},
        updated_at = NOW()
    WHERE id = ${schoolId}
  `.catch(e => console.error('[renew] failed:', e.message));
}

// ── Background job: تنبيهات الانتهاء (7/3/1 يوم) ──
let notificationTimer = null;

async function checkAndSendExpiryNotifications() {
  if (!sql) return;
  try {
    const now = new Date();
    const in7d = new Date(now.getTime() + 7*24*60*60*1000);
    const in3d = new Date(now.getTime() + 3*24*60*60*1000);
    const in1d = new Date(now.getTime() + 1*24*60*60*1000);
    
    const r7 = await sql`SELECT id, name, email, director_name, expires_at FROM schools WHERE subscription_status = 'active' AND expires_at > ${now.toISOString()} AND expires_at <= ${in7d.toISOString()}`.catch(()=>[]);
    for (const s of r7) {
      await queueNotification(s.id, 'expiry_7d', { days: 7, expires_at: s.expires_at, director: s.director_name, email: s.email });
    }
    const r3 = await sql`SELECT id, name, email, director_name, expires_at FROM schools WHERE subscription_status = 'active' AND expires_at > ${now.toISOString()} AND expires_at <= ${in3d.toISOString()}`.catch(()=>[]);
    for (const s of r3) {
      await queueNotification(s.id, 'expiry_3d', { days: 3, expires_at: s.expires_at, director: s.director_name, email: s.email });
    }
    const r1 = await sql`SELECT id, name, email, director_name, expires_at FROM schools WHERE subscription_status = 'active' AND expires_at > ${now.toISOString()} AND expires_at <= ${in1d.toISOString()}`.catch(()=>[]);
    for (const s of r1) {
      await queueNotification(s.id, 'expiry_1d', { days: 1, expires_at: s.expires_at, director: s.director_name, email: s.email });
    }
    const rexp = await sql`SELECT id FROM schools WHERE subscription_status = 'active' AND expires_at < ${now.toISOString()}`.catch(()=>[]);
    for (const s of rexp) {
      await sql`UPDATE schools SET subscription_status = 'expired', updated_at = NOW() WHERE id = ${s.id}`.catch(()=>{});
      await queueNotification(s.id, 'expired', { expires_at: now.toISOString() });
    }
    console.log('[notifications] checked expiries:', { r7: r7.length, r3: r3.length, r1: r1.length, expired: rexp.length });
  } catch (e) {
    console.error('[notifications] check error:', e.message);
  }
}

async function queueNotification(schoolId, type, payload) {
  const existing = await sql`SELECT id FROM subscription_notifications WHERE school_id = ${schoolId} AND type = ${type} AND created_at > NOW() - INTERVAL '24 hours'`.catch(()=>[]);
  if (existing.length) return;
  
  await sql`
    INSERT INTO subscription_notifications (school_id, type, channel, status, payload)
    VALUES (${schoolId}, ${type}, 'in_app', 'pending', ${JSON.stringify(payload)})
  `.catch(()=>{});
}

notificationTimer = setInterval(checkAndSendExpiryNotifications, 6 * 60 * 60 * 1000);
setTimeout(checkAndSendExpiryNotifications, 5000);

