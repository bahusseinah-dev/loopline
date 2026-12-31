# قاعدة البيانات (ERD) — Loopline v1

> الحالة: معتمد · 2026-12-26 · المخرج 7 من Sprint 0

31 جدولًا تغطي الإصدار الأول. كل جدول مكتوب معه مصدره من الـ Stories والقرارات.

## قواعد عامة

- **عزل الشركات:** كل جدول مملوك لشركة فيه `tenant_id` يشير إلى `companies` (القرار 9). الجداول التي دونه: بيانات الحساب، وجداول المنصة (`emails` و`guide_views` و`error_logs`)، و`companies` نفسها، و`task_statuses` لأن الأعمدة ثابتة لكل الشركات في الإصدار الأول.
- **المعرّفات** `uuid` من الإصدار 7 يولّدها الخادم: مرتبة زمنيًا، ولا تكشف عدد السجلات.
- **الحالات** `text` مع قيد يحدد القيم، بالأسماء نفسها في `state-machines.md`. إضافة قيمة لاحقًا أسهل من نوع `enum`.
- **الأوقات** كلها `timestamptz`.
- **لا شيء له تاريخ يُحذف:** العضوية والفريق وربط المشروع تنتهي بتاريخ (`ended_at`، `left_at`، `unlinked_at`)، والعناصر والمهام تُحذف حذفًا ناعمًا (`deleted_at`، القرار 115)، لأن سجل تغييراتها لا يُحذف (القرار 93).
- **السجلات تُضاف فقط:** `change_log` و`activity_log` عليهما Trigger يرفض `UPDATE` و`DELETE` (القرار 93).

### كيف يُقرأ الرسم

الترميز Crow's Foot: `||` واحد إجباري، و`o|` واحد أو لا شيء، و`o{` صفر أو أكثر. والكلمة على الخط اسم العمود الذي يربط الجدولين.

## المخطط العام

الجداول الأساسية وعلاقاتها، دون أعمدة.

```mermaid
erDiagram
    users ||--o{ memberships : user_id
    teams ||--o{ team_members : team_id
    memberships ||--o{ team_members : membership_id
    memberships |o--o{ projects : lead_id
    projects ||--o{ project_teams : project_id
    teams ||--o{ project_teams : team_id
    projects ||--o{ backlog_items : project_id
    backlog_items ||--o{ tasks : item_id
    memberships |o--o{ tasks : assignee_id
    tasks ||--o{ task_requests : task_id
    memberships ||--o{ task_requests : requested_by
    projects ||--o{ sprints : project_id
    teams ||--o{ sprints : team_id
    sprints ||--o{ sprint_items : sprint_id
    backlog_items ||--o{ sprint_items : item_id
    companies ||--o{ projects : tenant_id
    companies ||--o{ teams : tenant_id
```

## 1. الحسابات والمنصة

بيانات الشخص نفسه، قبل أي شركة ومعها. لا `tenant_id` هنا لأن الحساب ملك صاحبه (S2.6).

```mermaid
erDiagram
    users {
        uuid id PK
        text email
        timestamptz email_verified_at
        text password_hash
        text name
        text avatar_url
        text locale
        boolean is_system_admin
        uuid last_company_id FK
        timestamptz profile_completed_at
        timestamptz created_at
    }
    user_identities {
        uuid id PK
        uuid user_id FK
        text provider
        text provider_user_id
        timestamptz created_at
    }
    user_specialties {
        uuid user_id PK, FK
        text specialty PK
    }
    trusted_devices {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        timestamptz last_used_at
        timestamptz created_at
    }
    sessions {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }
    sign_up_attempts {
        uuid id PK
        text token_hash UK
        text email
        text name
        text password_hash
        text locale
        timestamptz expires_at
        timestamptz created_at
    }
    sign_in_attempts {
        uuid id PK
        text token_hash UK
        uuid user_id FK
        timestamptz expires_at
        timestamptz created_at
    }
    password_reset_attempts {
        uuid id PK
        text token_hash UK
        text email
        text locale
        timestamptz expires_at
        timestamptz created_at
    }
    verification_codes {
        uuid id PK
        uuid user_id FK
        uuid sign_up_attempt_id FK
        uuid password_reset_attempt_id FK
        uuid email_id FK
        text purpose
        text code_hash
        int failed_attempts
        timestamptz expires_at
        timestamptz used_at
        timestamptz created_at
    }
    emails {
        uuid id PK
        text to_email
        text template
        text status
        int attempts
        text last_error
        timestamptz sent_at
        timestamptz created_at
    }
    guide_views {
        uuid id PK
        uuid user_id FK
        text section
        text source_screen
        timestamptz created_at
    }
    error_logs {
        uuid id PK
        uuid user_id FK
        text method
        text path
        text message
        text stack
        text fingerprint
        timestamptz created_at
    }
    users ||--o{ user_identities : user_id
    users ||--o{ user_specialties : user_id
    users ||--o{ trusted_devices : user_id
    users ||--o{ sessions : user_id
    users ||--o{ sign_in_attempts : user_id
    users |o--o{ verification_codes : user_id
    sign_up_attempts |o--o{ verification_codes : sign_up_attempt_id
    password_reset_attempts |o--o{ verification_codes : password_reset_attempt_id
    emails ||--o{ verification_codes : email_id
    users ||--o{ guide_views : user_id
    users |o--o{ error_logs : user_id
```

