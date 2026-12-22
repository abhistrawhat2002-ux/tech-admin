CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  spec   text;
  type_name text;
  labels text[];
  label_list text;
BEGIN
  FOREACH spec IN ARRAY ARRAY[
    'course_type=long-term|short-term',
    'course_status=active|upcoming|full',
    'student_status=Active|Inactive|Pending',
    'gender_type=male|female|other',
    'teacher_status=Active|On Leave',
    'payment_status=Paid|Pending|Partial|Overdue',
    'certificate_status=Issued|Pending|Rejected|Processing|Requested',
    'certificate_type=Completion|Proficiency|Module',
    'transaction_type=income|expense',
    'qualification_type=B.Tech|M.Tech|MCA|M.Sc|PhD|Others',
    'specialization_type=Java|Python|Web Development|Database|Networking|MS-Office',
    'experience_range=0-1|1-3|3-5|5-10|10+',
    'eligibility_type=10th|12th|graduate|any'
  ] LOOP
    type_name := split_part(spec, '=', 1);
    labels   := string_to_array(split_part(spec, '=', 2), '|');

    IF EXISTS (
      SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE t.typname = type_name
         AND n.nspname = 'public'
    ) THEN
      CONTINUE;
    END IF;

    SELECT string_agg(quote_literal(v.val), ', ')
      INTO label_list
      FROM unnest(labels) AS v(val);

    EXECUTE format('CREATE TYPE public.%I AS ENUM (%s)', type_name, label_list);
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE t.typname = 'payment_status' AND n.nspname = 'public'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE t.typname = 'payment_status'
       AND n.nspname = 'public'
       AND e.enumlabel = 'Rejected'
  ) THEN
    ALTER TYPE public.payment_status ADD VALUE 'Rejected';
  END IF;
END $$;