### `users` — الحسابات

المصدر: S1.1–S1.7، S10.4

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `email` | text | إجباري | فريد دون اعتبار حالة الأحرف (القرار 33) |
| `email_verified_at` | timestamptz |  | فارغ = الإيميل غير مؤكد. التسجيل بكلمة مرور يُنشئ الحساب مؤكدًا (القرار 139) |
| `password_hash` | text |  | فارغ لمن يدخل بـ Google أو GitHub فقط |
| `name` | text | إجباري |  |
| `avatar_url` | text |  |  |
| `locale` | text | إجباري؛ القيم: `ar`، `en` | لغة الواجهة والإشعارات والإيميلات (القرار 90) |
| `is_system_admin` | boolean | إجباري؛ افتراضي `false` | مدير النظام (القرار 90) |
| `last_company_id` | uuid | FK → `companies` | آخر شركة استُخدمت (S2.8) |
| `profile_completed_at` | timestamptz |  | فارغ = لم يحفظ الاسم والتخصصات بعد (القرار 133) |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `UNIQUE INDEX (lower(email))`

### `user_identities` — حسابات Google وGitHub المربوطة

المصدر: S1.1، S1.2

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `user_id` | uuid | FK → `users`؛ إجباري |  |
| `provider` | text | إجباري؛ القيم: `google`، `github` |  |
| `provider_user_id` | text | إجباري | معرّف الشخص عند المزوّد |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `UNIQUE (provider, provider_user_id)`
- `UNIQUE (user_id, provider)`

### `user_specialties` — تخصصات الشخص

المصدر: S1.7، القرار 35

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `user_id` | uuid | PK؛ FK → `users` |  |
| `specialty` | text | PK؛ القيم: `frontend`، `backend`، `database`، `mobile` | شارة Full-stack تُحسب ولا تُخزَّن؛ ولا صفوف لمن اختار «لا أبرمج» (القرار 134) |

### `trusted_devices` — الأجهزة المعروفة

المصدر: S1.4

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `user_id` | uuid | FK → `users`؛ إجباري |  |
| `token_hash` | text | فريد؛ إجباري |  |
| `last_used_at` | timestamptz | إجباري؛ افتراضي `now()` | بعد سنة دون استخدام يُعدّ الجهاز جديدًا (القرار 144) |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

### `sessions` — الجلسات المفتوحة

المصدر: S1.1، S1.5، S1.6

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `user_id` | uuid | FK → `users`؛ إجباري |  |
| `token_hash` | text | فريد؛ إجباري |  |
| `expires_at` | timestamptz | إجباري |  |
| `revoked_at` | timestamptz |  | عند الخروج، أو إعادة تعيين كلمة المرور، أو تغييرها من متصفح آخر (القرار 154)، أو عند دخول جديد في المتصفح نفسه (القرار 144) |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (user_id)`

### `sign_up_attempts` — محاولات التسجيل

المصدر: S1.3، القرار 139

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `token_hash` | text | فريد؛ إجباري | المتصفح يحمل الرمز المميز في cookie، وهنا تشفيره فقط |
| `email` | text | إجباري | ليس فريدًا: لكل شخص محاولته ولو كان الإيميل نفسه |
| `name` | text | إجباري |  |
| `password_hash` | text | إجباري | ينتقل إلى `users` بعد الرمز الصحيح |
| `locale` | text | إجباري؛ القيم: `ar`، `en` |  |
| `expires_at` | timestamptz | إجباري | بعد ساعة |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- كل تسجيل جديد يحذف المحاولات التي انتهت قبل أكثر من يوم، مع رموزها وإيميلاتها.

### `sign_in_attempts` — محاولات الدخول من جهاز جديد

المصدر: S1.4، القرار 144

من كتب كلمة مرور صحيحة وبقي عليه الرمز. الصف لا يفتح شيئًا وحده، وليس جلسة.

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `token_hash` | text | فريد؛ إجباري | المتصفح يحمل الرمز المميز في cookie، وهنا تشفيره فقط |
| `user_id` | uuid | FK → `users`؛ إجباري |  |
| `expires_at` | timestamptz | إجباري | بعد ساعة |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (user_id)`
- الرمز نفسه في `verification_codes` ويتبع المستخدم لا المحاولة، فيعمل مع أي محاولة مفتوحة له.
- المحاولة تُحذف بعد الرمز الصحيح، وكل دخول من جهاز جديد يحذف محاولات المستخدم نفسه المنتهية.

### `password_reset_attempts` — محاولات إعادة تعيين كلمة المرور

المصدر: S1.5، القرار 153

من نسي كلمة المرور وبقي عليه الرمز وكلمة المرور الجديدة. لا يذكر الصف إن كان للإيميل حساب أم لا.

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `token_hash` | text | فريد؛ إجباري | المتصفح يحمل الرمز المميز في cookie، وهنا تشفيره فقط |
| `email` | text | إجباري | كما كتبه الشخص. ليس فريدًا: لكل طلب محاولته |
| `locale` | text | إجباري؛ القيم: `ar`، `en` | لغة الصفحة، للإيميل الذي ليس له حساب |
| `expires_at` | timestamptz | إجباري | بعد ساعة، أو عند استخدام رمزها |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- كل طلب جديد يحذف المحاولات التي انتهت قبل أكثر من يوم، مع رموزها وإيميلاتها.

### `verification_codes` — رموز التحقق

المصدر: S1.3–S1.5، القرارات 28 و138 و139 و153

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `user_id` | uuid | FK → `users` | لرموز الجهاز الجديد فقط |
| `sign_up_attempt_id` | uuid | FK → `sign_up_attempts` | لرموز التسجيل فقط، لأن الحساب لم يُنشأ بعد |
| `password_reset_attempt_id` | uuid | FK → `password_reset_attempts` | لرموز إعادة تعيين كلمة المرور فقط، لأن الإيميل قد لا يكون له حساب |
| `email_id` | uuid | FK → `emails`؛ إجباري | الإيميل الذي حمل الرمز؛ حالته تحدد متى يُسمح برمز جديد (القرار 138) |
| `purpose` | text | إجباري؛ القيم: `sign_up`، `new_device`، `password_reset` |  |
| `code_hash` | text | إجباري | الرمز لا يُخزَّن كما هو |
| `failed_attempts` | int | إجباري؛ افتراضي `0` | 5 محاولات تُلغي الرمز |
| `expires_at` | timestamptz | إجباري | بعد 10 دقائق |
| `used_at` | timestamptz |  |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (user_id, purpose)`
- `INDEX (sign_up_attempt_id)`
- `INDEX (password_reset_attempt_id)`
- `CHECK`: لكل رمز صاحب واحد حسب غرضه: `sign_up` له `sign_up_attempt_id`، و`new_device` له `user_id`، و`password_reset` له `password_reset_attempt_id`، والعمودان الآخران فارغان

### `emails` — الإيميلات المرسلة

المصدر: S9.3

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `to_email` | text | إجباري |  |
| `template` | text | إجباري | نوع الإيميل؛ لا يُخزَّن الرمز هنا |
| `status` | text | إجباري؛ افتراضي `'pending'`؛ القيم: `pending`، `sent`، `failed` |  |
| `attempts` | int | إجباري؛ افتراضي `0` | حتى 3 محاولات (القرار 84) |
| `last_error` | text |  |  |
| `sent_at` | timestamptz |  |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` | منه يُحسب حد الإيميلات لكل عنوان (القرار 141) |

- `INDEX (lower(to_email), created_at)`

### `guide_views` — استخدام الدليل