-- Campuses shared by the student, payment, finance, and analytics screens.
-- Seed IDs are stable; generated IDs remain text to match all branch references.
CREATE TABLE IF NOT EXISTS branches (
  id          TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  name        TEXT UNIQUE NOT NULL,
  tag         TEXT,
  address     TEXT NOT NULL DEFAULT '',
  city        TEXT NOT NULL DEFAULT '',
  note        TEXT,
  is_primary  BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE public.branches IS
  'Deployment-specific campuses referenced by students, teachers, payments and transactions. The schema inserts no sample campuses.';

-- Which branch is the main one, at most one. The dashboard labels the head
-- office, and a second "primary" made that label depend on row order.
CREATE UNIQUE INDEX IF NOT EXISTS idx_branches_single_primary
  ON branches (is_primary) WHERE is_primary;

-- Branch identifiers are text in the deployed database. Normalize older UUID
-- versions before creating foreign keys so existing branch IDs stay intact.
DO $$
DECLARE
  constraint_row record;
  v_table_name text;
BEGIN
  FOR constraint_row IN
    SELECT conrelid::regclass AS relation_name, conname
      FROM pg_constraint
     WHERE contype = 'f'
       AND confrelid = 'public.branches'::regclass
  LOOP
    EXECUTE format(
      'ALTER TABLE %s DROP CONSTRAINT %I',
      constraint_row.relation_name,
      constraint_row.conname
    );
  END LOOP;

  ALTER TABLE public.branches
    ALTER COLUMN id TYPE text USING id::text,
    ALTER COLUMN id SET DEFAULT uuid_generate_v4()::text;

  FOREACH v_table_name IN ARRAY ARRAY[
    'students', 'teachers', 'payments', 'transactions', 'student_legacy'
  ] LOOP
    IF to_regclass(format('public.%I', v_table_name)) IS NOT NULL
       AND EXISTS (
         SELECT 1
           FROM information_schema.columns AS c
          WHERE c.table_schema = 'public'
            AND c.table_name = v_table_name
            AND c.column_name = 'branch_id'
       ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN branch_id TYPE text USING branch_id::text',
        v_table_name
      );
    END IF;
  END LOOP;
END;
$$;

-- Temporary staging table for rows imported from the legacy CSV.
-- Successfully converted rows are deleted by the student-import migration trigger.
-- Keep this after branches because branch_id references that table.
CREATE TABLE IF NOT EXISTS student_legacy (
  id                      BIGSERIAL PRIMARY KEY,
  original_id             TEXT,
  first_name              TEXT,
  sur_name                TEXT,
  father_name             TEXT,
  branch_id               TEXT REFERENCES branches(id) ON DELETE SET NULL,
  mobile_no               TEXT,
  long_course             TEXT,
  short_course            TEXT,
  enrollment_time         TIMESTAMPTZ,
  raw_branch_s            TEXT,
  raw_long_s              TEXT,
  raw_short_s             TEXT,
  created_at              TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE public.student_legacy IS
  'Temporary CSV staging for legacy student conversion. Rows are removed after successful conversion.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_legacy_original_id
  ON student_legacy (original_id);

CREATE TABLE IF NOT EXISTS courses (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug                  TEXT UNIQUE NOT NULL,
  name                  TEXT NOT NULL,
  short_name            TEXT NOT NULL,
  duration              TEXT NOT NULL,
  type                  course_type NOT NULL,
  description           TEXT NOT NULL,
  full_description      TEXT NOT NULL,
  topics                TEXT[] DEFAULT '{}',
  fees                  TEXT NOT NULL,

  fee_numeric           INTEGER NOT NULL DEFAULT 0,
  eligibility           TEXT NOT NULL,
  certification         TEXT NOT NULL,
  certifications        TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  certification_body    TEXT NOT NULL,
  popular               BOOLEAN DEFAULT FALSE,
  highlights            TEXT[] DEFAULT '{}',
  career_opportunities  TEXT[] DEFAULT '{}',
  tools                 TEXT[] DEFAULT '{}',
  schedule              TEXT NOT NULL,
  batch_size            TEXT NOT NULL,
  rating                DECIMAL(2,1) DEFAULT 0,
  completion_rate       INTEGER DEFAULT 0,
  next_batch            TEXT,
  status                course_status DEFAULT 'active',
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS certifications TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

ALTER TABLE courses
  ALTER COLUMN certifications SET DEFAULT '{}'::TEXT[];

UPDATE courses
SET certification = name,
    certifications = ARRAY[name]
WHERE certifications IS NULL
   OR cardinality(certifications) = 0
   OR (
     certifications = ARRAY['Course Completion Certificate']::TEXT[]
     AND certification = 'Course Completion Certificate'
   );

UPDATE courses
SET certifications = ARRAY[certification]
WHERE certifications = ARRAY['Course Completion Certificate']::TEXT[]
  AND certification <> 'Course Completion Certificate';

CREATE TABLE IF NOT EXISTS students (
  id                      TEXT PRIMARY KEY,
  user_id                 UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name               TEXT NOT NULL,
  email                   TEXT,
  phone                   TEXT NOT NULL,
  date_of_birth           DATE,
  gender                  gender_type,
  address                 TEXT,
  course_slug             TEXT REFERENCES courses(slug) ON DELETE SET NULL,
  enrollment_date         DATE DEFAULT CURRENT_DATE,
  batch_time              TEXT,
  status                  student_status DEFAULT 'Active',
  father_name             TEXT,
  father_phone            TEXT,
  mother_name             TEXT,
  profile_photo           TEXT,
  present_status          TEXT,
  full_name_as_signature  TEXT,
  branch_id                 TEXT REFERENCES branches(id) ON DELETE SET NULL,
  is_legacy_import        BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_original_id      TEXT,
  legacy_course_label     TEXT,
  legacy_branch_label     TEXT,
  legacy_enrollment_time  TIMESTAMPTZ,
  created_at              TIMESTAMPTZ DEFAULT NOW(),
  updated_at              TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE students ALTER COLUMN email DROP NOT NULL;
ALTER TABLE students ALTER COLUMN status DROP NOT NULL;
ALTER TABLE students ADD COLUMN IF NOT EXISTS is_legacy_import BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE students
  ADD COLUMN IF NOT EXISTS legacy_original_id TEXT,
  ADD COLUMN IF NOT EXISTS legacy_course_label TEXT,
  ADD COLUMN IF NOT EXISTS legacy_branch_label TEXT,
  ADD COLUMN IF NOT EXISTS legacy_enrollment_time TIMESTAMPTZ;
ALTER TABLE students DROP COLUMN IF EXISTS is_special;

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_legacy_original_id
  ON students (legacy_original_id)
  WHERE legacy_original_id IS NOT NULL;

-- Migrate linked student accounts once: Auth uses E.164 phone identifiers,
-- while the student table keeps the local 10-digit number used by the portal.
WITH raw_student_numbers AS (
  SELECT user_id, regexp_replace(phone, '[^0-9]', '', 'g') AS digits
    FROM students
   WHERE user_id IS NOT NULL
), normalized_student_numbers AS (
  SELECT user_id,
         CASE WHEN digits ~ '^91[0-9]{10}$' THEN right(digits, 10) ELSE digits END AS national_number
    FROM raw_student_numbers
), unique_student_numbers AS (
  SELECT user_id,
         national_number,
         count(*) OVER (PARTITION BY national_number) AS student_count
    FROM normalized_student_numbers
   WHERE national_number ~ '^[0-9]{10}$'
)
UPDATE auth.users AS auth_user
   SET phone = '+91' || student_number.national_number,
       phone_confirmed_at = COALESCE(auth_user.phone_confirmed_at, NOW()),
       encrypted_password = crypt(student_number.national_number, gen_salt('bf')),
       raw_user_meta_data = COALESCE(auth_user.raw_user_meta_data, '{}'::jsonb)
         || jsonb_build_object('phone', student_number.national_number),
       raw_app_meta_data = COALESCE(auth_user.raw_app_meta_data, '{}'::jsonb)
         || jsonb_build_object('tngc_phone_password_migrated', true),
       updated_at = NOW()
  FROM unique_student_numbers AS student_number
 WHERE auth_user.id = student_number.user_id
   AND student_number.student_count = 1
   AND COALESCE(auth_user.raw_app_meta_data ->> 'tngc_phone_password_migrated', 'false') <> 'true'
   AND NOT EXISTS (
     SELECT 1
       FROM auth.users AS other_user
      WHERE other_user.id <> auth_user.id
        AND regexp_replace(COALESCE(other_user.phone, ''), '[^0-9]', '', 'g')
            IN (student_number.national_number, '91' || student_number.national_number)
   );

CREATE TABLE IF NOT EXISTS teachers (
  id             TEXT PRIMARY KEY,
  user_id        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name      TEXT NOT NULL,
  email          TEXT NOT NULL,
  phone          TEXT NOT NULL,
  role           TEXT NOT NULL,
  subjects       TEXT[] DEFAULT '{}',
  experience     INTEGER DEFAULT 0,
  qualification  qualification_type,
  specialization specialization_type,
  salary         NUMERIC(10,2),
  status         teacher_status DEFAULT 'Active',
  profile_photo  TEXT,
  branch_id      TEXT REFERENCES branches(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE teachers ALTER COLUMN email DROP NOT NULL;
ALTER TABLE teachers ALTER COLUMN qualification TYPE TEXT USING qualification::text;
ALTER TABLE teachers ALTER COLUMN specialization TYPE TEXT USING specialization::text;

CREATE TABLE IF NOT EXISTS admins (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id        UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name      TEXT NOT NULL,
  email          TEXT NOT NULL,
  phone          TEXT,
  role           TEXT DEFAULT 'Administrator',
  bio            TEXT,
  profile_photo  TEXT,
  admin_code     TEXT,
  status         TEXT DEFAULT 'Active',
  notify_email   BOOLEAN DEFAULT TRUE,
  notify_sms     BOOLEAN DEFAULT FALSE,
  notify_whatsapp BOOLEAN DEFAULT FALSE,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.admins a WHERE a.user_id = auth.uid()
     );
$$;

COMMENT ON FUNCTION public.is_admin() IS
  'True when the caller is authenticated and has a row in admins. SECURITY DEFINER so the lookup bypasses RLS and does not recurse.';

CREATE TABLE IF NOT EXISTS fees (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id      TEXT REFERENCES students(id) ON DELETE CASCADE,
  course_slug     TEXT REFERENCES courses(slug) ON DELETE SET NULL,
  original_fee    NUMERIC(10,2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  total_fee       NUMERIC(10,2) NOT NULL,
  paid_amount     NUMERIC(10,2) DEFAULT 0,
  pending_amount  NUMERIC(10,2) DEFAULT 0,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE fees
  ADD COLUMN IF NOT EXISTS original_fee NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0;
UPDATE fees SET original_fee = total_fee WHERE original_fee IS NULL;
ALTER TABLE fees ALTER COLUMN original_fee SET NOT NULL;
ALTER TABLE fees ALTER COLUMN original_fee SET DEFAULT 0;

CREATE TABLE IF NOT EXISTS fee_installments (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  statement_serial BIGINT GENERATED BY DEFAULT AS IDENTITY,
  fee_id      UUID REFERENCES fees(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,
  amount      NUMERIC(10,2) NOT NULL,
  due_date    DATE NOT NULL,
  paid_date   DATE,
  status      TEXT DEFAULT 'Pending' CHECK (status IN ('Paid', 'Pending')),

  installment_no integer,

  verified_at   timestamptz,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE fee_installments DROP CONSTRAINT IF EXISTS fee_installments_status_check;
ALTER TABLE fee_installments ADD CONSTRAINT fee_installments_status_check
  CHECK (status IN ('Paid', 'Pending', 'Partial'));

CREATE TABLE IF NOT EXISTS payments (
  id            TEXT PRIMARY KEY,
  receipt_serial BIGINT GENERATED BY DEFAULT AS IDENTITY,
  student_id    TEXT REFERENCES students(id) ON DELETE CASCADE,
  student_name  TEXT NOT NULL,
  course_slug   TEXT REFERENCES courses(slug) ON DELETE SET NULL,
  amount        NUMERIC(10,2) NOT NULL,
  payment_date  DATE NOT NULL,
  method        TEXT NOT NULL,
  status        payment_status DEFAULT 'Paid',
  receipt_no    TEXT,
  description   TEXT,

  installment_id uuid REFERENCES fee_installments(id) ON DELETE SET NULL,

  -- Which campus took the money. Nullable because an opening payment is written
  -- by record_fee_payment(), which reads the student rather than a form, and a
  -- student may not have a branch yet.
  branch_id   TEXT REFERENCES branches(id) ON DELETE SET NULL,

  verified_at  timestamptz,
  verified_by  text,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS certificates (
  id             TEXT PRIMARY KEY,
  student_id     TEXT REFERENCES students(id) ON DELETE CASCADE,
  student_name   TEXT NOT NULL,
  course_slug    TEXT REFERENCES courses(slug) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  type           certificate_type NOT NULL,
  issued_date    DATE,
  credential_id  TEXT,
  guardian_name  TEXT,
  course_start_date DATE,
  course_end_date DATE,
  division       TEXT,
  issued_by      TEXT,
  status         certificate_status DEFAULT 'Pending',
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS guardian_name TEXT,
  ADD COLUMN IF NOT EXISTS course_start_date DATE,
  ADD COLUMN IF NOT EXISTS course_end_date DATE,
  ADD COLUMN IF NOT EXISTS division TEXT,
  ADD COLUMN IF NOT EXISTS printable_snapshot TEXT;

CREATE TABLE IF NOT EXISTS transactions (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  date         DATE NOT NULL,
  description  TEXT NOT NULL,
  category     TEXT NOT NULL,
  amount       NUMERIC(10,2) NOT NULL,
  type         transaction_type NOT NULL,
  branch_id    TEXT REFERENCES branches(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS teacher_id TEXT REFERENCES teachers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_teacher_salary_interval
  ON transactions (teacher_id, created_at DESC)
  WHERE type = 'expense' AND category = 'Salary' AND teacher_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.enforce_teacher_salary_interval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  teacher_name TEXT;
  legacy_description_prefix TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.type = 'expense'
       AND OLD.category = 'Salary'
       AND (
         OLD.teacher_id IS NOT NULL
         OR LEFT(OLD.description, LENGTH('Teacher salary - ')) = 'Teacher salary - '
       )
       AND (
         NEW.teacher_id IS DISTINCT FROM OLD.teacher_id
         OR NEW.type IS DISTINCT FROM OLD.type
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.date IS DISTINCT FROM OLD.date
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
       )
    THEN
      RAISE EXCEPTION 'Teacher salary payments must remain linked to their teacher.';
    END IF;
  END IF;

  IF NEW.type <> 'expense' OR NEW.category <> 'Salary' OR NEW.teacher_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.created_at := NOW();
    NEW.date := (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE;
  END IF;

  SELECT full_name
    INTO teacher_name
    FROM public.teachers
   WHERE id = NEW.teacher_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Teacher record was not found for this salary payment.';
  END IF;

  legacy_description_prefix := 'Teacher salary - ' || teacher_name || ' - ';

  IF EXISTS (
    SELECT 1
      FROM public.transactions AS existing
     WHERE existing.id IS DISTINCT FROM NEW.id
       AND existing.type = 'expense'
       AND existing.category = 'Salary'
       AND existing.created_at >= NOW() - INTERVAL '20 days'
       AND (
         existing.teacher_id = NEW.teacher_id
         OR (
           existing.teacher_id IS NULL
           AND LEFT(existing.description, LENGTH(legacy_description_prefix)) = legacy_description_prefix
         )
       )
  ) THEN
    RAISE EXCEPTION 'A recent salary payment is already recorded for this teacher.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS transactions_enforce_teacher_salary_interval ON public.transactions;
CREATE TRIGGER transactions_enforce_teacher_salary_interval
  BEFORE INSERT OR UPDATE OF teacher_id, category, type, description, date, created_at ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_teacher_salary_interval();

CREATE OR REPLACE FUNCTION public.prevent_teacher_salary_payment_deletion()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.type = 'expense'
     AND OLD.category = 'Salary'
     AND (
       OLD.teacher_id IS NOT NULL
       OR LEFT(OLD.description, LENGTH('Teacher salary - ')) = 'Teacher salary - '
     )
  THEN
    RAISE EXCEPTION 'Teacher salary payment records cannot be deleted.';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS transactions_prevent_teacher_salary_payment_deletion ON public.transactions;
CREATE TRIGGER transactions_prevent_teacher_salary_payment_deletion
  BEFORE DELETE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_teacher_salary_payment_deletion();

-- Retire the unused public faculty table without deleting existing records.
DO $$
DECLARE
  policy_name text;
BEGIN
  IF to_regclass('public.faculty') IS NOT NULL THEN
    FOR policy_name IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'faculty'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.faculty', policy_name);
    END LOOP;
    EXECUTE 'REVOKE ALL ON TABLE public.faculty FROM anon, authenticated, service_role';
  END IF;
END $$;

ALTER TABLE students ADD COLUMN IF NOT EXISTS present_status         TEXT;
ALTER TABLE students ADD COLUMN IF NOT EXISTS full_name_as_signature TEXT;
ALTER TABLE students ALTER COLUMN father_phone DROP NOT NULL;
ALTER TABLE students DROP COLUMN IF EXISTS alternate_phone;

-- branch_id was added to these tables after they were first created, and the
-- screens that read it (student directory, installments, finance breakdown,
-- analytics) were written against it. A database created before this block has
-- no such column, so every one of those queries failed outright rather than
-- returning nothing — hence the backfill here as well as in the CREATE TABLE
-- statements above.
ALTER TABLE students     ADD COLUMN IF NOT EXISTS branch_id text REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE teachers     ADD COLUMN IF NOT EXISTS branch_id text REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE payments     ADD COLUMN IF NOT EXISTS branch_id text REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS branch_id text REFERENCES branches(id) ON DELETE SET NULL;

DO $$
DECLARE
  v_table_name text;
  constraint_name text;
BEGIN
  FOREACH v_table_name IN ARRAY ARRAY[
    'students', 'teachers', 'payments', 'transactions', 'student_legacy'
  ] LOOP
    constraint_name := v_table_name || '_branch_id_fkey';
    IF NOT EXISTS (
      SELECT 1
        FROM pg_constraint
       WHERE conrelid = format('public.%I', v_table_name)::regclass
         AND conname = constraint_name
    ) THEN
      EXECUTE format(
        'UPDATE public.%I AS student_row SET branch_id = NULL
          WHERE branch_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM public.branches AS branch WHERE branch.id = student_row.branch_id)',
        v_table_name
      );
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I
           FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON DELETE SET NULL',
        v_table_name,
        constraint_name
      );
    END IF;
  END LOOP;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_students_course       ON students(course_slug);
CREATE INDEX IF NOT EXISTS idx_students_status       ON students(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_phone_unique
  ON students (
    (CASE
      WHEN regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') ~ '^91[0-9]{10}$'
        THEN right(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10)
      ELSE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')
    END)
  )
  WHERE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') ~ '^([0-9]{10}|91[0-9]{10})$';
CREATE INDEX IF NOT EXISTS idx_students_name_trgm    ON students USING GIN (full_name gin_trgm_ops);
DROP INDEX IF EXISTS public.idx_students_father_name_trgm;
DROP INDEX IF EXISTS public.idx_students_email_trgm;
DROP INDEX IF EXISTS public.idx_students_phone_trgm;
DROP INDEX IF EXISTS public.idx_students_id_trgm;
CREATE INDEX IF NOT EXISTS idx_students_directory_created
  ON students (created_at DESC)
  WHERE is_legacy_import = false AND status <> 'Inactive';

CREATE INDEX IF NOT EXISTS idx_students_user_id      ON students(user_id);

-- Separate table for old/alumni students. These are reference-only records:
-- no fee or certificate records. They can have a linked login for viewing
-- their own profile, but are never merged with regular students.
CREATE SEQUENCE IF NOT EXISTS public.old_student_code_seq AS bigint START 1;

CREATE TABLE IF NOT EXISTS old_students (
  id             TEXT PRIMARY KEY DEFAULT 'OLD-' || EXTRACT(YEAR FROM CURRENT_DATE)::text || '-' || LPAD(nextval('public.old_student_code_seq')::text, 4, '0'),
  full_name      TEXT NOT NULL,
  phone          TEXT NOT NULL,
  father_name    TEXT,
  father_phone   TEXT,
  course_slug    TEXT REFERENCES courses(slug) ON DELETE SET NULL,
  enrollment_date DATE,
  start_date     DATE,
  end_date       DATE,
  certificate_issued_date DATE,
  status         student_status DEFAULT 'Pending',
  user_id        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

-- Add father_phone column for existing databases that created the table before this column existed
ALTER TABLE old_students
  ADD COLUMN IF NOT EXISTS father_phone TEXT;

ALTER TABLE old_students
  ADD COLUMN IF NOT EXISTS start_date DATE,
  ADD COLUMN IF NOT EXISTS end_date DATE,
  ADD COLUMN IF NOT EXISTS certificate_issued_date DATE;

ALTER TABLE old_students
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_old_students_phone_unique
  ON old_students (
    (CASE
      WHEN regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') ~ '^91[0-9]{10}$'
        THEN right(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10)
      ELSE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')
    END)
  )
  WHERE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') ~ '^([0-9]{10}|91[0-9]{10})$';

CREATE INDEX IF NOT EXISTS idx_old_students_status       ON old_students(status);
CREATE INDEX IF NOT EXISTS idx_old_students_created      ON old_students (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_old_students_name_trgm    ON old_students USING GIN (full_name gin_trgm_ops);
CREATE UNIQUE INDEX IF NOT EXISTS idx_old_students_user_id ON old_students(user_id)
  WHERE user_id IS NOT NULL;

ALTER TABLE old_students ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read old_students" ON public.old_students;
CREATE POLICY "Admins read old_students" ON public.old_students
  FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "Admins insert old_students" ON public.old_students;
CREATE POLICY "Admins insert old_students" ON public.old_students
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "Admins update old_students" ON public.old_students;
CREATE POLICY "Admins update old_students" ON public.old_students
  FOR UPDATE TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "Old students read own profile" ON public.old_students;
CREATE POLICY "Old students read own profile" ON public.old_students
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
GRANT ALL ON TABLE public.old_students TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.old_student_code_seq TO authenticated;

CREATE INDEX IF NOT EXISTS idx_admins_user_id        ON admins(user_id);
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.admins
    WHERE user_id IS NOT NULL
    GROUP BY user_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Duplicate admins.user_id values exist. Resolve them before enabling unique admin profiles.';
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_user_id_unique
  ON public.admins(user_id);
CREATE INDEX IF NOT EXISTS idx_fees_student          ON fees(student_id);
CREATE INDEX IF NOT EXISTS idx_payments_student      ON payments(student_id);
CREATE INDEX IF NOT EXISTS idx_payments_date         ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_certificates_student  ON certificates(student_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date     ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_transactions_type     ON transactions(type);
DROP FUNCTION IF EXISTS public.admin_search_students(text, text, text, integer, integer, boolean);

CREATE OR REPLACE FUNCTION public.admin_search_students(
  p_term text DEFAULT '',
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0,
  p_include_metadata boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_term text := left(trim(coalesce(p_term, '')), 80);
  v_phone_term text := regexp_replace(left(trim(coalesce(p_term, '')), 80), '[^0-9]', '', 'g');
  v_total integer := 0;
  v_students jsonb;
  v_stats jsonb := '{}'::jsonb;
  v_courses jsonb := '[]'::jsonb;
BEGIN
  IF p_limit < 1 OR p_limit > 50 OR p_offset < 0 THEN
    RAISE EXCEPTION 'invalid student search pagination' USING ERRCODE = '22023';
  END IF;

  IF length(v_phone_term) = 12 AND left(v_phone_term, 2) = '91' THEN
    v_phone_term := right(v_phone_term, 10);
  END IF;

  IF v_term = '' OR char_length(v_term) >= 3 THEN
    SELECT count(*)::integer
      INTO v_total
      FROM students AS s
     WHERE s.is_legacy_import = false
       AND s.status <> 'Inactive'
       AND (
         v_term = ''
         OR s.full_name ILIKE '%' || v_term || '%'
         OR (
           length(v_phone_term) >= 3
           AND regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g')
               LIKE '%' || v_phone_term || '%'
         )
       );

    SELECT coalesce(
      jsonb_agg(to_jsonb(page_row) - 'sort_rank' - 'created_at' ORDER BY page_row.sort_rank, page_row.created_at DESC, page_row.id),
      '[]'::jsonb
    )
      INTO v_students
      FROM (
      SELECT
        s.id,
        s.full_name AS name,
        s.phone,
        s.email,
        s.enrollment_date AS "enrollmentDate",
        s.status,
        coalesce(c.short_name, c.name, s.course_slug, '') AS course,
        coalesce(b.name, '') AS branch,
        s.created_at,
        CASE
          WHEN v_term = '' THEN 0
          WHEN length(v_phone_term) >= 3
               AND regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g')
                   LIKE '%' || v_phone_term || '%' THEN 0
          WHEN lower(s.full_name) = lower(v_term) THEN 0
          WHEN s.full_name ILIKE v_term || '%' THEN 1
          WHEN s.full_name ILIKE '%' || v_term || '%' THEN 2
          ELSE 3
        END AS sort_rank
      FROM students AS s
      LEFT JOIN courses AS c ON c.slug = s.course_slug
      LEFT JOIN branches AS b ON b.id = s.branch_id
      WHERE s.is_legacy_import = false
        AND s.status <> 'Inactive'
        AND (
          v_term = ''
          OR s.full_name ILIKE '%' || v_term || '%'
          OR (
            length(v_phone_term) >= 3
            AND regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g')
                LIKE '%' || v_phone_term || '%'
          )
        )
      ORDER BY sort_rank, s.created_at DESC, s.id
      LIMIT p_limit OFFSET p_offset
      ) AS page_row;
  END IF;

  IF p_include_metadata THEN
    SELECT jsonb_build_object(
      'total', count(*) FILTER (WHERE s.status <> 'Inactive'),
      'active', count(*) FILTER (WHERE s.status = 'Active'),
      'pending', count(*) FILTER (WHERE s.status = 'Pending'),
      'deactivated', count(*) FILTER (WHERE s.status = 'Inactive')
    )
      INTO v_stats
      FROM students AS s
     WHERE s.is_legacy_import = false;

    SELECT coalesce(
      jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'short_name', c.short_name) ORDER BY c.name),
      '[]'::jsonb
    )
      INTO v_courses
      FROM courses AS c;
  END IF;

  RETURN jsonb_build_object(
    'total', v_total,
    'students', v_students,
    'stats', v_stats,
    'courses', v_courses
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_students(text, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_search_students(text, integer, integer, boolean) TO service_role;
COMMENT ON FUNCTION public.admin_search_students(text, integer, integer, boolean) IS
  'Returns name- or phone-matched, paginated students and optional directory metadata. Call only after server-side admin authorization.';

-- Branch is a filter on every list that groups by it, and there is no
-- alternative index path once the filter is applied.
CREATE INDEX IF NOT EXISTS idx_students_branch       ON students(branch_id);
CREATE INDEX IF NOT EXISTS idx_teachers_branch       ON teachers(branch_id);
CREATE INDEX IF NOT EXISTS idx_payments_branch       ON payments(branch_id);
CREATE INDEX IF NOT EXISTS idx_transactions_branch   ON transactions(branch_id);

ALTER TABLE courses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE students          ENABLE ROW LEVEL SECURITY;
ALTER TABLE teachers          ENABLE ROW LEVEL SECURITY;
ALTER TABLE admins             ENABLE ROW LEVEL SECURITY;
ALTER TABLE fees              ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_installments  ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments          ENABLE ROW LEVEL SECURITY;
ALTER TABLE certificates      ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches          ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.current_student_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id
    FROM public.students s
   WHERE s.user_id = auth.uid()
     AND s.status IS DISTINCT FROM 'Inactive'
   LIMIT 1;
$$;

COMMENT ON FUNCTION public.current_student_id() IS
  'The active student record id belonging to the caller, or NULL. Deactivated students cannot use self-service fee, payment, or certificate policies.';

ALTER FUNCTION public.is_admin()          OWNER TO postgres;
ALTER FUNCTION public.current_student_id() OWNER TO postgres;

REVOKE ALL ON FUNCTION public.is_admin()          FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_student_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin()          TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_student_id() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t text;
  target_tables text[] := ARRAY[
    'courses', 'students', 'teachers', 'admins', 'fees',
    'certificates'
  ];
BEGIN
  FOREACH t IN ARRAY target_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_set_updated_at ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      t
    );
  END LOOP;
END $$;

CREATE SEQUENCE IF NOT EXISTS public.student_code_seq AS bigint START 1;
CREATE SEQUENCE IF NOT EXISTS public.payment_code_seq AS bigint START 1;

CREATE OR REPLACE FUNCTION public.next_student_code(p_year integer)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prefix text := 'STU-' || p_year::text || '-';
  v_existing_count bigint;
  v_next bigint;
  v_code text;
BEGIN
  IF p_year IS NULL THEN
    RAISE EXCEPTION 'student ID year cannot be null' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('student_code:' || p_year::text, 0)
  );

  SELECT count(*)
    INTO v_existing_count
    FROM public.students
   WHERE id ~ ('^' || v_prefix || '[0-9]+$');

  SELECT candidates.candidate
    INTO v_next
    FROM generate_series(1::bigint, v_existing_count + 1) AS candidates(candidate)
   WHERE NOT EXISTS (
     SELECT 1
       FROM public.students AS s
     WHERE s.id = v_prefix || LPAD(
       candidates.candidate::text,
       GREATEST(3, length(candidates.candidate::text)),
       '0'
     )
   )
   ORDER BY candidates.candidate
   LIMIT 1;

  v_code := v_prefix || LPAD(v_next::text, GREATEST(3, length(v_next::text)), '0');

  RETURN v_code;
END;
$$;

ALTER TABLE public.students
  ALTER COLUMN id SET DEFAULT public.next_student_code(EXTRACT(YEAR FROM CURRENT_DATE)::integer);

CREATE OR REPLACE FUNCTION public.next_payment_code(p_year integer)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text;
BEGIN
  LOOP
    v_code := 'PAY-' || p_year::text || '-' ||
      LPAD(nextval('public.payment_code_seq')::text, 4, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.payments WHERE id = v_code
    );
  END LOOP;

  RETURN v_code;
END;
$$;

COMMENT ON FUNCTION public.next_student_code(integer) IS
  'Allocates the lowest unused student ID for the given year, reusing deleted IDs and serializing concurrent registrations.';
COMMENT ON FUNCTION public.next_payment_code(integer) IS
  'Payment ID allocator for the given year that skips IDs already present even if the sequence is behind.';

REVOKE ALL ON FUNCTION public.next_student_code(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.next_payment_code(integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.next_student_code(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.next_payment_code(integer) TO service_role;

GRANT USAGE, SELECT ON SEQUENCE public.student_code_seq TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.payment_code_seq TO service_role;

ALTER FUNCTION public.next_student_code(integer) OWNER TO postgres;
ALTER FUNCTION public.next_payment_code(integer) OWNER TO postgres;

DO $$
DECLARE
  v_max bigint;
BEGIN
  SELECT COALESCE(MAX(substring(id from '[0-9]+$')::bigint), 0)
    INTO v_max
    FROM public.students
   WHERE id ~ '^STU-[0-9]{4}-[0-9]+$';

  IF v_max > 0 THEN
    PERFORM setval('public.student_code_seq', v_max, true);
    RAISE NOTICE 'student_code_seq seeded to %', v_max;
  END IF;

  SELECT COALESCE(MAX(substring(id from '[0-9]+$')::bigint), 0)
    INTO v_max
    FROM public.payments
   WHERE id ~ '^PAY-[0-9]{4}-[0-9]+$';

  IF v_max > 0 THEN
    PERFORM setval('public.payment_code_seq', v_max, true);
    RAISE NOTICE 'payment_code_seq seeded to %', v_max;
  END IF;
END $$;

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_amount_non_negative;
ALTER TABLE payments ADD CONSTRAINT payments_amount_non_negative CHECK (amount >= 0);

CREATE OR REPLACE FUNCTION public.enforce_whole_rupee_payment_amount()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.amount <> trunc(NEW.amount) THEN
    RAISE EXCEPTION 'the payment amount must be a whole number of rupees' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS payments_whole_rupee_amount_check ON payments;
CREATE TRIGGER payments_whole_rupee_amount_check
  BEFORE INSERT OR UPDATE OF amount ON payments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_whole_rupee_payment_amount();

ALTER TABLE fees DROP CONSTRAINT IF EXISTS fees_amounts_non_negative;
ALTER TABLE fees ADD CONSTRAINT fees_amounts_non_negative
  CHECK (
    total_fee >= 0
    AND paid_amount >= 0
    AND pending_amount >= 0
    AND original_fee >= 0
    AND discount_amount >= 0
    AND discount_amount <= original_fee
  );

-- Drops the total/count variant, which divided a fee into equal parts on its own.
DROP FUNCTION IF EXISTS public.create_fee_schedule(uuid, numeric, integer, date);

CREATE OR REPLACE FUNCTION public.create_fee_schedule(
  p_fee_id uuid,
  p_amounts numeric[],
  p_first_due date
)
RETURNS TABLE (installment_id uuid, seq_no integer, installment_amount numeric, due_on date)
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total numeric;
  v_count integer;
  v_sum numeric := 0;
  v_i integer;
  v_amount numeric;
  v_due date;
  v_new_id uuid;
BEGIN
  IF p_fee_id IS NULL THEN
    RAISE EXCEPTION 'a fee row is required to build a schedule' USING ERRCODE = '22023';
  END IF;

  SELECT f.total_fee INTO v_total FROM fees f WHERE f.id = p_fee_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'that fee row does not exist' USING ERRCODE = '22023';
  END IF;

  -- Nothing owed means nothing to schedule, and a zero-amount installment would
  -- only ever show up as a row the student can never settle.
  IF v_total IS NULL OR v_total <= 0 THEN
    RETURN;
  END IF;

  -- With no amounts supplied the whole fee is a single line due now. That is the
  -- default a blank form means, not a split: nothing here divides the fee for
  -- the caller. Every part of a real split is a number somebody typed.
  v_count := COALESCE(array_length(p_amounts, 1), 0);

  IF v_count = 0 THEN
    p_amounts := ARRAY[v_total]::numeric[];
    v_count := 1;
  END IF;

  IF v_count > 3 THEN
    RAISE EXCEPTION 'a fee can be split into at most 3 installments' USING ERRCODE = '22023';
  END IF;

  FOREACH v_amount IN ARRAY p_amounts LOOP
    IF v_amount IS NULL OR v_amount <= 0 THEN
      RAISE EXCEPTION 'every installment amount must be greater than zero' USING ERRCODE = '22023';
    END IF;

    v_sum := v_sum + v_amount;
  END LOOP;

  IF round(v_sum, 2) <> round(v_total, 2) THEN
    RAISE EXCEPTION 'installment amounts must add up to the course fee of %', v_total
      USING ERRCODE = '22023';
  END IF;

  FOR v_i IN 1..v_count LOOP
    v_amount := p_amounts[v_i];
    v_due := (COALESCE(p_first_due, CURRENT_DATE) + ((v_i - 1) || ' months')::interval)::date;

    INSERT INTO fee_installments (fee_id, label, amount, due_date, status, installment_no)
    VALUES (p_fee_id, 'Installment ' || v_i, v_amount, v_due, 'Pending', v_i)
    RETURNING id INTO v_new_id;

    installment_id := v_new_id;
    seq_no := v_i;
    installment_amount := v_amount;
    due_on := v_due;
    RETURN NEXT;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.create_fee_schedule(uuid, numeric[], date) IS
  'Builds a fee schedule from amounts the caller chose, at most 3 of them, which must add up to the course fee. Nothing is divided for the caller: a blank amount list means one installment for the full fee. service_role only.';

REVOKE ALL ON FUNCTION public.create_fee_schedule(uuid, numeric[], date) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.add_student_fee_installment(
  p_student_id text,
  p_fee_id uuid,
  p_split_from_installment_id uuid,
  p_amount numeric,
  p_label text,
  p_due_date date
)
RETURNS TABLE (new_installment_id uuid, new_installment_label text, remaining_source_amount numeric)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fee fees%ROWTYPE;
  v_source fee_installments%ROWTYPE;
  v_paid_amount numeric;
  v_pending_amount numeric;
  v_available_amount numeric;
  v_next_no integer;
  v_label text;
BEGIN
  IF p_student_id IS NULL OR p_fee_id IS NULL OR p_split_from_installment_id IS NULL THEN
    RAISE EXCEPTION 'student, course fee, and source installment are required'
      USING ERRCODE = '22023';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR round(p_amount, 2) <> p_amount THEN
    RAISE EXCEPTION 'enter an installment amount greater than zero with at most two decimal places'
      USING ERRCODE = '22023';
  END IF;
  IF p_due_date IS NULL THEN
    RAISE EXCEPTION 'an installment due date is required'
      USING ERRCODE = '22023';
  END IF;
  IF NULLIF(btrim(p_label), '') IS NULL OR length(btrim(p_label)) > 100 THEN
    RAISE EXCEPTION 'enter an installment label of 1 to 100 characters'
      USING ERRCODE = '22023';
  END IF;

  PERFORM 1
    FROM public.students AS student
   WHERE student.id = p_student_id
     AND student.status IS DISTINCT FROM 'Inactive'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'student does not exist or is inactive'
      USING ERRCODE = '22023';
  END IF;

  SELECT fee.*
    INTO v_fee
    FROM public.fees AS fee
   WHERE fee.id = p_fee_id
     AND fee.student_id = p_student_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'course fee does not belong to this student'
      USING ERRCODE = '22023';
  END IF;

  SELECT installment.*
    INTO v_source
    FROM public.fee_installments AS installment
   WHERE installment.id = p_split_from_installment_id
     AND installment.fee_id = p_fee_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'source installment does not belong to this course fee'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(sum(payment.amount) FILTER (WHERE payment.status = 'Paid'), 0),
         COALESCE(sum(payment.amount) FILTER (WHERE payment.status = 'Pending'), 0)
    INTO v_paid_amount, v_pending_amount
    FROM public.payments AS payment
   WHERE payment.installment_id = v_source.id;

  v_available_amount := round(v_source.amount - v_paid_amount - v_pending_amount, 2);
  IF v_available_amount <= 0 OR p_amount >= v_available_amount THEN
    RAISE EXCEPTION 'split amount must be less than the source installment balance of %',
      GREATEST(v_available_amount, 0)
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(max(installment.installment_no), 0) + 1
    INTO v_next_no
    FROM public.fee_installments AS installment
   WHERE installment.fee_id = p_fee_id;

  v_label := btrim(p_label);
  UPDATE public.fee_installments
     SET amount = round(v_source.amount - p_amount, 2),
         status = CASE WHEN v_paid_amount > 0 THEN 'Partial' ELSE 'Pending' END
   WHERE id = v_source.id;

  INSERT INTO public.fee_installments (
    fee_id, label, amount, due_date, status, installment_no
  )
  VALUES (
    p_fee_id, v_label, p_amount, p_due_date, 'Pending', v_next_no
  )
  RETURNING id INTO new_installment_id;

  new_installment_label := v_label;
  remaining_source_amount := round(v_source.amount - p_amount, 2);
  RETURN NEXT;
END;
$$;

COMMENT ON FUNCTION public.add_student_fee_installment(text, uuid, uuid, numeric, text, date) IS
  'Splits an amount from one outstanding installment into a new dated line without changing the course fee total; paid and pending payment claims remain reserved. service_role only.';

REVOKE ALL ON FUNCTION public.add_student_fee_installment(text, uuid, uuid, numeric, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_student_fee_installment(text, uuid, uuid, numeric, text, date) TO service_role;
ALTER FUNCTION public.add_student_fee_installment(text, uuid, uuid, numeric, text, date) OWNER TO postgres;

DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text, text[], text, text, text, text,
  integer[], integer
);
DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text, text[], text, text, text, text,
  integer[], integer, numeric
);

DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text, text[], text, text, text, text,
  numeric[], numeric[], numeric
);

DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric[], numeric, numeric
);

DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric[], numeric, numeric, text
);

DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric, numeric
);

DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric, numeric, boolean
);
DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric, numeric, numeric
);
DROP FUNCTION IF EXISTS public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric, numeric, numeric, date
);

CREATE OR REPLACE FUNCTION public.register_student(
  p_user_id uuid,
  p_full_name text,
  p_email text,
  p_phone text,
  p_father_name text,
  p_father_phone text,
  p_course_slugs text[],
  p_present_status text,
  p_signature text,
  p_payment_method text,
  p_payment_description text,
  p_payment_amount numeric DEFAULT NULL,
  p_total_fee_override numeric DEFAULT NULL,
  p_discount_amount numeric DEFAULT 0,
  p_enrollment_date date DEFAULT CURRENT_DATE
)
RETURNS TABLE (student_id text, payment_id text, total_fee numeric)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_year integer := EXTRACT(YEAR FROM CURRENT_DATE)::integer;
  v_today date := CURRENT_DATE;
  v_phone_digits text := regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g');
  v_national_phone text;
  v_student_id text;
  v_payment_id text;
  v_receipt text;
  v_fee_row uuid;
  v_course text;
  v_course_fee numeric;
  v_discounted_fee numeric;
  v_total numeric := 0;
  v_primary_course text;
  v_row record;
BEGIN
  IF p_course_slugs IS NULL OR array_length(p_course_slugs, 1) IS NULL THEN
    RAISE EXCEPTION 'at least one course must be selected' USING ERRCODE = '22023';
  END IF;

  IF array_length(p_course_slugs, 1) <> 1 THEN
    RAISE EXCEPTION 'registration discounts apply to one course at a time'
      USING ERRCODE = '22023';
  END IF;

  IF p_total_fee_override IS NOT NULL
     AND p_total_fee_override <= 0 THEN
    RAISE EXCEPTION 'the discounted course fee must be greater than zero'
      USING ERRCODE = '22023';
  END IF;
  IF p_discount_amount IS NULL OR p_discount_amount < 0 THEN
    RAISE EXCEPTION 'the discount amount must be zero or greater'
      USING ERRCODE = '22023';
  END IF;

  IF p_signature IS NULL OR p_full_name IS NULL
     OR btrim(p_signature) = ''
     OR lower(btrim(p_signature)) <> lower(btrim(p_full_name)) THEN
    RAISE EXCEPTION 'signature does not match the enrolled name' USING ERRCODE = '22023';
  END IF;

  v_national_phone := CASE
    WHEN v_phone_digits ~ '^91[0-9]{10}$' THEN right(v_phone_digits, 10)
    ELSE v_phone_digits
  END;

  IF v_national_phone !~ '^[0-9]{10}$' THEN
    RAISE EXCEPTION 'student phone number must be a valid 10-digit number'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('register_student_phone:' || v_national_phone, 0)
  );

  IF EXISTS (
    SELECT 1
      FROM students s
     WHERE regexp_replace(COALESCE(s.phone, ''), '[^0-9]', '', 'g')
           IN (v_national_phone, '91' || v_national_phone)
  ) THEN
    RAISE EXCEPTION 'a student is already registered with this phone number'
      USING ERRCODE = '23505',
            CONSTRAINT = 'students_phone_normalized_key';
  END IF;

  v_primary_course := p_course_slugs[1];
  v_student_id := public.next_student_code(v_year);
  v_payment_id := public.next_payment_code(v_year);

  INSERT INTO students (
    id, user_id, full_name, email, phone, father_name, father_phone,
    course_slug, enrollment_date, status, present_status, full_name_as_signature
  ) VALUES (
    v_student_id, p_user_id, p_full_name, p_email, p_phone, p_father_name,
    NULLIF(p_father_phone, ''), v_primary_course, p_enrollment_date,
    'Active', p_present_status, p_signature
  );

  FOREACH v_course IN ARRAY p_course_slugs LOOP

    SELECT c.fee_numeric INTO v_course_fee
      FROM courses c
     WHERE c.slug = v_course AND c.status = 'active';
    IF NOT FOUND OR v_course_fee IS NULL OR v_course_fee <= 0 THEN
      RAISE EXCEPTION 'the selected course has no valid active fee'
        USING ERRCODE = '22023';
    END IF;
    IF round(p_discount_amount, 2) >= v_course_fee THEN
      RAISE EXCEPTION 'the discount must be less than the course fee'
        USING ERRCODE = '22023';
    END IF;

    v_discounted_fee := round(v_course_fee - round(p_discount_amount, 2), 2);
    IF p_total_fee_override IS NOT NULL
       AND p_total_fee_override <> v_discounted_fee THEN
      RAISE EXCEPTION 'the discounted course fee does not match the current course fee'
        USING ERRCODE = '22023';
    END IF;
    v_total := v_total + v_discounted_fee;

    INSERT INTO fees (
      student_id, course_slug, original_fee, discount_amount,
      total_fee, paid_amount, pending_amount
    )
    VALUES (
      v_student_id, v_course, v_course_fee, round(p_discount_amount, 2),
      v_discounted_fee, 0, v_discounted_fee
    )
    RETURNING id INTO v_fee_row;

    -- Registration always starts with one line for the full course fee.
    PERFORM * FROM public.create_fee_schedule(v_fee_row, NULL::numeric[], v_today);
  END LOOP;

  IF p_payment_amount IS NOT NULL AND p_payment_amount > 0 THEN
    IF p_payment_amount > v_total THEN
      RAISE EXCEPTION 'the opening payment cannot be more than the discounted course fee'
        USING ERRCODE = '22023';
    END IF;

    v_receipt := public.next_payment_code(v_year);

    SELECT f.id INTO v_fee_row FROM fees f
     WHERE f.student_id = v_student_id AND f.course_slug = v_primary_course
     LIMIT 1;

    -- The caller's own figure. Which schedule lines it lands on is settled by
    -- record_fee_payment, and is bookkeeping for the progress display rather than
    -- a division of what was handed over.
    FOR v_row IN
      SELECT * FROM public.record_fee_payment(
        v_fee_row, p_payment_amount, p_payment_method,
        p_payment_description, 'Pending', v_receipt
      )
    LOOP
      -- The claim may add more rows if the figure crossed onto a later schedule
      -- line; the caller only needs one payment id back.
      v_payment_id := v_row.payment_id;
      EXIT;
    END LOOP;
  END IF;

  RETURN QUERY SELECT v_student_id, v_payment_id, v_total;
END;
$$;

COMMENT ON FUNCTION public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric, numeric, numeric, date
) IS
  'Creates a student using the supplied enrollment date, a fee row with listed fee and discount snapshots, and an Installment 1 schedule at the discounted total, with an optional Pending payment claim. service_role only.';

REVOKE ALL ON FUNCTION public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric, numeric, numeric, date
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric, numeric, numeric, date
) TO service_role;

ALTER FUNCTION public.register_student(
  uuid, text, text, text, text, text, text[], text, text, text, text,
  numeric, numeric, numeric, date
) OWNER TO postgres;

DROP FUNCTION IF EXISTS public.enroll_student_in_course(uuid, text);
DROP FUNCTION IF EXISTS public.enroll_student_in_course(uuid, text, numeric);
DROP FUNCTION IF EXISTS public.enroll_student_in_course(uuid, text, numeric, numeric, text, text, text);
DROP FUNCTION IF EXISTS public.enroll_student_in_course(uuid, text, numeric, numeric[], numeric[], text, text, text);
DROP FUNCTION IF EXISTS public.enroll_student_in_course(uuid, text, numeric, numeric[], numeric, text, text, text);
DROP FUNCTION IF EXISTS public.enroll_student_in_course(text, uuid, text, numeric, numeric[], numeric, text, text, text);
DROP FUNCTION IF EXISTS public.enroll_student_in_course(text, uuid, text, numeric, numeric[], numeric, text, text, text, numeric);

CREATE OR REPLACE FUNCTION public.enroll_student_in_course(
  p_course_slug text,
  p_user_id uuid DEFAULT NULL,
  p_student_id text DEFAULT NULL,
  p_total_fee_override numeric DEFAULT NULL,
  p_installment_amounts numeric[] DEFAULT NULL,
  p_payment_amount numeric DEFAULT NULL,
  p_payment_method text DEFAULT 'upi',
  p_payment_reference text DEFAULT '',
  p_verified_by text DEFAULT '',
  p_student_claim_amount numeric DEFAULT NULL
)
RETURNS TABLE (fee_id uuid, course_slug text, total_fee numeric)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_student students%ROWTYPE;
  v_course courses%ROWTYPE;
  v_fee_id uuid;
  v_total_fee numeric;
  v_receipt_no text;
BEGIN
  SELECT * INTO v_student
    FROM students
   WHERE (p_student_id IS NOT NULL AND id = p_student_id)
      OR (p_student_id IS NULL AND user_id = p_user_id)
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no student record is linked to this account' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_course
    FROM courses
   WHERE slug = p_course_slug AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'course is not available for enrollment' USING ERRCODE = '22023';
  END IF;

  IF p_total_fee_override IS NOT NULL AND p_total_fee_override <= 0 THEN
    RAISE EXCEPTION 'custom course fee must be greater than zero' USING ERRCODE = '22023';
  END IF;

  IF p_installment_amounts IS NOT NULL
     AND array_length(p_installment_amounts, 1) > 3 THEN
    RAISE EXCEPTION 'a fee can be split into at most 3 installments' USING ERRCODE = '22023';
  END IF;

  IF p_payment_amount IS NOT NULL AND p_payment_amount <= 0 THEN
    RAISE EXCEPTION 'the amount collected must be greater than zero' USING ERRCODE = '22023';
  END IF;

  IF p_student_claim_amount IS NOT NULL AND p_student_claim_amount <= 0 THEN
    RAISE EXCEPTION 'the amount submitted must be greater than zero' USING ERRCODE = '22023';
  END IF;

  IF p_student_claim_amount IS NOT NULL
     AND (p_user_id IS NULL OR p_student_id IS NOT NULL OR p_payment_amount IS NOT NULL) THEN
    RAISE EXCEPTION 'student payment claims must be submitted by the linked student account'
      USING ERRCODE = '42501';
  END IF;

  IF p_student_claim_amount IS NOT NULL
     AND COALESCE(p_payment_method, '') NOT IN ('upi', 'cash', 'bank') THEN
    RAISE EXCEPTION 'choose a valid payment method' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM fees f
     WHERE f.student_id = v_student.id AND f.course_slug = v_course.slug
  ) THEN
    RAISE EXCEPTION 'already enrolled in this course' USING ERRCODE = '22023';
  END IF;

  v_total_fee := COALESCE(p_total_fee_override, v_course.fee_numeric);

  IF p_payment_amount IS NOT NULL AND p_payment_amount > v_total_fee THEN
    RAISE EXCEPTION 'the amount collected cannot be more than the course fee'
      USING ERRCODE = '22023';
  END IF;

  IF p_student_claim_amount IS NOT NULL AND p_student_claim_amount > v_total_fee THEN
    RAISE EXCEPTION 'the amount submitted cannot be more than the course fee'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO fees (
    student_id, course_slug, original_fee, discount_amount,
    total_fee, paid_amount, pending_amount
  )
  VALUES (v_student.id, v_course.slug, v_total_fee, 0, v_total_fee, 0, v_total_fee)
  RETURNING id INTO v_fee_id;

  PERFORM * FROM public.create_fee_schedule(v_fee_id, p_installment_amounts, CURRENT_DATE);

  IF p_payment_amount IS NOT NULL THEN
    IF COALESCE(p_payment_method, '') NOT IN ('upi', 'cash', 'bank') THEN
      RAISE EXCEPTION 'choose a valid payment method' USING ERRCODE = '22023';
    END IF;

    v_receipt_no := public.next_payment_code(EXTRACT(YEAR FROM CURRENT_DATE)::integer);

    -- One figure, recorded as settled because an admin or a verified counter is
    -- the one enrolling here, unlike a student's own claim. The amount is exactly
    -- what was handed over; record_fee_payment settles it against the oldest
    -- schedule line first so each row keeps showing honest progress.
    PERFORM * FROM public.record_fee_payment(
      v_fee_id,
      p_payment_amount,
      p_payment_method,
      p_payment_reference,
      'Paid',
      v_receipt_no,
      p_verified_by
    );
  END IF;

  IF p_student_claim_amount IS NOT NULL THEN
    PERFORM * FROM public.submit_fee_payment(
      p_user_id,
      v_fee_id,
      p_student_claim_amount,
      p_payment_method,
      p_payment_reference
    );
  END IF;

  fee_id := v_fee_id;
  course_slug := v_course.slug;
  total_fee := v_total_fee;
  RETURN NEXT;
END;
$$;

COMMENT ON FUNCTION public.enroll_student_in_course(text, uuid, text, numeric, numeric[], numeric, text, text, text, numeric) IS
  'Adds an active course with a caller-supplied schedule; optionally records an admin-verified payment or, for the linked student only, atomically submits a payment claim. service_role only.';

REVOKE ALL ON FUNCTION public.enroll_student_in_course(text, uuid, text, numeric, numeric[], numeric, text, text, text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enroll_student_in_course(text, uuid, text, numeric, numeric[], numeric, text, text, text, numeric) TO service_role;
ALTER FUNCTION public.enroll_student_in_course(text, uuid, text, numeric, numeric[], numeric, text, text, text, numeric) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.remove_student_course(
  p_student_id text,
  p_course_slug text
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_course_slug text;
  v_next_course_slug text;
BEGIN
  SELECT course_slug INTO v_current_course_slug
    FROM students
   WHERE id = p_student_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'student was not found' USING ERRCODE = '22023';
  END IF;

  PERFORM 1
    FROM fees
   WHERE student_id = p_student_id
     AND course_slug = p_course_slug
   FOR UPDATE;

  IF v_current_course_slug IS DISTINCT FROM p_course_slug
     AND NOT EXISTS (
       SELECT 1
         FROM fees
        WHERE student_id = p_student_id
          AND course_slug = p_course_slug
     ) THEN
    RAISE EXCEPTION 'student is not enrolled in this course'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM payments p
     WHERE p.student_id = p_student_id
       AND p.course_slug = p_course_slug
    UNION ALL
    SELECT 1
      FROM payments p
      JOIN fee_installments fi ON fi.id = p.installment_id
      JOIN fees f ON f.id = fi.fee_id
     WHERE f.student_id = p_student_id
       AND f.course_slug = p_course_slug
  ) THEN
    RAISE EXCEPTION 'course has payment history and cannot be removed'
      USING ERRCODE = '23503';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM certificates
     WHERE student_id = p_student_id
       AND course_slug = p_course_slug
  ) THEN
    RAISE EXCEPTION 'course has certificate records and cannot be removed'
      USING ERRCODE = '23503';
  END IF;

  DELETE FROM fees
   WHERE student_id = p_student_id
     AND course_slug = p_course_slug;

  IF v_current_course_slug = p_course_slug THEN
    SELECT course_slug INTO v_next_course_slug
      FROM fees
     WHERE student_id = p_student_id
       AND course_slug IS NOT NULL
     ORDER BY created_at
     LIMIT 1;

    UPDATE students
       SET course_slug = v_next_course_slug
     WHERE id = p_student_id;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.remove_student_course(text, text) IS
  'Removes one student course enrollment and its unpaid fee schedule atomically. Refuses if payment or certificate history exists.';

REVOKE ALL ON FUNCTION public.remove_student_course(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_student_course(text, text) TO service_role;
ALTER FUNCTION public.remove_student_course(text, text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.guard_student_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'user_id is assigned by the institute and cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'enrollment status is set by the institute and cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.course_slug IS DISTINCT FROM OLD.course_slug THEN
    RAISE EXCEPTION 'course assignment is managed by the institute and cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.guard_student_columns() IS
  'Blocks students from editing institute-managed columns on their own record. Staff and service_role bypass.';

CREATE OR REPLACE FUNCTION public.guard_fee_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.total_fee IS DISTINCT FROM OLD.total_fee THEN
    RAISE EXCEPTION 'the fee amount is set by the institute and cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.student_id IS DISTINCT FROM OLD.student_id THEN
    RAISE EXCEPTION 'a fee record cannot be transferred to another student'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.guard_fee_columns() IS
  'Blocks a student from rewriting what they owe, or moving a fee row to another student.';

DROP TRIGGER IF EXISTS trg_guard_student_columns ON students;
CREATE TRIGGER trg_guard_student_columns BEFORE UPDATE ON students
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_columns();

DROP TRIGGER IF EXISTS trg_guard_fee_columns ON fees;
CREATE TRIGGER trg_guard_fee_columns BEFORE UPDATE ON fees
  FOR EACH ROW EXECUTE FUNCTION public.guard_fee_columns();

REVOKE ALL ON FUNCTION public.guard_student_columns() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.guard_fee_columns() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.guard_student_columns() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_fee_columns()     TO authenticated, service_role;

ALTER TABLE fee_installments ADD COLUMN IF NOT EXISTS installment_no integer;
ALTER TABLE fee_installments ADD COLUMN IF NOT EXISTS verified_at   timestamptz;
ALTER TABLE fee_installments ADD COLUMN IF NOT EXISTS statement_serial bigint GENERATED BY DEFAULT AS IDENTITY;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fee_installments_statement_serial
  ON fee_installments(statement_serial);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS installment_id uuid REFERENCES fee_installments(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS verified_at   timestamptz;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS verified_by   text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS receipt_serial bigint GENERATED BY DEFAULT AS IDENTITY;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_receipt_serial
  ON payments(receipt_serial);

CREATE INDEX IF NOT EXISTS idx_installments_no   ON fee_installments(fee_id, installment_no);
CREATE INDEX IF NOT EXISTS idx_installments_student ON fee_installments(fee_id);
CREATE INDEX IF NOT EXISTS idx_payments_installment ON payments(installment_id);

UPDATE fee_installments fi
   SET installment_no = sub.n
  FROM (
    SELECT id,
           row_number() OVER (PARTITION BY fee_id ORDER BY due_date, created_at) AS n
      FROM fee_installments
  ) sub
 WHERE fi.id = sub.id
   AND fi.installment_no IS NULL;

UPDATE fee_installments
   SET label = 'Installment ' || installment_no
 WHERE installment_no IS NOT NULL
   AND label = 'Registration Fee';

UPDATE payments p
   SET receipt_no = p.id
 WHERE p.receipt_no IS NULL
   AND p.installment_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.apply_fee_delta(
  p_fee_id uuid,
  p_paid_delta numeric,
  p_pending_delta numeric
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fee fees%ROWTYPE;
BEGIN
  SELECT * INTO v_fee FROM fees WHERE id = p_fee_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'fee record % does not exist', p_fee_id USING ERRCODE = '22023';
  END IF;

  UPDATE fees
     SET paid_amount    = GREATEST(0, COALESCE(paid_amount, 0) + p_paid_delta),
         pending_amount = GREATEST(0, COALESCE(pending_amount, 0) + p_pending_delta),
         updated_at     = NOW()
   WHERE id = p_fee_id;
END;
$$;

COMMENT ON FUNCTION public.apply_fee_delta(uuid, numeric, numeric) IS
  'Applies a signed paid/pending delta to one fee row under a row lock. service_role only.';

REVOKE ALL ON FUNCTION public.apply_fee_delta(uuid, numeric, numeric) FROM PUBLIC;

-- One place that turns "this much was handed over" into ledger rows. Every
-- caller — an opening payment at registration, one collected over the counter, a
-- claim the student files themselves — arrives with a single figure and leaves
-- with that same figure on the ledger.
--
-- p_payment_date exists because the admin's Record Payment sheet has always asked
-- for a date, and the only writer that honoured it was a raw browser-side INSERT
-- that skipped the schedule and the balance entirely. The date was real but the
-- payment behind it was not, so a backdated entry showed on no installment. The
-- date is now taken here, on the same transaction that settles the fee.
--
-- It is a separate function rather than an extra argument on record_fee_payment
-- below: adding a parameter would change that function's identity, and every
-- existing named-argument caller in the app depends on the seven-argument
-- signature resolving to it.
CREATE OR REPLACE FUNCTION public.record_fee_payment_at(
  p_fee_id uuid,
  p_amount numeric,
  p_method text,
  p_description text,
  p_status text,
  p_receipt_no text,
  p_verified_by text,
  p_payment_date date
)
RETURNS TABLE (payment_id text, installment_id uuid, installment_label text, amount numeric)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fee fees%ROWTYPE;
  v_inst fee_installments%ROWTYPE;
  v_name text;
  -- Taken from the student rather than from the caller. The finance page groups
  -- revenue by branch, and a payment with no branch on it silently drops out of
  -- that breakdown — which is what used to happen to every payment written here,
  -- because the column was only ever filled in by the browser.
  v_branch text;
  v_remaining numeric;
  v_available numeric;
  v_line_paid numeric;
  v_take numeric;
  v_new_id text;
  -- The date the receipt is booked against. Today unless the admin is backdating.
  v_when date;
  -- Cast once up front: payments.status is an enum, and the caller's 'Paid' or
  -- 'Pending' is validated above before it is ever written.
  v_status payment_status;
BEGIN
  IF p_fee_id IS NULL THEN
    RAISE EXCEPTION 'a fee record is required to record a payment' USING ERRCODE = '22023';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'the amount paid must be greater than zero' USING ERRCODE = '22023';
  END IF;

  IF p_amount <> trunc(p_amount) THEN
    RAISE EXCEPTION 'the payment amount must be a whole number of rupees' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_status, '') NOT IN ('Paid', 'Pending') THEN
    RAISE EXCEPTION 'a payment can only be recorded as Pending or Paid' USING ERRCODE = '22023';
  END IF;

  v_status := p_status::payment_status;

  SELECT * INTO v_fee FROM fees WHERE id = p_fee_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'that fee record does not exist' USING ERRCODE = '22023';
  END IF;

  -- A payment cannot be dated in the future, and it cannot predate the fee it is
  -- paying. Either would put a received receipt outside the period the student was
  -- actually enrolled, and every report grouped by month would then count money
  -- that had not arrived — or count nothing at all, which is worse.
  v_when := COALESCE(p_payment_date, CURRENT_DATE);

  IF v_when > CURRENT_DATE THEN
    RAISE EXCEPTION 'a payment cannot be dated in the future' USING ERRCODE = '22023';
  END IF;

  IF v_fee.created_at IS NOT NULL AND v_when < v_fee.created_at::date THEN
    RAISE EXCEPTION 'a payment cannot predate the fee it is paying' USING ERRCODE = '22023';
  END IF;

  SELECT s.full_name, s.branch_id INTO v_name, v_branch FROM students s WHERE s.id = v_fee.student_id;

  -- What is genuinely still payable on this course: each line's own amount less
  -- what is already settled on it and less what is already claimed and waiting.
  -- Lines waiting on the institute are deliberately not counted, so a second
  -- claim can never be filed against money that has already been asked for once.
  SELECT COALESCE(SUM(
           GREATEST(
             fi.amount
             - COALESCE((SELECT SUM(p.amount) FROM payments p
                          WHERE p.installment_id = fi.id AND p.status = 'Paid'), 0)
             - COALESCE((SELECT SUM(p.amount) FROM payments p
                          WHERE p.installment_id = fi.id AND p.status = 'Pending'), 0),
             0
           )), 0)
    INTO v_available
    FROM fee_installments fi
   WHERE fi.fee_id = p_fee_id;

  IF round(p_amount, 2) > round(v_available, 2) THEN
    -- "₹0 is still payable" is true and useless. When the only thing standing in
    -- the way is a claim the institute has not looked at yet, say so: that is a
    -- review to do, not a figure to change, and mark_installment_paid() used to be
    -- the only place that explained it.
    IF v_available <= 0 AND EXISTS (
      SELECT 1
        FROM fee_installments fi
        JOIN payments p ON p.installment_id = fi.id
       WHERE fi.fee_id = p_fee_id
         AND p.status = 'Pending'
    ) THEN
      RAISE EXCEPTION 'a payment on this course is awaiting review. Approve or reject it in Payments first'
        USING ERRCODE = '22023';
    END IF;

    RAISE EXCEPTION 'the amount paid is more than the % still payable on this course', v_available
      USING ERRCODE = '22023';
  END IF;

  v_remaining := round(p_amount, 2);

  -- Oldest line first. This is bookkeeping, not a split: the caller handed over
  -- one number and that number is what lands on the ledger. The lines are only
  -- touched so each schedule row can keep showing honest progress, and because
  -- the amounts here came out of the caller's figure, not out of a division.
  FOR v_inst IN
    SELECT * FROM fee_installments
     WHERE fee_id = p_fee_id
     ORDER BY due_date, installment_no, id
     FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;

    CONTINUE WHEN EXISTS (
      SELECT 1 FROM payments p
       WHERE p.installment_id = v_inst.id AND p.status = 'Pending'
    );

    SELECT COALESCE(SUM(p.amount), 0) INTO v_line_paid
      FROM payments p
     WHERE p.installment_id = v_inst.id AND p.status = 'Paid';

    v_take := LEAST(ROUND(v_inst.amount - v_line_paid, 2), v_remaining);
    CONTINUE WHEN v_take <= 0;
    IF v_take <> trunc(v_take) THEN
      RAISE EXCEPTION 'this installment schedule has a fractional rupee balance and cannot accept whole-rupee payments'
        USING ERRCODE = '22023';
    END IF;

    v_new_id := public.next_payment_code(EXTRACT(YEAR FROM v_when)::integer);

    INSERT INTO payments (
      id, student_id, student_name, course_slug, amount, payment_date,
      method, status, description, installment_id, receipt_no, branch_id,
      verified_at, verified_by
    ) VALUES (
      v_new_id, v_fee.student_id, v_name, v_fee.course_slug,
      v_take, v_when,
      COALESCE(NULLIF(p_method, ''), 'upi'),
      v_status, NULLIF(p_description, ''), v_inst.id,
      NULLIF(p_receipt_no, ''), v_branch,
      CASE WHEN v_status = 'Paid' THEN NOW() ELSE NULL END,
      NULLIF(p_verified_by, '')
    );

    v_remaining := round(v_remaining - v_take, 2);

    IF v_status = 'Paid' THEN
      v_line_paid := round(v_line_paid + v_take, 2);

      -- Table-qualified throughout: `amount` is also this function's own OUT
      -- column, so a bare reference here would be ambiguous rather than
      -- understood.
      --
      -- `paid_date` is the earlier of the two dates when there is one already on
      -- the line, so a backdated entry completes an installment that was partly
      -- settled earlier without moving the date the first money arrived.
      UPDATE fee_installments fi
         SET status      = CASE
                             WHEN v_line_paid >= ROUND(fi.amount, 2) THEN 'Paid'
                             ELSE 'Partial'
                           END,
             paid_date   = LEAST(COALESCE(fi.paid_date, v_when), v_when),
             verified_at = NOW()
       WHERE fi.id = v_inst.id;

      PERFORM public.apply_fee_delta(p_fee_id, v_take, -v_take);
    END IF;

    payment_id := v_new_id;
    installment_id := v_inst.id;
    installment_label := v_inst.label;
    amount := v_take;
    RETURN NEXT;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.record_fee_payment_at(uuid, numeric, text, text, text, text, text, date) IS
  'Records one figure against a course fee on a given date, oldest schedule line first. The caller''s number is what lands on the ledger; lines are only attributed so schedule progress stays honest. Pending rows move no balance. service_role only.';

REVOKE ALL ON FUNCTION public.record_fee_payment_at(uuid, numeric, text, text, text, text, text, date) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.collect_all_student_fees(
  p_student_id text,
  p_method text,
  p_description text,
  p_verified_by text
)
RETURNS TABLE (payment_id text, fee_id uuid, installment_id uuid, installment_label text, amount numeric)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fee fees%ROWTYPE;
  v_available numeric;
  v_payment record;
BEGIN
  IF NULLIF(trim(COALESCE(p_student_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'a student is required to collect outstanding fees' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_method, '') NOT IN ('cash', 'upi', 'bank') THEN
    RAISE EXCEPTION 'choose a valid payment method' USING ERRCODE = '22023';
  END IF;

  FOR v_fee IN
    SELECT * FROM fees
     WHERE student_id = p_student_id
     ORDER BY created_at, id
     FOR UPDATE
  LOOP
    SELECT COALESCE(SUM(
             GREATEST(
               fi.amount
               - COALESCE((SELECT SUM(p.amount) FROM payments p
                            WHERE p.installment_id = fi.id AND p.status = 'Paid'), 0)
               - COALESCE((SELECT SUM(p.amount) FROM payments p
                            WHERE p.installment_id = fi.id AND p.status = 'Pending'), 0),
               0
             )), 0)
      INTO v_available
      FROM fee_installments fi
     WHERE fi.fee_id = v_fee.id;

    CONTINUE WHEN v_available <= 0;

    FOR v_payment IN
      SELECT * FROM public.record_fee_payment_at(
        v_fee.id,
        v_available,
        p_method,
        COALESCE(NULLIF(trim(p_description), ''), 'Full outstanding balance collected'),
        'Paid',
        NULL,
        p_verified_by,
        CURRENT_DATE
      )
    LOOP
      payment_id := v_payment.payment_id;
      fee_id := v_fee.id;
      installment_id := v_payment.installment_id;
      installment_label := v_payment.installment_label;
      amount := v_payment.amount;
      RETURN NEXT;
    END LOOP;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.collect_all_student_fees(text, text, text, text) IS
  'Collects every currently collectible balance across a student''s course fees atomically. Claims pending review are excluded; service_role only.';

REVOKE ALL ON FUNCTION public.collect_all_student_fees(text, text, text, text) FROM PUBLIC;

-- The seven-argument form every existing caller uses: today's date, no exceptions.
-- Kept as its own signature rather than a defaulted argument on the function above,
-- because adding an argument would break the named-argument calls the app already
-- makes and changing their meaning.
CREATE OR REPLACE FUNCTION public.record_fee_payment(
  p_fee_id uuid,
  p_amount numeric,
  p_method text,
  p_description text,
  p_status text,
  p_receipt_no text,
  p_verified_by text DEFAULT NULL
)
RETURNS TABLE (payment_id text, installment_id uuid, installment_label text, amount numeric)
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT * FROM public.record_fee_payment_at(
    p_fee_id, p_amount, p_method, p_description, p_status, p_receipt_no, p_verified_by, CURRENT_DATE
  );
$$;

COMMENT ON FUNCTION public.record_fee_payment(uuid, numeric, text, text, text, text, text) IS
  'Records one figure against a course fee dated today, oldest schedule line first. The caller''s number is what lands on the ledger; lines are only attributed so schedule progress stays honest. Pending rows move no balance. service_role only.';

REVOKE ALL ON FUNCTION public.record_fee_payment(uuid, numeric, text, text, text, text, text) FROM PUBLIC;

DROP FUNCTION IF EXISTS public.submit_installment_payments(uuid, uuid[], text, text);
DROP FUNCTION IF EXISTS public.submit_installment_payments(uuid, uuid[], text, text, boolean);
DROP FUNCTION IF EXISTS public.submit_installment_payments(uuid, uuid[], text, text, boolean, numeric);
DROP FUNCTION IF EXISTS public.submit_installment_payments(uuid, uuid[], text, text, boolean, jsonb);
DROP FUNCTION IF EXISTS public.submit_installment_payments(uuid, uuid[], text, text, boolean, numeric, jsonb);
DROP FUNCTION IF EXISTS public.verify_installment_payments(text[], boolean, text);
DROP FUNCTION IF EXISTS public.unmark_installment(uuid, text);

-- The student's side of a payment, and deliberately the shortest function in this
-- file: one amount, one course, one claim. Nothing about the schedule is asked of
-- the student, because deciding how their own money is divided is not their job —
-- and the schedule already says when the rest is due.
CREATE OR REPLACE FUNCTION public.submit_fee_payment(
  p_user_id uuid,
  p_fee_id uuid,
  p_amount numeric,
  p_method text,
  p_reference text
)
RETURNS TABLE (payment_id text, amount numeric, installment_label text)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_student students%ROWTYPE;
  v_fee fees%ROWTYPE;
  v_group text;
  v_row record;
BEGIN
  SELECT * INTO v_student FROM students WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no student record is linked to this account' USING ERRCODE = '22023';
  END IF;

  IF p_fee_id IS NULL THEN
    RAISE EXCEPTION 'choose a course to pay towards' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_fee FROM fees WHERE id = p_fee_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'that fee record does not exist' USING ERRCODE = '22023';
  END IF;

  IF v_fee.student_id <> v_student.id THEN
    RAISE EXCEPTION 'that fee record belongs to another student' USING ERRCODE = '42501';
  END IF;

  -- One receipt number covers the whole claim even when it lands on more than
  -- one schedule line, so the student sees one claim and not two.
  v_group := public.next_payment_code(EXTRACT(YEAR FROM CURRENT_DATE)::integer);

  FOR v_row IN
    SELECT * FROM public.record_fee_payment(
      p_fee_id,
      p_amount,
      COALESCE(NULLIF(p_method, ''), 'upi'),
      COALESCE(NULLIF(p_reference, ''), 'Claimed by student, reference not supplied'),
      'Pending',
      v_group
    )
  LOOP
    payment_id := v_row.payment_id;
    amount := v_row.amount;
    installment_label := v_row.installment_label;
    RETURN NEXT;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.submit_fee_payment(uuid, uuid, numeric, text, text) IS
  'Files a student''s claim for one amount against one course fee. The figure is entirely the student''s own and moves no balance until an admin verifies it. service_role only.';

REVOKE ALL ON FUNCTION public.submit_fee_payment(uuid, uuid, numeric, text, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.verify_installment_payments(
  p_payment_ids text[],
  p_approved boolean,
  p_verified_by text,
  p_note text DEFAULT ''
)
RETURNS TABLE (installment_id uuid, fee_id uuid, amount numeric, student_id text)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pay payments%ROWTYPE;
  v_pid text;
  v_total numeric := 0;
  v_installment_paid numeric;
  v_note text;
BEGIN
  IF p_payment_ids IS NULL OR array_length(p_payment_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'no payments were selected' USING ERRCODE = '22023';
  END IF;

  v_note := trim(COALESCE(p_note, ''));

  FOREACH v_pid IN ARRAY p_payment_ids LOOP
    SELECT * INTO v_pay FROM payments WHERE id = v_pid FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'payment % does not exist', v_pid USING ERRCODE = '22023';
    END IF;

    IF v_pay.status <> 'Pending' THEN
      RAISE EXCEPTION 'payment % has already been reviewed', v_pid USING ERRCODE = '22023';
    END IF;

    IF p_approved THEN
      UPDATE payments
         SET status      = 'Paid',
             verified_at = NOW(),
             verified_by = COALESCE(NULLIF(p_verified_by, ''), 'admin'),
             description = CASE
                             WHEN v_note = '' THEN v_pay.description
                             ELSE COALESCE(v_pay.description, '') || ' [verified: ' || v_note || ']'
                           END
       WHERE id = v_pid;

      IF v_pay.installment_id IS NOT NULL THEN
        SELECT COALESCE(SUM(p.amount), 0) INTO v_installment_paid
          FROM payments p
         WHERE p.installment_id = v_pay.installment_id AND p.status = 'Paid';

        UPDATE fee_installments fi
           SET status = CASE
                 WHEN v_installment_paid >= fi.amount THEN 'Paid'
                 ELSE 'Partial'
               END,
               paid_date = CURRENT_DATE,
               verified_at = NOW()
         WHERE fi.id = v_pay.installment_id;

        PERFORM public.apply_fee_delta(
          (SELECT fi.fee_id FROM fee_installments fi WHERE fi.id = v_pay.installment_id),
          v_pay.amount,
          -v_pay.amount
        );

        v_total := v_total + v_pay.amount;
        installment_id := v_pay.installment_id;
        fee_id := (SELECT fi.fee_id FROM fee_installments fi WHERE fi.id = v_pay.installment_id);
        amount := v_pay.amount;
        student_id := v_pay.student_id;
        RETURN NEXT;
      END IF;
    ELSE

      UPDATE payments
         SET status      = 'Rejected',
             description = COALESCE(description, '')
                           || ' [rejected'
                           || CASE WHEN v_note = '' THEN '' ELSE ': ' || v_note END
                           || ']',
             verified_at = NOW(),
             verified_by = COALESCE(NULLIF(p_verified_by, ''), 'admin')
       WHERE id = v_pid;
    END IF;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.verify_installment_payments(text[], boolean, text, text) IS
  'Confirms or rejects claimed installment payments, settling the linked installments and fee balances in the same transaction. service_role only.';

REVOKE ALL ON FUNCTION public.verify_installment_payments(text[], boolean, text, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.mark_installment_paid(
  p_installment_id uuid,
  p_method text,
  p_reference text
)
RETURNS TABLE (payment_id text, amount numeric)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inst fee_installments%ROWTYPE;
  v_fee fees%ROWTYPE;
  v_stud students%ROWTYPE;
  v_pid text;
  v_paid_sum numeric;
  v_balance numeric;
BEGIN
  SELECT * INTO v_inst FROM fee_installments WHERE id = p_installment_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'installment does not exist' USING ERRCODE = '22023';
  END IF;

  IF v_inst.status = 'Paid' THEN
    RAISE EXCEPTION '% has already been paid', v_inst.label USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM payments WHERE installment_id = v_inst.id AND status = 'Pending'
  ) THEN
    RAISE EXCEPTION '% has a student payment awaiting review. Approve or reject it in Payments first',
      v_inst.label USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(p.amount), 0) INTO v_paid_sum
    FROM payments p WHERE p.installment_id = v_inst.id AND p.status = 'Paid';
  v_balance := GREATEST(v_inst.amount - v_paid_sum, 0);

  IF v_balance <= 0 THEN
    RAISE EXCEPTION '% has already been paid', v_inst.label USING ERRCODE = '22023';
  END IF;

  IF v_balance <> trunc(v_balance) THEN
    RAISE EXCEPTION 'this installment has a fractional rupee balance and cannot accept a whole-rupee payment'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_fee FROM fees WHERE id = v_inst.fee_id;
  SELECT * INTO v_stud FROM students WHERE id = v_fee.student_id;

  v_pid := public.next_payment_code(EXTRACT(YEAR FROM CURRENT_DATE)::integer);

  INSERT INTO payments (
    id, student_id, student_name, course_slug, amount, payment_date,
    method, status, description, installment_id, receipt_no, branch_id,
    verified_at, verified_by
  ) VALUES (
    v_pid, v_fee.student_id, v_stud.full_name, v_fee.course_slug, v_balance,
    CURRENT_DATE, COALESCE(NULLIF(p_method, ''), 'cash'), 'Paid',
    COALESCE(
      NULLIF(p_reference, ''),
      'Received at the institute — ' || v_inst.label
    ),
    v_inst.id, v_pid, v_stud.branch_id, NOW(), 'admin'
  );

  UPDATE fee_installments
     SET status = 'Paid', paid_date = CURRENT_DATE, verified_at = NOW()
   WHERE id = v_inst.id;

  PERFORM public.apply_fee_delta(v_inst.fee_id, v_balance, -v_balance);

  payment_id := v_pid;
  amount := v_balance;
  RETURN NEXT;
END;
$$;

COMMENT ON FUNCTION public.mark_installment_paid(uuid, text, text) IS
  'Records an over-the-counter payment and settles its installment and fee balance in one transaction. service_role only.';

REVOKE ALL ON FUNCTION public.mark_installment_paid(uuid, text, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.unmark_installment(
  p_installment_id uuid,
  p_reason text,
  p_unmarked_by text DEFAULT ''
)
RETURNS TABLE (fee_id uuid, amount numeric)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inst fee_installments%ROWTYPE;
  v_paid_sum numeric;
  v_reason text := trim(COALESCE(p_reason, ''));
BEGIN
  SELECT * INTO v_inst FROM fee_installments WHERE id = p_installment_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'installment does not exist' USING ERRCODE = '22023';
  END IF;

  IF v_inst.status NOT IN ('Paid', 'Partial') THEN
    RAISE EXCEPTION '% has no verified payment to reverse', v_inst.label USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(p.amount), 0) INTO v_paid_sum
    FROM payments p
   WHERE p.installment_id = v_inst.id AND p.status = 'Paid';

  UPDATE payments
     SET status      = 'Rejected',
         verified_at = NOW(),
         description = COALESCE(description, '')
                       || ' [reversed'
                       || CASE WHEN v_reason = '' THEN '' ELSE ': ' || v_reason END
                       || ']',
         verified_by = COALESCE(NULLIF(p_unmarked_by, ''), 'admin')
   WHERE installment_id = v_inst.id AND status = 'Paid';

  UPDATE fee_installments
     SET status = 'Pending', paid_date = NULL, verified_at = NULL
   WHERE id = v_inst.id;

  PERFORM public.apply_fee_delta(
    v_inst.fee_id,
    -(CASE WHEN v_paid_sum > 0 THEN v_paid_sum ELSE v_inst.amount END),
    (CASE WHEN v_paid_sum > 0 THEN v_paid_sum ELSE v_inst.amount END)
  );

  fee_id := v_inst.fee_id;
  amount := v_inst.amount;
  RETURN NEXT;
END;
$$;

COMMENT ON FUNCTION public.unmark_installment(uuid, text, text) IS
  'Reverses a paid installment, rejecting its ledger entries and crediting the fee balance back. The reason is recorded on each reversed payment. service_role only.';

REVOKE ALL ON FUNCTION public.unmark_installment(uuid, text, text) FROM PUBLIC;

DROP FUNCTION IF EXISTS public.replace_installment_plan(uuid, integer);

GRANT EXECUTE ON FUNCTION public.create_fee_schedule(uuid, numeric[], date)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.add_student_fee_installment(text, uuid, uuid, numeric, text, date)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_fee_delta(uuid, numeric, numeric)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.record_fee_payment(uuid, numeric, text, text, text, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.record_fee_payment_at(uuid, numeric, text, text, text, text, text, date)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.collect_all_student_fees(text, text, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_fee_payment(uuid, uuid, numeric, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_installment_payments(text[], boolean, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_installment_paid(uuid, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.unmark_installment(uuid, text, text)
  TO service_role;

ALTER FUNCTION public.create_fee_schedule(uuid, numeric[], date)            OWNER TO postgres;
ALTER FUNCTION public.add_student_fee_installment(text, uuid, uuid, numeric, text, date) OWNER TO postgres;
ALTER FUNCTION public.apply_fee_delta(uuid, numeric, numeric)                     OWNER TO postgres;
ALTER FUNCTION public.record_fee_payment(uuid, numeric, text, text, text, text, text) OWNER TO postgres;
ALTER FUNCTION public.record_fee_payment_at(uuid, numeric, text, text, text, text, text, date) OWNER TO postgres;
ALTER FUNCTION public.collect_all_student_fees(text, text, text, text) OWNER TO postgres;
ALTER FUNCTION public.submit_fee_payment(uuid, uuid, numeric, text, text)         OWNER TO postgres;
ALTER FUNCTION public.verify_installment_payments(text[], boolean, text, text)      OWNER TO postgres;
ALTER FUNCTION public.mark_installment_paid(uuid, text, text)                      OWNER TO postgres;
ALTER FUNCTION public.unmark_installment(uuid, text, text) OWNER TO postgres;

DO $$
DECLARE
  t text;
  all_tables text[] := ARRAY[
    'courses', 'students', 'student_legacy', 'teachers', 'admins', 'fees',
    'fee_installments', 'payments',
    'certificates', 'transactions',
    'branches'
  ];
BEGIN
  FOREACH t IN ARRAY all_tables LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', t);
  END LOOP;
END $$;

GRANT SELECT ON TABLE courses, branches TO anon;

GRANT SELECT ON TABLE
  courses, students, student_legacy, teachers, admins, fees, fee_installments,
  payments, certificates, transactions, branches
TO authenticated;

GRANT INSERT ON TABLE payments, certificates TO authenticated;
GRANT UPDATE ON TABLE students, fees TO authenticated;

GRANT INSERT, UPDATE, DELETE ON TABLE
  courses, students, teachers, fees, fee_installments,
  payments, certificates, transactions, branches
TO authenticated;

GRANT ALL ON TABLE
  courses, students, student_legacy, teachers, admins, fees, fee_installments,
  payments, certificates, transactions, branches
TO service_role;

DO $$
DECLARE
  t text;
  stmt text;
  all_tables text[] := ARRAY[
    'courses', 'students', 'student_legacy', 'teachers', 'admins', 'fees',
    'fee_installments', 'payments',
    'certificates', 'transactions',
    'branches'
  ];
BEGIN
  FOREACH t IN ARRAY all_tables LOOP

    SELECT string_agg(
             format('DROP POLICY IF EXISTS %I ON public.%I;', policyname::text, tablename::text),
             ' '
           )
      INTO stmt
      FROM pg_policies
     WHERE schemaname = 'public' AND tablename = t;

    IF stmt IS NOT NULL THEN
      EXECUTE stmt;
    END IF;
  END LOOP;
END $$;

DO $$
DECLARE
  t text;
  admin_only text[] := ARRAY[
    'teachers', 'transactions'
  ];
BEGIN
  FOREACH t IN ARRAY admin_only LOOP
    EXECUTE format(
      'CREATE POLICY "Admins full access" ON public.%I FOR ALL TO authenticated
         USING (public.is_admin()) WITH CHECK (public.is_admin())',
      t
    );
  END LOOP;
END $$;

-- Student legacy is read-only for admins, not exposed to public
ALTER TABLE student_legacy ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read student_legacy" ON student_legacy FOR SELECT TO authenticated
  USING (public.is_admin());

-- Branches are the institute's own campus list. Readable by anyone, because the
-- public course pages name the campus a course runs at; writable only by admins.
CREATE POLICY "Public read branches" ON branches FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins manage branches" ON branches FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Public read courses" ON courses FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins manage courses" ON courses FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DO $$
DECLARE
  policy_name text;
BEGIN
  IF to_regclass('public.announcements') IS NOT NULL THEN
    FOR policy_name IN
      SELECT policyname FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'announcements'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.announcements', policy_name);
    END LOOP;
    EXECUTE 'REVOKE ALL ON TABLE public.announcements FROM anon, authenticated';
  END IF;
END $$;

CREATE POLICY "Admins read own record" ON admins FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Students read own record" ON students FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "Students update own record" ON students FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Admins full access" ON students FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Students read own fees" ON fees FOR SELECT TO authenticated
  USING (student_id = public.current_student_id());
CREATE POLICY "Students update own fee balances" ON fees FOR UPDATE TO authenticated
  USING (student_id = public.current_student_id())
  WITH CHECK (student_id = public.current_student_id());
CREATE POLICY "Admins full access" ON fees FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Students read own installments" ON fee_installments FOR SELECT TO authenticated
  USING (fee_id IN (SELECT f.id FROM fees f WHERE f.student_id = public.current_student_id()));
CREATE POLICY "Admins full access" ON fee_installments FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Students read own payments" ON payments FOR SELECT TO authenticated
  USING (student_id = public.current_student_id());

-- A student may file a claim. A claim is a claim: it has to arrive Pending, and
-- it must not carry the columns that mean a human has already looked at it.
--
-- The policy used to check only `student_id = current_student_id()`, which let a
-- signed-in student insert their own row with status = 'Paid' and an
-- installment_id of their own choosing. Every balance in the app is derived from
-- Paid payments linked to an installment, so that one insert marked an unpaid
-- installment settled on the fee page, the installments screen and the finance
-- revenue chart. The whole verification flow is built on the rule that only an
-- admin moves a balance, so the rule is now enforced at the row level rather
-- than only by the absence of a UI control.
--
-- The app does not use this policy for anything: /api/installments/submit calls
-- submit_fee_payment() with the service role, which additionally caps the figure
-- against what is genuinely still payable. This is the backstop for a request
-- that bypasses that route.
CREATE POLICY "Students file own payments" ON payments FOR INSERT TO authenticated
  WITH CHECK (
    student_id = public.current_student_id()
    AND status = 'Pending'
    AND verified_at IS NULL
    AND verified_by IS NULL
    AND amount > 0
    AND payment_date <= CURRENT_DATE
    AND (
      installment_id IS NULL
      OR EXISTS (
        SELECT 1
          FROM fee_installments fi
          JOIN fees f ON f.id = fi.fee_id
         WHERE fi.id = payments.installment_id
           AND f.student_id = public.current_student_id()
      )
    )
  );
CREATE POLICY "Admins full access" ON payments FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DO $$
DECLARE
  policy_name text;
BEGIN
  IF to_regclass('public.attendance') IS NOT NULL THEN
    FOR policy_name IN
      SELECT policyname FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'attendance'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.attendance', policy_name);
    END LOOP;
    EXECUTE 'REVOKE ALL ON TABLE public.attendance FROM anon, authenticated';
  END IF;
END $$;

CREATE POLICY "Students read own certificates" ON certificates FOR SELECT TO authenticated
  USING (student_id = public.current_student_id());
DROP POLICY IF EXISTS "Students request own certificates" ON certificates;
CREATE POLICY "Admins full access" ON certificates FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

SELECT CASE
  WHEN COUNT(*) = 0 THEN 'RLS check passed: no anon write policies.'
  ELSE 'RLS check FAILED: ' || string_agg(
    format('%I.%I (%I)', tablename::text, policyname::text, cmd::text),
    ', '
  )
END AS rls_write_policy_check
FROM pg_policies
WHERE schemaname = 'public'
  AND 'anon' = ANY(roles)
  AND cmd::text IN ('ALL', 'INSERT', 'UPDATE', 'DELETE');

NOTIFY pgrst, 'reload schema';

-- Event-management tables are additive and do not reuse the institution fee schema.
CREATE TABLE IF NOT EXISTS public.departments (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  coordinator  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_event_departments_name
  ON public.departments (lower(name));

CREATE TABLE IF NOT EXISTS public.academic_courses (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  code        TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_courses_name
  ON public.academic_courses (lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_courses_code
  ON public.academic_courses (lower(code))
  WHERE code IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.event_participant_profiles (
  user_id       UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name     TEXT NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 160),
  college_name  TEXT,
  year_of_study TEXT NOT NULL
    CHECK (year_of_study IN ('1st year', '2nd year', '3rd year', '4th year', 'PG / Other')),
  phone         TEXT NOT NULL CHECK (phone ~ '^[+0-9 ()-]{8,20}$'),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.event_participant_profiles
  ALTER COLUMN college_name DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.create_event_participant_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_full_name TEXT := btrim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''));
  v_year_of_study TEXT := btrim(COALESCE(NEW.raw_user_meta_data ->> 'year_of_study', ''));
  v_phone TEXT := btrim(COALESCE(NEW.raw_user_meta_data ->> 'phone', ''));
BEGIN
  IF length(v_full_name) NOT BETWEEN 1 AND 160
     OR v_year_of_study NOT IN ('1st year', '2nd year', '3rd year', '4th year', 'PG / Other')
     OR v_phone !~ '^[+0-9 ()-]{8,20}$'
  THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.event_participant_profiles (
    user_id, full_name, year_of_study, phone
  )
  VALUES (
    NEW.id, v_full_name, v_year_of_study, v_phone
  )
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS create_event_participant_profile ON auth.users;
CREATE TRIGGER create_event_participant_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.create_event_participant_profile();

CREATE TABLE IF NOT EXISTS public.events (
  id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title                   TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  category                TEXT NOT NULL DEFAULT 'General',
  department_id           UUID NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  description             TEXT NOT NULL DEFAULT '',
  fee                     NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (fee >= 0),
  event_date              DATE NOT NULL,
  venue                   TEXT NOT NULL CHECK (length(btrim(venue)) BETWEEN 1 AND 200),
  capacity                INTEGER NOT NULL CHECK (capacity > 0),
  registration_deadline   TIMESTAMPTZ NOT NULL,
  poster_url              TEXT,
  team_format             TEXT NOT NULL DEFAULT 'individual'
    CHECK (team_format IN ('individual', 'up-to-two', 'exactly-two', 'two-or-three', 'demo-team')),
  display_details         JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(display_details) = 'object'),
  status                  TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'closed', 'completed')),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS team_format TEXT NOT NULL DEFAULT 'individual'
    CHECK (team_format IN ('individual', 'up-to-two', 'exactly-two', 'two-or-three', 'demo-team')),
  ADD COLUMN IF NOT EXISTS display_details JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(display_details) = 'object');

CREATE INDEX IF NOT EXISTS idx_events_status_date
  ON public.events (status, event_date);
CREATE INDEX IF NOT EXISTS idx_events_department_date
  ON public.events (department_id, event_date);

CREATE SEQUENCE IF NOT EXISTS public.event_registration_reference_seq
  AS INTEGER
  MINVALUE 1
  MAXVALUE 99999
  START WITH 1
  NO CYCLE;
GRANT USAGE ON SEQUENCE public.event_registration_reference_seq TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.event_registrations (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reference_code        TEXT NOT NULL
    DEFAULT lpad(nextval('public.event_registration_reference_seq')::text, 5, '0')
    CONSTRAINT event_registrations_reference_code_check CHECK (reference_code ~ '^[0-9]{5}$'),
  event_id              UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  auth_user_id          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  participant_name      TEXT NOT NULL CHECK (length(btrim(participant_name)) BETWEEN 1 AND 160),
  participant_email     TEXT NOT NULL CHECK (length(btrim(participant_email)) BETWEEN 3 AND 320),
  participant_phone     TEXT NOT NULL CHECK (length(btrim(participant_phone)) BETWEEN 5 AND 32),
  academic_course_id    UUID REFERENCES public.academic_courses(id) ON DELETE SET NULL,
  college_name          TEXT,
  team_name             TEXT,
  leader_roll_number    TEXT,
  leader_department     TEXT,
  leader_year           TEXT,
  organizer_notes       TEXT,
  team_members           JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(team_members) = 'array'),
  fee_amount            NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
  status                TEXT NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered', 'cancelled')),
  registered_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT event_registrations_id_event_id_key UNIQUE (id, event_id)
);

ALTER TABLE public.event_registrations
  ADD COLUMN IF NOT EXISTS reference_code TEXT NOT NULL
    DEFAULT lpad(nextval('public.event_registration_reference_seq')::text, 5, '0')
    CONSTRAINT event_registrations_reference_code_check CHECK (reference_code ~ '^[0-9]{5}$'),
  ADD COLUMN IF NOT EXISTS college_name TEXT,
  ADD COLUMN IF NOT EXISTS team_name TEXT,
  ADD COLUMN IF NOT EXISTS leader_roll_number TEXT,
  ADD COLUMN IF NOT EXISTS leader_department TEXT,
  ADD COLUMN IF NOT EXISTS leader_year TEXT,
  ADD COLUMN IF NOT EXISTS organizer_notes TEXT,
  ADD COLUMN IF NOT EXISTS team_members JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(team_members) = 'array');

ALTER TABLE public.event_registrations
  ALTER COLUMN college_name DROP NOT NULL;

DO $$
DECLARE
  v_registration_count BIGINT;
  v_missing_count BIGINT;
  v_max_reference BIGINT;
  v_sequence_last BIGINT;
  v_sequence_called BOOLEAN;
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.event_registrations
     WHERE reference_code IS NOT NULL
       AND reference_code !~ '^[0-9]{5}$'
  ) THEN
    RAISE EXCEPTION 'existing registration references must contain exactly five digits';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE reference_code IS NULL),
         COALESCE(MAX(reference_code::BIGINT), 0)
    INTO v_registration_count, v_missing_count, v_max_reference
    FROM public.event_registrations;

  IF v_registration_count > 99999 OR v_max_reference + v_missing_count > 99999 THEN
    RAISE EXCEPTION 'five-digit registration references are exhausted';
  END IF;

  WITH numbered AS (
    SELECT id,
           row_number() OVER (ORDER BY registered_at, id) + v_max_reference AS reference_number
      FROM public.event_registrations
     WHERE reference_code IS NULL
  )
  UPDATE public.event_registrations AS registration
     SET reference_code = lpad(numbered.reference_number::TEXT, 5, '0')
    FROM numbered
   WHERE registration.id = numbered.id;

  SELECT last_value, is_called
    INTO v_sequence_last, v_sequence_called
    FROM public.event_registration_reference_seq;
  SELECT COALESCE(MAX(reference_code::BIGINT), 0)
    INTO v_max_reference
    FROM public.event_registrations;

  IF v_max_reference = 0 AND NOT v_sequence_called THEN
    PERFORM setval('public.event_registration_reference_seq', 1, FALSE);
  ELSE
    PERFORM setval(
      'public.event_registration_reference_seq',
      GREATEST(v_max_reference, v_sequence_last),
      TRUE
    );
  END IF;
END;
$$;

ALTER TABLE public.event_registrations
  ALTER COLUMN reference_code SET DEFAULT
    lpad(nextval('public.event_registration_reference_seq')::TEXT, 5, '0'),
  ALTER COLUMN reference_code SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.event_registrations'::regclass
       AND conname = 'event_registrations_reference_code_check'
  ) THEN
    ALTER TABLE public.event_registrations
      ADD CONSTRAINT event_registrations_reference_code_check
      CHECK (reference_code ~ '^[0-9]{5}$');
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_event_registrations_reference_code
  ON public.event_registrations (reference_code);
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_registrations_event_user
  ON public.event_registrations (event_id, auth_user_id)
  WHERE auth_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_registrations_event_email
  ON public.event_registrations (event_id, lower(btrim(participant_email)));
CREATE INDEX IF NOT EXISTS idx_event_registrations_event_registered_at
  ON public.event_registrations (event_id, registered_at DESC);

CREATE OR REPLACE FUNCTION public.get_public_event_catalog()
RETURNS TABLE (
  id UUID,
  title TEXT,
  category TEXT,
  department_name TEXT,
  description TEXT,
  fee NUMERIC,
  event_date DATE,
  venue TEXT,
  capacity INTEGER,
  registration_deadline TIMESTAMPTZ,
  poster_url TEXT,
  team_format TEXT,
  display_details JSONB,
  status TEXT,
  registration_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT event.id,
         event.title,
         event.category,
         department.name,
         event.description,
         event.fee,
         event.event_date,
         event.venue,
         event.capacity,
         event.registration_deadline,
         event.poster_url,
         event.team_format,
         event.display_details,
         event.status,
         count(registration.id)::BIGINT
    FROM public.events AS event
    JOIN public.departments AS department ON department.id = event.department_id
    LEFT JOIN public.event_registrations AS registration
      ON registration.event_id = event.id
     AND registration.status = 'registered'
   WHERE event.status <> 'draft'
   GROUP BY event.id, department.name
   ORDER BY event.event_date;
$$;

REVOKE ALL ON FUNCTION public.get_public_event_catalog() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_event_catalog() TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.event_payments (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  registration_id UUID NOT NULL UNIQUE
    REFERENCES public.event_registrations(id) ON DELETE RESTRICT,
  amount          NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  status          TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'success', 'failed', 'expired', 'not_required')),
  transaction_id  TEXT,
  verified_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (status = 'not_required' AND amount = 0)
    OR (status <> 'not_required' AND amount > 0)
  ),
  CHECK (
    (status = 'success' AND verified_at IS NOT NULL)
    OR (status <> 'success' AND verified_at IS NULL AND verified_by IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_event_payments_transaction_id
  ON public.event_payments (transaction_id)
  WHERE transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_event_payments_status_created_at
  ON public.event_payments (status, created_at DESC);

COMMENT ON TABLE public.event_payments IS
  'One payment record per registration. Success is manually verified by an admin; a UPI QR alone does not verify payment.';

CREATE TABLE IF NOT EXISTS public.event_winners (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id        UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  registration_id UUID NOT NULL,
  position        INTEGER NOT NULL CHECK (position > 0),
  award_title     TEXT,
  status          TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT event_winners_one_position_per_event UNIQUE (event_id, position),
  CONSTRAINT event_winners_one_position_per_registration UNIQUE (event_id, registration_id),
  CONSTRAINT event_winners_registration_event_fk
    FOREIGN KEY (registration_id, event_id)
    REFERENCES public.event_registrations(id, event_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_event_winners_event_status
  ON public.event_winners (event_id, status);

CREATE OR REPLACE FUNCTION public.validate_event_registration()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_registered_count INTEGER;
  v_member_count INTEGER;
  v_claims_seat BOOLEAN := FALSE;
BEGIN
  SELECT *
    INTO v_event
    FROM public.events
   WHERE id = NEW.event_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'event does not exist' USING ERRCODE = '22023';
  END IF;

  IF NEW.auth_user_id IS NOT NULL THEN
    IF length(btrim(NEW.participant_phone)) NOT BETWEEN 8 AND 20
       OR btrim(NEW.participant_phone) !~ '^[+0-9 ()-]{8,20}$'
       OR length(btrim(COALESCE(NEW.leader_roll_number, ''))) NOT BETWEEN 1 AND 80
       OR length(btrim(COALESCE(NEW.leader_department, ''))) NOT BETWEEN 1 AND 120
       OR COALESCE(NEW.leader_year, '') NOT IN ('1st year', '2nd year', '3rd year', '4th year', 'PG / Other')
       OR length(COALESCE(NEW.team_name, '')) > 120
       OR length(COALESCE(NEW.organizer_notes, '')) > 1000
    THEN
      RAISE EXCEPTION 'participant registration details are invalid' USING ERRCODE = '22023';
    END IF;

    IF NEW.team_members IS NULL OR jsonb_typeof(NEW.team_members) <> 'array' THEN
      RAISE EXCEPTION 'team members must be an array' USING ERRCODE = '22023';
    END IF;
    v_member_count := jsonb_array_length(NEW.team_members);

    IF (v_event.team_format = 'individual' AND v_member_count <> 0)
       OR (v_event.team_format = 'up-to-two' AND v_member_count > 1)
       OR (v_event.team_format = 'exactly-two' AND v_member_count > 1)
       OR (v_event.team_format = 'two-or-three' AND v_member_count > 2)
       OR (v_event.team_format = 'demo-team' AND v_member_count > 2)
    THEN
      RAISE EXCEPTION 'team members do not match the event format' USING ERRCODE = '22023';
    END IF;

    IF v_event.team_format <> 'individual'
       AND length(btrim(COALESCE(NEW.team_name, ''))) = 0
    THEN
      RAISE EXCEPTION 'team name is required for this event' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1
        FROM jsonb_array_elements(NEW.team_members) AS members(member)
       WHERE jsonb_typeof(member) <> 'object'
          OR length(btrim(COALESCE(member ->> 'name', ''))) NOT BETWEEN 1 AND 160
          OR length(btrim(COALESCE(member ->> 'rollNumber', ''))) NOT BETWEEN 1 AND 80
          OR (
            length(btrim(COALESCE(member ->> 'phone', ''))) > 0
            AND btrim(member ->> 'phone') !~ '^[+0-9 ()-]{8,20}$'
          )
    ) THEN
      RAISE EXCEPTION 'team member details are invalid' USING ERRCODE = '22023';
    END IF;

    IF NEW.academic_course_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1
           FROM public.academic_courses AS course
          WHERE course.id = NEW.academic_course_id
            AND course.is_active = TRUE
       )
    THEN
      RAISE EXCEPTION 'academic course is not active' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.fee_amount := v_event.fee;
    NEW.registered_at := CASE
      WHEN NEW.auth_user_id IS NOT NULL THEN NOW()
      ELSE COALESCE(NEW.registered_at, NOW())
    END;
    v_claims_seat := NEW.status = 'registered';
  ELSE
    IF NEW.event_id IS DISTINCT FROM OLD.event_id THEN
      RAISE EXCEPTION 'registration event cannot be changed' USING ERRCODE = '22023';
    END IF;
    NEW.fee_amount := OLD.fee_amount;
    v_claims_seat := NEW.status = 'registered' AND OLD.status <> 'registered';
  END IF;

  IF v_claims_seat THEN
    IF v_event.status <> 'published' THEN
      RAISE EXCEPTION 'event is not open for registration' USING ERRCODE = '22023';
    END IF;
    IF v_event.registration_deadline < NOW() THEN
      RAISE EXCEPTION 'event registration deadline has passed' USING ERRCODE = '22023';
    END IF;

    IF TG_OP = 'INSERT' THEN
      SELECT count(*)
        INTO v_registered_count
        FROM public.event_registrations
       WHERE event_id = NEW.event_id
         AND status = 'registered';
    ELSE
      SELECT count(*)
        INTO v_registered_count
        FROM public.event_registrations
       WHERE event_id = NEW.event_id
         AND status = 'registered'
         AND id <> NEW.id;
    END IF;

    IF v_registered_count >= v_event.capacity THEN
      RAISE EXCEPTION 'event has reached its registration capacity' USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.initialize_event_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.event_payments (registration_id, amount)
  VALUES (NEW.id, NEW.fee_amount);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_event_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_registration_amount NUMERIC(10,2);
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT fee_amount
      INTO v_registration_amount
      FROM public.event_registrations
     WHERE id = NEW.registration_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'registration does not exist' USING ERRCODE = '22023';
    END IF;

    NEW.amount := v_registration_amount;
    NEW.status := CASE WHEN v_registration_amount = 0 THEN 'not_required' ELSE 'pending' END;
    NEW.verified_by := NULL;
    NEW.verified_at := NULL;
  ELSE
    IF NEW.registration_id IS DISTINCT FROM OLD.registration_id THEN
      RAISE EXCEPTION 'payment registration cannot be changed' USING ERRCODE = '22023';
    END IF;
    IF NEW.amount IS DISTINCT FROM OLD.amount THEN
      RAISE EXCEPTION 'payment amount cannot be changed' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NEW.status = 'success' THEN
    NEW.verified_by := COALESCE(NEW.verified_by, auth.uid());
    IF NEW.verified_by IS NULL THEN
      RAISE EXCEPTION 'admin identity is required to verify a payment' USING ERRCODE = '22023';
    END IF;
    NEW.verified_at := COALESCE(NEW.verified_at, NOW());
  ELSE
    NEW.verified_by := NULL;
    NEW.verified_at := NULL;

    IF TG_OP = 'UPDATE'
       AND EXISTS (
         SELECT 1
           FROM public.event_winners
          WHERE registration_id = OLD.registration_id
       ) THEN
      RAISE EXCEPTION 'remove the registration from winners before changing its payment status'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_event_winner()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment_status TEXT;
  v_event_status TEXT;
BEGIN
  SELECT status
    INTO v_payment_status
    FROM public.event_payments
   WHERE registration_id = NEW.registration_id;

  IF v_payment_status IS NULL OR v_payment_status NOT IN ('success', 'not_required') THEN
    RAISE EXCEPTION 'winner must have a successful or zero-fee registration payment'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.status = 'published' THEN
    SELECT status
      INTO v_event_status
      FROM public.events
     WHERE id = NEW.event_id;

    IF v_event_status <> 'completed' THEN
      RAISE EXCEPTION 'winners can only be published for completed events'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS event_registrations_validate ON public.event_registrations;
CREATE TRIGGER event_registrations_validate
  BEFORE INSERT OR UPDATE ON public.event_registrations
  FOR EACH ROW EXECUTE FUNCTION public.validate_event_registration();

DROP TRIGGER IF EXISTS event_registrations_initialize_payment ON public.event_registrations;
CREATE TRIGGER event_registrations_initialize_payment
  AFTER INSERT ON public.event_registrations
  FOR EACH ROW EXECUTE FUNCTION public.initialize_event_payment();

DROP TRIGGER IF EXISTS event_payments_validate ON public.event_payments;
CREATE TRIGGER event_payments_validate
  BEFORE INSERT OR UPDATE ON public.event_payments
  FOR EACH ROW EXECUTE FUNCTION public.validate_event_payment();

DROP TRIGGER IF EXISTS event_winners_validate ON public.event_winners;
CREATE TRIGGER event_winners_validate
  BEFORE INSERT OR UPDATE ON public.event_winners
  FOR EACH ROW EXECUTE FUNCTION public.validate_event_winner();

CREATE OR REPLACE FUNCTION public.get_public_events()
RETURNS TABLE (
  id UUID,
  title TEXT,
  category TEXT,
  department_name TEXT,
  description TEXT,
  fee NUMERIC,
  event_date DATE,
  venue TEXT,
  capacity INTEGER,
  registration_deadline TIMESTAMPTZ,
  poster_url TEXT,
  team_format TEXT,
  status TEXT,
  registration_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT event.id,
         event.title,
         event.category,
         department.name,
         event.description,
         event.fee,
         event.event_date,
         event.venue,
         event.capacity,
         event.registration_deadline,
         event.poster_url,
         event.team_format,
         event.status,
         count(registration.id)::BIGINT
    FROM public.events AS event
    JOIN public.departments AS department ON department.id = event.department_id
    LEFT JOIN public.event_registrations AS registration
      ON registration.event_id = event.id
     AND registration.status = 'registered'
   WHERE event.status <> 'draft'
   GROUP BY event.id, department.name
   ORDER BY event.event_date;
$$;

CREATE OR REPLACE FUNCTION public.submit_event_payment_reference(
  p_registration_id UUID,
  p_transaction_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_updated_count INTEGER;
  v_transaction_id TEXT := btrim(COALESCE(p_transaction_id, ''));
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '28000';
  END IF;
  IF length(v_transaction_id) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'enter a transaction reference up to 120 characters' USING ERRCODE = '22023';
  END IF;

  UPDATE public.event_payments AS payment
     SET transaction_id = v_transaction_id,
         updated_at = NOW()
    FROM public.event_registrations AS registration
   WHERE payment.registration_id = p_registration_id
     AND registration.id = payment.registration_id
     AND registration.auth_user_id = v_user_id
     AND registration.status = 'registered'
     AND payment.status = 'pending';

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  IF v_updated_count = 0 THEN
    RAISE EXCEPTION 'no pending payment was found for this account' USING ERRCODE = '22023';
  END IF;
END;
$$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'departments',
    'academic_courses',
    'events',
    'event_registrations',
    'event_payments',
    'event_winners'
  ] LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_event_set_updated_at ON public.%I',
      table_name
    );
    EXECUTE format(
      'CREATE TRIGGER trg_event_set_updated_at BEFORE UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      table_name
    );
  END LOOP;
END $$;

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_winners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_participant_profiles ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.departments,
  public.academic_courses,
  public.events,
  public.event_registrations,
  public.event_payments,
  public.event_winners
TO authenticated;
GRANT ALL PRIVILEGES ON
  public.departments,
  public.academic_courses,
  public.events,
  public.event_registrations,
  public.event_payments,
  public.event_winners
TO service_role;
GRANT SELECT ON public.event_participant_profiles TO service_role;
GRANT SELECT ON public.admins TO service_role;

DROP POLICY IF EXISTS "Admins manage event departments" ON public.departments;
CREATE POLICY "Admins manage event departments" ON public.departments
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage academic courses" ON public.academic_courses;
CREATE POLICY "Admins manage academic courses" ON public.academic_courses
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Anyone read active academic courses" ON public.academic_courses;
CREATE POLICY "Anyone read active academic courses" ON public.academic_courses
  FOR SELECT TO anon, authenticated
  USING (is_active = TRUE);

DROP POLICY IF EXISTS "Admins manage events" ON public.events;
CREATE POLICY "Admins manage events" ON public.events
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Anyone read public events" ON public.events;
CREATE POLICY "Anyone read public events" ON public.events
  FOR SELECT TO anon, authenticated
  USING (status <> 'draft');

DROP POLICY IF EXISTS "Participants manage own event profile" ON public.event_participant_profiles;
CREATE POLICY "Participants manage own event profile" ON public.event_participant_profiles
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Admins manage event registrations" ON public.event_registrations;
CREATE POLICY "Admins manage event registrations" ON public.event_registrations
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Participants register for events" ON public.event_registrations;
CREATE POLICY "Participants register for events" ON public.event_registrations
  FOR INSERT TO authenticated
  WITH CHECK (
    auth_user_id = auth.uid()
    AND lower(btrim(participant_email)) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND status = 'registered'
  );

DROP POLICY IF EXISTS "Participants read own event registrations" ON public.event_registrations;
CREATE POLICY "Participants read own event registrations" ON public.event_registrations
  FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid());

DROP POLICY IF EXISTS "Admins manage event payments" ON public.event_payments;
CREATE POLICY "Admins manage event payments" ON public.event_payments
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Participants read own event payments" ON public.event_payments;
CREATE POLICY "Participants read own event payments" ON public.event_payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.event_registrations AS registration
       WHERE registration.id = event_payments.registration_id
         AND registration.auth_user_id = auth.uid()
    )
  );

GRANT SELECT ON public.academic_courses, public.events TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.event_participant_profiles TO authenticated;
GRANT SELECT, INSERT ON public.event_registrations TO authenticated;
GRANT SELECT ON public.event_payments TO authenticated;

REVOKE ALL ON FUNCTION public.create_event_participant_profile() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_public_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_events() TO anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_event_payment_reference(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_event_payment_reference(UUID, TEXT) TO authenticated;

DROP POLICY IF EXISTS "Admins manage event winners" ON public.event_winners;
CREATE POLICY "Admins manage event winners" ON public.event_winners
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

REVOKE ALL ON FUNCTION public.validate_event_registration() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.initialize_event_payment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_event_payment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_event_winner() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- CSV migration for an existing database.
-- IMPORTANT: Do not upload "students data.csv" directly into public.students.
-- Its source headers are intentionally defined on public.student_legacy, where
-- the database trigger converts each row into students and removes the staging row.
-- In Supabase Studio, select public.student_legacy as the import destination.
-- Do not run this to load rows: use the app's Import CSV button or Supabase Studio.
-- Existing and future imported rows are converted automatically by database triggers.


DO $$
BEGIN
  IF to_regclass('public.student_legacy') IS NULL THEN
    RAISE EXCEPTION 'Run supabase.sql first; public.student_legacy does not exist.';
  END IF;
  IF to_regclass('public.branches') IS NULL THEN
    RAISE EXCEPTION 'Run supabase.sql first; public.branches does not exist.';
  END IF;
  IF to_regclass('public.students') IS NULL THEN
    RAISE EXCEPTION 'Run supabase.sql first; public.students does not exist.';
  END IF;
  IF to_regclass('public.courses') IS NULL THEN
    RAISE EXCEPTION 'Run supabase.sql first; public.courses does not exist.';
  END IF;
  IF to_regclass('public.fees') IS NULL THEN
    RAISE EXCEPTION 'Run supabase.sql first; public.fees does not exist.';
  END IF;
  IF to_regprocedure('public.next_student_code(integer)') IS NULL THEN
    RAISE EXCEPTION 'Run the updated supabase.sql first; the student ID generator is missing.';
  END IF;
  IF to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Run supabase.sql first; public.is_admin() does not exist.';
  END IF;
END;
$$;

-- Legacy CSV rows have no enrollment-status field. Keep that value unset until
-- an administrator chooses one rather than applying the regular-student default.
ALTER TABLE public.students ALTER COLUMN status DROP NOT NULL;
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS is_legacy_import BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS legacy_original_id TEXT,
  ADD COLUMN IF NOT EXISTS legacy_course_label TEXT,
  ADD COLUMN IF NOT EXISTS legacy_branch_label TEXT,
  ADD COLUMN IF NOT EXISTS legacy_enrollment_time TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_legacy_original_id
  ON public.students (legacy_original_id)
  WHERE legacy_original_id IS NOT NULL;

-- These columns exactly match the headers in the supplied CSV. The normalized
-- columns above them remain the app's read model.
ALTER TABLE public.student_legacy
  ADD COLUMN IF NOT EXISTS first_name_s TEXT,
  ADD COLUMN IF NOT EXISTS sur_name_s TEXT,
  ADD COLUMN IF NOT EXISTS father_name_s TEXT,
  ADD COLUMN IF NOT EXISTS branch_s TEXT,
  ADD COLUMN IF NOT EXISTS mobile_no_s TEXT,
  ADD COLUMN IF NOT EXISTS long_s TEXT,
  ADD COLUMN IF NOT EXISTS short_s TEXT,
  ADD COLUMN IF NOT EXISTS time_s TEXT;

-- Older databases may still have UUID branch IDs. This staging table follows the
-- deployed branches.id type (text) and keeps existing UUID values as text.
ALTER TABLE public.student_legacy
  DROP CONSTRAINT IF EXISTS student_legacy_branch_id_fkey;
ALTER TABLE public.student_legacy
  ALTER COLUMN branch_id TYPE TEXT USING branch_id::text;
UPDATE public.student_legacy AS legacy
   SET branch_id = NULL
 WHERE branch_id IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM public.branches AS branch WHERE branch.id = legacy.branch_id
   );
ALTER TABLE public.student_legacy
  ADD CONSTRAINT student_legacy_branch_id_fkey
  FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_legacy_original_id
  ON public.student_legacy (original_id);
DROP INDEX IF EXISTS public.idx_student_legacy_mobile;
DROP INDEX IF EXISTS public.idx_student_legacy_name;
DROP INDEX IF EXISTS public.idx_student_legacy_enrollment;

-- Keep a temporary link while converting; the durable source ID is stored on
-- students so staging rows can be removed without making re-imports duplicate.
ALTER TABLE public.student_legacy
  ADD COLUMN IF NOT EXISTS student_id TEXT;

-- Canonicalize valid Indian numbers from older CSV imports so they match the
-- phone number used by the student sign-in flow. Leave invalid source values
-- untouched for an administrator to correct.
UPDATE public.students AS student
   SET phone = CASE
     WHEN length(regexp_replace(student.phone, '\D', '', 'g')) = 10
       THEN regexp_replace(student.phone, '\D', '', 'g')
     WHEN length(regexp_replace(student.phone, '\D', '', 'g')) = 12
       AND left(regexp_replace(student.phone, '\D', '', 'g'), 2) = '91'
       THEN right(regexp_replace(student.phone, '\D', '', 'g'), 10)
     ELSE student.phone
   END
 WHERE student.is_legacy_import
   AND (
     length(regexp_replace(student.phone, '\D', '', 'g')) = 10
     OR (
       length(regexp_replace(student.phone, '\D', '', 'g')) = 12
       AND left(regexp_replace(student.phone, '\D', '', 'g'), 2) = '91'
     )
   );

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_phone_unique
  ON public.students (
   (CASE
     WHEN regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') ~ '^91[0-9]{10}$'
       THEN right(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10)
     ELSE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')
   END)
  )
  WHERE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') ~ '^([0-9]{10}|91[0-9]{10})$';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.student_legacy'::regclass
       AND conname = 'student_legacy_student_id_fkey'
  ) THEN
    ALTER TABLE public.student_legacy
      ADD CONSTRAINT student_legacy_student_id_fkey
      FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE SET NULL;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_legacy_student_id
  ON public.student_legacy (student_id)
  WHERE student_id IS NOT NULL;
UPDATE public.students AS student
   SET is_legacy_import = TRUE,
       legacy_original_id = COALESCE(student.legacy_original_id, legacy.original_id),
       legacy_course_label = COALESCE(
         student.legacy_course_label,
         NULLIF(concat_ws(' / ', legacy.long_course, legacy.short_course), '')
       ),
       legacy_branch_label = COALESCE(
         student.legacy_branch_label,
         CASE WHEN student.branch_id IS NULL THEN legacy.raw_branch_s END
       ),
       legacy_enrollment_time = COALESCE(student.legacy_enrollment_time, legacy.enrollment_time)
  FROM public.student_legacy AS legacy
 WHERE legacy.student_id = student.id
   AND (
     student.is_legacy_import = FALSE
     OR student.legacy_original_id IS NULL
     OR student.legacy_course_label IS NULL
     OR student.legacy_branch_label IS NULL
     OR student.legacy_enrollment_time IS NULL
   );

-- A source course is historical data, not an active enrollment. Keep the
-- original label separately and clear auto-matched slugs unless a real fee
-- record already exists for that course. This one-time migration is an
-- institute-level correction, so briefly disable only the student-edit guard;
-- the surrounding transaction restores it if any part of the migration fails.
ALTER TABLE public.students DISABLE TRIGGER trg_guard_student_columns;

UPDATE public.students AS student
   SET legacy_course_label = COALESCE(student.legacy_course_label, course.name),
       course_slug = NULL
  FROM public.courses AS course
 WHERE student.is_legacy_import
   AND student.course_slug = course.slug
   AND NOT EXISTS (
     SELECT 1
       FROM public.fees AS fee
      WHERE fee.student_id = student.id
        AND fee.course_slug = student.course_slug
   );

ALTER TABLE public.students ENABLE TRIGGER trg_guard_student_columns;

CREATE INDEX IF NOT EXISTS idx_students_legacy_import
  ON public.students (is_legacy_import);

CREATE OR REPLACE FUNCTION public.normalize_student_legacy_csv_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  branch_value TEXT;
  date_value TEXT;
  time_value TEXT;
BEGIN
  IF NEW.first_name_s IS NULL
     AND NEW.sur_name_s IS NULL
     AND NEW.father_name_s IS NULL
     AND NEW.branch_s IS NULL
     AND NEW.mobile_no_s IS NULL
     AND NEW.long_s IS NULL
     AND NEW.short_s IS NULL
     AND NEW.time_s IS NULL THEN
    RETURN NEW;
  END IF;

  NEW.original_id := COALESCE(NEW.original_id, NEW.id::text);
  NEW.first_name := NULLIF(btrim(NEW.first_name_s), '');
  NEW.sur_name := NULLIF(btrim(NEW.sur_name_s), '');
  NEW.father_name := NULLIF(btrim(NEW.father_name_s), '');
  NEW.mobile_no := NULLIF(btrim(NEW.mobile_no_s), '');
  NEW.long_course := NULLIF(btrim(NEW.long_s), '');
  NEW.short_course := NULLIF(btrim(NEW.short_s), '');
  NEW.raw_branch_s := NULLIF(btrim(NEW.branch_s), '');
  NEW.raw_long_s := NULLIF(btrim(NEW.long_s), '');
  NEW.raw_short_s := NULLIF(btrim(NEW.short_s), '');

  branch_value := NULLIF(btrim(NEW.branch_s), '');
  IF branch_value IS NOT NULL THEN
    SELECT branch.id
      INTO NEW.branch_id
      FROM public.branches AS branch
     WHERE lower(branch.name) = lower(branch_value)
        OR lower(COALESCE(branch.tag, '')) = lower(branch_value)
        OR (branch_value = '1' AND branch.is_primary)
     ORDER BY branch.is_primary DESC
     LIMIT 1;
  END IF;

  date_value := split_part(btrim(NEW.time_s), ' ', 1);
  time_value := split_part(btrim(NEW.time_s), ' ', 2);
  IF NULLIF(btrim(NEW.time_s), '') IS NULL THEN
    NEW.enrollment_time := NULL;
  ELSIF btrim(NEW.time_s) ~ '^[0-9]{2}-[0-9]{2}-[0-9]{4} [0-9]{2}:[0-9]{2}$' THEN
    NEW.enrollment_time := make_timestamptz(
      split_part(date_value, '-', 3)::integer,
      split_part(date_value, '-', 2)::integer,
      split_part(date_value, '-', 1)::integer,
      split_part(time_value, ':', 1)::integer,
      split_part(time_value, ':', 2)::integer,
      0,
      'Asia/Kolkata'
    );
  ELSE
    RAISE EXCEPTION 'Invalid legacy student time value: %', NEW.time_s;
  END IF;

  PERFORM setval(
    pg_get_serial_sequence('public.student_legacy', 'id'),
    GREATEST(
      NEW.id,
      COALESCE((SELECT MAX(existing.id) FROM public.student_legacy AS existing), 0)
    ),
    true
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_student_legacy_csv_row ON public.student_legacy;
CREATE TRIGGER normalize_student_legacy_csv_row
  BEFORE INSERT OR UPDATE OF first_name_s, sur_name_s, father_name_s, branch_s,
    mobile_no_s, long_s, short_s, time_s
  ON public.student_legacy
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_student_legacy_csv_row();

ALTER TABLE public.student_legacy ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read student_legacy" ON public.student_legacy;
CREATE POLICY "Admins read student_legacy" ON public.student_legacy
  FOR SELECT TO authenticated USING (public.is_admin());

GRANT SELECT ON TABLE public.student_legacy TO authenticated;
GRANT ALL ON TABLE public.student_legacy TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.student_legacy_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.convert_one_legacy_student(p_legacy_id BIGINT)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  legacy_row public.student_legacy%ROWTYPE;
  new_student_id TEXT;
  enrollment_year INTEGER;
  existing_student_id TEXT;
BEGIN
  SELECT *
    INTO legacy_row
    FROM public.student_legacy
   WHERE id = p_legacy_id
     AND student_id IS NULL
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF legacy_row.original_id IS NOT NULL THEN
    SELECT student.id
      INTO existing_student_id
      FROM public.students AS student
     WHERE student.legacy_original_id = legacy_row.original_id
     LIMIT 1;

    IF existing_student_id IS NOT NULL THEN
      UPDATE public.student_legacy
         SET student_id = existing_student_id
       WHERE id = legacy_row.id;
      RETURN TRUE;
    END IF;
  END IF;

  enrollment_year := CASE
    WHEN legacy_row.enrollment_time IS NULL THEN EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER
    ELSE EXTRACT(YEAR FROM timezone('Asia/Kolkata', legacy_row.enrollment_time))::INTEGER
  END;

  LOOP
    new_student_id := public.next_student_code(enrollment_year);
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.students AS student WHERE student.id = new_student_id
    );
  END LOOP;

  INSERT INTO public.students (
    id,
    full_name,
    phone,
    father_name,
    branch_id,
    course_slug,
    enrollment_date,
    status,
    is_legacy_import,
    legacy_original_id,
    legacy_course_label,
    legacy_branch_label,
    legacy_enrollment_time
  )
  VALUES (
    new_student_id,
    COALESCE(
      NULLIF(btrim(concat_ws(' ', NULLIF(btrim(legacy_row.first_name), ''),
                                  NULLIF(btrim(legacy_row.sur_name), ''))), ''),
      ''
    ),
    CASE
      WHEN length(regexp_replace(COALESCE(legacy_row.mobile_no, ''), '\D', '', 'g')) = 10
        THEN regexp_replace(legacy_row.mobile_no, '\D', '', 'g')
      WHEN length(regexp_replace(COALESCE(legacy_row.mobile_no, ''), '\D', '', 'g')) = 12
        AND left(regexp_replace(legacy_row.mobile_no, '\D', '', 'g'), 2) = '91'
        THEN right(regexp_replace(legacy_row.mobile_no, '\D', '', 'g'), 10)
      ELSE COALESCE(legacy_row.mobile_no, '')
    END,
    NULLIF(btrim(legacy_row.father_name), ''),
    legacy_row.branch_id,
    NULL,
    CASE
      WHEN legacy_row.enrollment_time IS NULL THEN NULL
      ELSE timezone('Asia/Kolkata', legacy_row.enrollment_time)::DATE
    END,
    NULL,
    TRUE,
    legacy_row.original_id,
    NULLIF(concat_ws(' / ', legacy_row.long_course, legacy_row.short_course), ''),
    CASE
      WHEN legacy_row.branch_id IS NULL
        THEN COALESCE(legacy_row.raw_branch_s, legacy_row.branch_s)
    END,
    legacy_row.enrollment_time
  );

  UPDATE public.student_legacy
     SET student_id = new_student_id
   WHERE id = legacy_row.id
     AND student_id IS NULL;

  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.convert_legacy_students()
RETURNS INTEGER
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  legacy_id BIGINT;
  converted_count INTEGER := 0;
BEGIN
  FOR legacy_id IN
    SELECT id
      FROM public.student_legacy
     WHERE student_id IS NULL
     ORDER BY id
  LOOP
    IF public.convert_one_legacy_student(legacy_id) THEN
      converted_count := converted_count + 1;
    END IF;
  END LOOP;

  RETURN converted_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_convert_legacy_student()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.convert_one_legacy_student(NEW.id) THEN
    RAISE EXCEPTION 'Legacy student row % was not converted.', NEW.id;
  END IF;

  DELETE FROM public.student_legacy
   WHERE id = NEW.id
     AND student_id IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Converted legacy student staging row % could not be removed.', NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS auto_convert_legacy_student ON public.student_legacy;
CREATE TRIGGER auto_convert_legacy_student
  AFTER INSERT OR UPDATE
  ON public.student_legacy
  FOR EACH ROW
  WHEN (NEW.student_id IS NULL)
  EXECUTE FUNCTION public.auto_convert_legacy_student();

REVOKE ALL ON FUNCTION public.convert_one_legacy_student(BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.convert_legacy_students() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.auto_convert_legacy_student() FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.convert_one_legacy_student(BIGINT) OWNER TO postgres;
ALTER FUNCTION public.convert_legacy_students() OWNER TO postgres;
ALTER FUNCTION public.auto_convert_legacy_student() OWNER TO postgres;

-- Backfill existing staging rows once, then remove their duplicate CSV data.
-- Future imports convert and delete each row in the same database transaction.
SELECT public.convert_legacy_students();
DELETE FROM public.student_legacy
 WHERE student_id IS NOT NULL;

COMMENT ON TABLE public.student_legacy IS
  'Temporary CSV staging for legacy student conversion. Rows are removed after successful conversion.';

NOTIFY pgrst, 'reload schema';