المصدر: S10.3، القرار 88

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `user_id` | uuid | FK → `users`؛ إجباري |  |
| `section` | text | إجباري |  |
| `source_screen` | text |  | فارغ = من صفحة الدليل نفسها |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (section)`

### `error_logs` — أخطاء الخادم

المصدر: S12.4، القرار 99

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `user_id` | uuid | FK → `users` |  |
| `method` | text | إجباري |  |
| `path` | text | إجباري |  |
| `message` | text | إجباري |  |
| `stack` | text |  |  |
| `fingerprint` | text | إجباري | يجمع الخطأ المتكرر ليُعدّ |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (fingerprint, created_at)`

## 2. الشركة والفرق

من ينتمي إلى أين، وبأي دور وصلاحية.

```mermaid
erDiagram
    companies {
        uuid id PK
        text name
        timestamptz created_at
    }
    memberships {
        uuid id PK
        uuid tenant_id FK
        uuid user_id FK
        text role
        timestamptz started_at
        timestamptz ended_at
    }
    teams {
        uuid id PK
        uuid tenant_id FK
        text name
        int task_limit
        timestamptz archived_at
        timestamptz created_at
    }
    team_members {
        uuid id PK
        uuid tenant_id FK
        uuid team_id FK
        uuid membership_id FK
        text role
        timestamptz joined_at
        timestamptz left_at
    }
    permission_grants {
        uuid id PK
        uuid tenant_id FK
        uuid membership_id FK
        text permission
        uuid team_id FK
        uuid granted_by FK
        timestamptz granted_at
        uuid revoked_by FK
        timestamptz revoked_at
    }
    invitations {
        uuid id PK
        uuid tenant_id FK
        text email
        text role
        uuid team_id FK
        text message
        text token_hash UK
        text status
        uuid invited_by FK
        timestamptz expires_at
        timestamptz responded_at
        timestamptz created_at
    }
    teams ||--o{ team_members : team_id
    memberships ||--o{ team_members : membership_id
    memberships ||--o{ permission_grants : membership_id
    teams |o--o{ permission_grants : team_id
    memberships ||--o{ permission_grants : granted_by
    memberships |o--o{ permission_grants : revoked_by
    teams |o--o{ invitations : team_id
    memberships ||--o{ invitations : invited_by
    companies ||--o{ memberships : tenant_id
    companies ||--o{ teams : tenant_id
```

### `companies` — الشركات

المصدر: S2.1

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK | هو `tenant_id` في كل الجداول الأخرى |
| `name` | text | إجباري |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

### `memberships` — عضوية شخص في شركة

المصدر: S2.1، S2.3، S2.6–S2.9

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK | كل عمل داخل الشركة يشير إلى العضوية لا إلى الحساب |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `user_id` | uuid | FK → `users`؛ إجباري |  |
| `role` | text | إجباري؛ القيم: `ceo`، `employee` |  |
| `started_at` | timestamptz | إجباري؛ افتراضي `now()` | عند منشئ الشركة يساوي `companies.created_at`، وبه يُعرف من أنشأها (القرار 149) |
| `ended_at` | timestamptz |  | فارغ = عضوية فعّالة؛ والعائد يأخذ عضوية جديدة |

- `UNIQUE INDEX (tenant_id, user_id) WHERE ended_at IS NULL`
- `INDEX (user_id)`

### `teams` — الفرق

المصدر: S3.1، S3.6، S7.7

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `name` | text | إجباري |  |
| `task_limit` | int |  | حد المهام لكل مطوّر؛ فارغ = ملغى (القراران 71 و74) |
| `archived_at` | timestamptz |  |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `CHECK (task_limit >= 1)`
- `INDEX (tenant_id)`
- `UNIQUE INDEX (tenant_id, lower(name)) WHERE archived_at IS NULL` (القرار 161)

### `team_members` — أعضاء الفرق والسكرام ماستر

المصدر: S3.2، S3.3

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `team_id` | uuid | FK → `teams`؛ إجباري |  |
| `membership_id` | uuid | FK → `memberships`؛ إجباري |  |
| `role` | text | إجباري؛ افتراضي `'developer'`؛ القيم: `scrum_master`، `developer` | الدور هنا يضمن أن السكرام ماستر عضو في الفريق (القرار 45) |
| `joined_at` | timestamptz | إجباري؛ افتراضي `now()` |  |
| `left_at` | timestamptz |  | فارغ = عضو حالي |

- `UNIQUE INDEX (team_id, membership_id) WHERE left_at IS NULL`
- `UNIQUE INDEX (team_id) WHERE role = 'scrum_master' AND left_at IS NULL`
- `INDEX (membership_id)`

### `permission_grants` — منح الصلاحيات

المصدر: S2.10، S3.4، القرار 41

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `membership_id` | uuid | FK → `memberships`؛ إجباري | من مُنح |
| `permission` | text | إجباري؛ القيم: `invite_members`، `split_items` |  |
| `team_id` | uuid | FK → `teams` | للتقسيم فقط؛ الدعوة على مستوى الشركة |
| `granted_by` | uuid | FK → `memberships`؛ إجباري |  |
| `granted_at` | timestamptz | إجباري؛ افتراضي `now()` |  |
| `revoked_by` | uuid | FK → `memberships` |  |
| `revoked_at` | timestamptz |  | فارغ = سارية |

- `CHECK ((permission = 'split_items') = (team_id IS NOT NULL))`
- `UNIQUE INDEX (membership_id, permission, team_id) NULLS NOT DISTINCT WHERE revoked_at IS NULL`

### `invitations` — الدعوات

المصدر: S2.2–S2.4

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `email` | text | إجباري |  |
| `role` | text | إجباري؛ افتراضي `'employee'`؛ القيم: `ceo`، `employee` |  |
| `team_id` | uuid | FK → `teams` | اختياري |
| `message` | text |  | رسالة الداعي |
| `token_hash` | text | فريد؛ إجباري | يتغيّر عند إعادة الإرسال فيبطل الرابط القديم |
| `status` | text | إجباري؛ افتراضي `'pending'`؛ القيم: `pending`، `accepted`، `declined`، `cancelled` | «منتهية» تُحسب من `expires_at` |
| `invited_by` | uuid | FK → `memberships`؛ إجباري |  |
| `expires_at` | timestamptz | إجباري | بعد 7 أيام |
| `responded_at` | timestamptz |  | وقت القبول أو الرفض أو الإلغاء (القرار 177) |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `UNIQUE INDEX (tenant_id, lower(email)) WHERE status = 'pending'`

## 3. المشاريع والـ Backlog

ما المطلوب بناؤه، وبأي ترتيب، ومن يعمل عليه.

```mermaid
erDiagram
    projects {
        uuid id PK
        uuid tenant_id FK
        text key
        text name
        text description
        text status
        uuid lead_id FK
        uuid received_by FK
        boolean is_confidential
        int sprint_weeks
        int last_number
        timestamptz ended_at
        timestamptz created_at
    }
    project_teams {
        uuid id PK
        uuid tenant_id FK
        uuid project_id FK
        uuid team_id FK
        timestamptz linked_at
        timestamptz unlinked_at
    }
    backlog_items {
        uuid id PK
        uuid tenant_id FK
        uuid project_id FK
        int number
        text type
        text title
        text description
        text steps_to_reproduce
        text expected_result
        text actual_result
        text status
        int points
        text rank
        uuid created_by FK
        timestamptz deleted_at
        timestamptz created_at
        timestamptz updated_at
    }
    acceptance_criteria {
        uuid id PK
        uuid tenant_id FK
        uuid item_id FK
        text text
        int position
    }
    task_statuses {
        text key PK
        text name_ar
        text name_en
        int position
        boolean on_board
    }
    tasks {
        uuid id PK
        uuid tenant_id FK
        uuid item_id FK
        int number
        text title
        text description
        text specialty
        text status FK
        uuid assignee_id FK
        timestamptz started_at
        uuid created_by FK
        timestamptz deleted_at
        timestamptz created_at
        timestamptz updated_at
    }
    task_requests {
        uuid id PK
        uuid tenant_id FK
        uuid task_id FK
        uuid requested_by FK
        text status
        text reason
        uuid decided_by FK
        timestamptz decided_at
        timestamptz created_at
    }
    comments {
        uuid id PK
        uuid tenant_id FK
        uuid item_id FK
        uuid task_id FK
        uuid author_id FK
        text body
        timestamptz edited_at
        timestamptz created_at
    }
    projects ||--o{ project_teams : project_id
    projects ||--o{ backlog_items : project_id
    backlog_items ||--o{ acceptance_criteria : item_id
    backlog_items ||--o{ tasks : item_id
    task_statuses ||--o{ tasks : status
    tasks ||--o{ task_requests : task_id
    backlog_items |o--o{ comments : item_id
    tasks |o--o{ comments : task_id
```

### `projects` — المشاريع

المصدر: S4.1–S4.6، S6.7

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `key` | text | إجباري | رمز قصير مثل `SHOP`، يظهر في `SHOP-12` |
| `name` | text | إجباري |  |
| `description` | text |  |  |
| `status` | text | إجباري؛ افتراضي `'active'`؛ القيم: `active`، `ended` |  |
| `lead_id` | uuid | FK → `memberships` | فارغ = المدير التنفيذي يقوم بالدور (القرار 54) |
| `received_by` | uuid | FK → `memberships`؛ إجباري | المدير الذي استلمه من الزبون (القرار 53) |
| `is_confidential` | boolean | إجباري؛ افتراضي `false` | حقل مجهّز دون واجهة (القرار 53) |
| `sprint_weeks` | int | إجباري؛ افتراضي `2` | من 1 إلى 4 (القرار 62) |
| `last_number` | int | إجباري؛ افتراضي `0` | آخر رقم أُعطي لعنصر أو مهمة |
| `ended_at` | timestamptz |  |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `CHECK (sprint_weeks BETWEEN 1 AND 4)`
- `UNIQUE (tenant_id, key)`

### `project_teams` — ربط الفريق بالمشروع

المصدر: S4.3، القرار 22

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `project_id` | uuid | FK → `projects`؛ إجباري |  |
| `team_id` | uuid | FK → `teams`؛ إجباري |  |
| `linked_at` | timestamptz | إجباري؛ افتراضي `now()` |  |
| `unlinked_at` | timestamptz |  | فارغ = الربط الحالي |

- `UNIQUE INDEX (project_id) WHERE unlinked_at IS NULL`
- `UNIQUE INDEX (team_id) WHERE unlinked_at IS NULL`

### `backlog_items` — الـ Stories والـ Bugs

المصدر: S5.1–S5.8، القرار 56

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `project_id` | uuid | FK → `projects`؛ إجباري |  |
| `number` | int | إجباري | رقم داخل المشروع |
| `type` | text | إجباري؛ القيم: `story`، `bug` |  |
| `title` | text | إجباري |  |
| `description` | text |  |  |
| `steps_to_reproduce` | text |  | للـ Bug |
| `expected_result` | text |  | للـ Bug |
| `actual_result` | text |  | للـ Bug |
| `status` | text | إجباري؛ افتراضي `'unestimated'`؛ القيم: `unestimated`، `estimated`، `in_sprint`، `ready_for_acceptance`، `accepted` |  |
| `points` | int |  | 1، 2، 3، 5، 8، 13 |
| `rank` | text | إجباري | الترتيب؛ السحب والإفلات يغيّر صفًا واحدًا فقط |
| `created_by` | uuid | FK → `memberships`؛ إجباري |  |
| `deleted_at` | timestamptz |  | حذف ناعم ليبقى سجله |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |
| `updated_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `CHECK (points IN (1, 2, 3, 5, 8, 13))`
- `CHECK ((status = 'unestimated') = (points IS NULL))`
- `UNIQUE (project_id, number)`
- `UNIQUE (project_id, rank)`

### `acceptance_criteria` — معايير القبول

المصدر: S5.1

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `item_id` | uuid | FK → `backlog_items`؛ إجباري |  |
| `text` | text | إجباري |  |
| `position` | int | إجباري |  |

- `INDEX (item_id, position)`

### `task_statuses` — أعمدة اللوحة

المصدر: S6.3، القرار 63

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `key` | text | PK | `todo`، `in_progress`، `in_review`، `done`، `cancelled` |
| `name_ar` | text | إجباري |  |
| `name_en` | text | إجباري |  |
| `position` | int | إجباري |  |
| `on_board` | boolean | إجباري؛ افتراضي `true` | `cancelled` ليست عمودًا |

### `tasks` — المهام

المصدر: S5.5، S6.4، S7.4–S7.6

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `item_id` | uuid | FK → `backlog_items`؛ إجباري |  |
| `number` | int | إجباري | من عدّاد المشروع نفسه |
| `title` | text | إجباري |  |
| `description` | text |  |  |
| `specialty` | text | إجباري؛ القيم: `frontend`، `backend`، `database`، `mobile`، `general` | القرار 36 |
| `status` | text | FK → `task_statuses`؛ إجباري؛ افتراضي `'todo'` |  |
| `assignee_id` | uuid | FK → `memberships` | فارغ = بلا مسؤول |
| `started_at` | timestamptz |  | أول مرة بدأت؛ بعدها لا تُحذف (القرار 60) |
| `created_by` | uuid | FK → `memberships`؛ إجباري |  |
| `deleted_at` | timestamptz |  | حذف ناعم ليبقى سجلها |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |
| `updated_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (item_id)`
- `INDEX (assignee_id, status)`

### `task_requests` — طلبات المهام

المصدر: S7.1–S7.3، القرارات 68–74

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `task_id` | uuid | FK → `tasks`؛ إجباري |  |
| `requested_by` | uuid | FK → `memberships`؛ إجباري |  |
| `status` | text | إجباري؛ افتراضي `'pending'`؛ القيم: `pending`، `approved`، `rejected`، `withdrawn`، `cancelled` |  |
| `reason` | text |  | سبب الرفض أو الإلغاء |
| `decided_by` | uuid | FK → `memberships` | فارغ إذا قرر النظام |
| `decided_at` | timestamptz |  |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `CHECK (status <> 'rejected' OR reason IS NOT NULL)`
- `UNIQUE INDEX (task_id, requested_by) WHERE status = 'pending'`
- `INDEX (requested_by, status)`

### `comments` — التعليقات

المصدر: S5.9، القرار 101

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `item_id` | uuid | FK → `backlog_items` | واحد من الاثنين فقط |
| `task_id` | uuid | FK → `tasks` | واحد من الاثنين فقط |
| `author_id` | uuid | FK → `memberships`؛ إجباري |  |
| `body` | text | إجباري |  |
| `edited_at` | timestamptz |  | غير فارغ = «معدّل» |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `CHECK (num_nonnulls(item_id, task_id) = 1)`
- `INDEX (item_id, created_at)`
- `INDEX (task_id, created_at)`

## 4. السبرنتات

ماذا دخل كل سبرنت، وماذا كان مصيره. منها ومن سجل التغييرات تُبنى التقارير.

```mermaid
erDiagram
    sprints {
        uuid id PK
        uuid tenant_id FK
        uuid project_id FK
        uuid team_id FK
        int number
        text goal
        text status
        int weeks
        date starts_on
        date ends_on
        timestamptz started_at
        timestamptz closed_at
        timestamptz created_at
    }
    sprint_items {
        uuid id PK
        uuid tenant_id FK
        uuid sprint_id FK
        uuid item_id FK
        int points_snapshot
        boolean added_after_start
        text skip_reason
        text add_reason
        timestamptz added_at
        timestamptz removed_at
        text outcome
    }
    sprints ||--o{ sprint_items : sprint_id
```

### `sprints` — السبرنتات

المصدر: S6.1، S6.2، S6.6

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `project_id` | uuid | FK → `projects`؛ إجباري |  |
| `team_id` | uuid | FK → `teams`؛ إجباري | الفريق وقتها؛ الـ Velocity تبقى صحيحة إذا تغيّر الفريق |
| `number` | int | إجباري | سبرنت 1، 2، 3… |
| `goal` | text |  | إجباري عند البدء |
| `status` | text | إجباري؛ افتراضي `'planned'`؛ القيم: `planned`، `active`، `closed` |  |
| `weeks` | int | إجباري | مدة هذا السبرنت؛ لعلامة تغيّر المدة (القرار 79) |
| `starts_on` | date |  |  |
| `ends_on` | date |  |  |
| `started_at` | timestamptz |  |  |
| `closed_at` | timestamptz |  |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `CHECK (weeks BETWEEN 1 AND 4)`
- `CHECK (status = 'planned' OR (goal IS NOT NULL AND starts_on IS NOT NULL AND ends_on IS NOT NULL))`
- `UNIQUE (project_id, number)`
- `UNIQUE INDEX (project_id) WHERE status = 'active'`
- `UNIQUE INDEX (project_id) WHERE status = 'planned'`

### `sprint_items` — عناصر كل سبرنت ولقطة البدء

المصدر: S6.1، S6.2، S6.5، S6.6، القرار 11

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `sprint_id` | uuid | FK → `sprints`؛ إجباري |  |
| `item_id` | uuid | FK → `backlog_items`؛ إجباري |  |
| `points_snapshot` | int |  | النقاط عند البدء، أو عند الإضافة لاحقًا |
| `added_after_start` | boolean | إجباري؛ افتراضي `false` | تغيير في النطاق (القرار 66) |
| `skip_reason` | text |  | سبب تجاوز ترتيب القائد (القرار 61) |
| `add_reason` | text |  | سبب الإضافة إلى سبرنت جارٍ |
| `added_at` | timestamptz | إجباري؛ افتراضي `now()` |  |
| `removed_at` | timestamptz |  | أُزيل قبل الإغلاق |
| `outcome` | text | القيم: `accepted`، `moved_to_next`، `returned_to_backlog` | مصيره عند الإغلاق (القرار 65) |

- `CHECK (NOT added_after_start OR add_reason IS NOT NULL)`
- `UNIQUE INDEX (item_id) WHERE removed_at IS NULL AND outcome IS NULL`
- `INDEX (sprint_id)`

## 5. السجلات والإشعارات

ما حدث، ومن يجب أن يعرف به.

```mermaid
erDiagram
    change_log {
        uuid id PK
        uuid tenant_id FK
        uuid project_id FK
        uuid item_id FK
        uuid task_id FK
        uuid actor_id FK
        text field
        text old_value
        text new_value
        text reason
        timestamptz created_at
    }
    activity_log {
        uuid id PK
        uuid tenant_id FK
        uuid actor_id FK
        text action
        text target_type
        uuid target_id
        uuid team_id FK
        uuid project_id FK
        jsonb details
        timestamptz created_at
    }
    notifications {
        uuid id PK
        uuid tenant_id FK
        uuid user_id FK
        text type
        text target_type
        uuid target_id
        jsonb data
        timestamptz read_at
        timestamptz created_at
    }
```

### `change_log` — سجل تغييرات العناصر والمهام

المصدر: S11.1، القراران 91 و94

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `project_id` | uuid | FK → `projects`؛ إجباري |  |
| `item_id` | uuid | FK → `backlog_items`؛ إجباري |  |
| `task_id` | uuid | FK → `tasks` | فارغ = التغيير على العنصر نفسه |
| `actor_id` | uuid | FK → `memberships` | فارغ = النظام |
| `field` | text | إجباري | الحقل أو الحدث: `status`، `assignee`، `points`، `title`، `request`… |
| `old_value` | text |  |  |
| `new_value` | text |  |  |
| `reason` | text |  |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (item_id, created_at)`
- `INDEX (project_id, field, created_at)`

### `activity_log` — سجل النشاط للإجراءات الحساسة

المصدر: S11.2، S11.3، القراران 92 و94

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `actor_id` | uuid | FK → `memberships` | فارغ = النظام، أو مدعو رفض الدعوة فليست له عضوية (القرار 172) |
| `action` | text | إجباري | من قائمة ثابتة في الكود |
| `target_type` | text | إجباري |  |
| `target_id` | uuid | إجباري |  |
| `team_id` | uuid | FK → `teams` | ليرى السكرام ماستر سجل فريقه |
| `project_id` | uuid | FK → `projects` | ليرى القائد سجل مشروعه |
| `details` | jsonb | إجباري؛ افتراضي `'{}'` |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (tenant_id, created_at)`

### `notifications` — الإشعارات

المصدر: S9.1، S9.2

| العمود | النوع | القيود | ملاحظة |
|---|---|---|---|
| `id` | uuid | PK |  |
| `tenant_id` | uuid | FK → `companies`؛ إجباري |  |
| `user_id` | uuid | FK → `users`؛ إجباري | الحساب لا العضوية، لأن المدعو ليس عضوًا بعد |
| `type` | text | إجباري | من قائمة ثابتة في الكود (القرار 82) |
| `target_type` | text | إجباري | ما يفتحه الإشعار عند الكبس |
| `target_id` | uuid | إجباري |  |
| `data` | jsonb | إجباري؛ افتراضي `'{}'` | أسماء وأسباب تُعرض بلغة المستلم |
| `read_at` | timestamptz |  |  |
| `created_at` | timestamptz | إجباري؛ افتراضي `now()` |  |

- `INDEX (user_id, created_at)`
- `INDEX (user_id) WHERE read_at IS NULL`

## قواعد يفرضها الخادم لا قاعدة البيانات

- يبقى في الشركة مدير تنفيذي واحد على الأقل (القرار 37).
- صاحب المهمة لا ينقلها إلى «منجز» (القرار 64).
- المسؤول عن المهمة وطالبها عضوان في الفريق المربوط (القراران 26 و68).
- حد المهام لكل مطوّر (القرار 74).
- لا يُربط فريق مؤرشف، ولا يتغيّر الفريق والسبرنت جارٍ (القرار 51).
- كل السجلات المرتبطة تتبع الشركة نفسها.
