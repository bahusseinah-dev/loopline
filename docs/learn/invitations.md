# كيف تعمل الدعوات في Loopline؟

> شرح تعليمي لميزة الدعوات كلها: الإرسال والرد والإدارة (S2.2 وS2.3 وS2.4، المهام من 23 إلى 28). الكود المعروض هنا منسوخ من المشروع كما كان في 2027-01-01. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4. هو يتبع دعوة واحدة من أولها إلى آخرها.

**قبله:** خمسة ملفات لا نعيد ما فيها هنا:

- [`email.md`](email.md): الـ transaction، والحفظ قبل الإرسال، والمحاولات الثلاث.
- [`verification-code.md`](verification-code.md): قفل الصفوف بـ `FOR UPDATE`.
- [`sign-up-pages.md`](sign-up-pages.md): النماذج، و`useQuery` و`useMutation`، والانتقال بين الصفحات.
- [`companies.md`](companies.md): العضوية، و`currentMembership(req)`، والفصل بين الشركات.
- [`profile.md`](profile.md): `X-User-Id` و`USER_CHANGED`.

---

## 1. ماذا تفعل الميزة؟

سارة مديرة شركة «نسق». تكتب إيميل عمر، فيصله إيميل فيه رابط. يفتحه، وينشئ حسابًا إذا لم يكن له حساب، ثم يقبل، فيصبح عضوًا في نسق.

الميزة مسؤولة عن:

- معرفة **من يستطيع أن يدعو**، وبأي دور.
- إرسال رابط سري، لا يستطيع أحد أن يخمّنه.
- التأكد أن من يقبل هو صاحب الإيميل المدعو.
- منع الإيميلات الكثيرة.
- قائمة الدعوات، وإعادة الإرسال، والإلغاء.

**حالات الدعوة:**

| الحالة | معناها | هل هي في قاعدة البيانات؟ |
|---|---|---|
| `pending` | تنتظر الرد | نعم |
| `expired` | مرت 7 أيام دون رد | لا. هي `pending` ووقتها انتهى |
| `accepted` | قبلها الشخص | نعم |
| `declined` | رفضها الشخص | نعم |
| `cancelled` | ألغاها شخص في الشركة، أو أُلغيت لأن من أرسلها لم يعد مديرًا تنفيذيًا | نعم |

**عناوين الـ API مجموعتان:**

| العنوان | من يستخدمه؟ |
|---|---|
| `POST /api/invitations`، و`GET /api/invitations` | من يدعو، داخل الشركة |
| `POST /api/invitations/:id/resend`، و`/:id/cancel` | من يدعو، داخل الشركة |
| `POST /api/received-invitations/open` | أي شخص معه الرابط |
| `GET /api/received-invitations` | المدعو، بعد الدخول |
| `POST /api/received-invitations/:id/accept`، و`/:id/decline` | المدعو، بعد الدخول |

**لماذا مجموعتان؟** الأولى داخل `company-area.ts`، فلا يصل إليها إلا عضو في الشركة. والمدعو ليس عضوًا بعد، فلا يستطيع أن يمر من هناك.

> **الوضع الآن:** الرحلة كلها تعمل من المتصفح. ومنح صلاحية الدعوة لموظف من صفحة «الأعضاء»، وشرحه في [`members.md`](members.md). وبقي جزءان لمهام قادمة: حقل الفريق في صفحة الدعوة، والإشعار داخل الموقع. الخادم يعرف الفريق من الآن.

---

## 2. رحلة دعوة واحدة

```mermaid
sequenceDiagram
    actor C as سارة
    participant S as الخادم
    participant D as قاعدة البيانات
    participant M as بريد عمر
    actor O as عمر
    C->>S: POST /api/invitations
    S->>S: رمز مميز جديد
    S->>D: أقفال وفحوص، ثم الدعوة والسجل وصف الإيميل
    Note over S,D: commit
    S->>M: الرابط، وفيه الرمز بعد #
    S-->>C: 201
    O->>M: يفتح الرابط
    O->>S: open، والرمز في الـ body
    S->>D: ابحث عن بصمة الرمز
    S-->>O: اسم الشركة والإيميل المدعو
    O->>S: تسجيل، ثم رمز التحقق
    O->>S: open من جديد، وهو داخل الآن
    S-->>O: الدعوة كاملة
    O->>S: POST accept
    S->>D: العضوية والرد والسجل، ثم commit
    S-->>O: الشركة
```

الخطوات بالكلمات:

1. ترسل سارة الإيميل والدور والرسالة.
2. ينشئ الخادم **رمزًا مميزًا** (token)، أي نصًا عشوائيًا طويلًا يعمل كالمفتاح. يحفظ بصمته فقط.
3. بعد الـ commit يرسل الرابط، والرمز فيه بعد `#`.
4. يفتح عمر الرابط. تأخذ الصفحة الرمز من العنوان، وتحذفه منه فورًا.
5. ليس لعمر حساب، فتُفتح صفحة التسجيل، وإيميله مكتوب فيها.
6. بعد رمز التحقق تعود الدعوة وحدها، وفيها رسالة سارة ودوره.
7. يضغط «قبول الدعوة»، فيصبح عضوًا، وترى سارة «مقبولة» في قائمتها.

---

## 3. الملفات

**الخادم**، في `server/src/modules/companies/`:

| الملف | عمله |
|---|---|
| `invitation-routes.ts` | عناوين من يدعو |
| `invitation-service.ts` | خطوات الدعوة والقائمة وإعادة الإرسال والإلغاء |
| `invitation-repository.ts` | الاستعلامات والأقفال داخل شركة واحدة |
| `invitation-limits.ts` | أرقام الحدود |
| `activity-log-repository.ts` | الكتابة في سجل النشاط، والعدّ منه |
| `received-invitation-routes.ts` | عناوين المدعو |
| `received-invitation-service.ts` | قراءة الرابط، والقبول، والرفض |
| `across-companies.ts` | البحث عن الدعوة قبل أن نعرف شركتها |

ونص الإيميل في `server/src/email/invitation-email.ts`. وشكل الطلبات والأجوبة للطرفين في `shared/src/invitations.ts`.

**الواجهة**، في `web/src/features/companies/`:

| الملف | عمله |
|---|---|
| `invite-page.tsx` | نموذج الدعوة |
| `invitations-page.tsx` و`invitation-table.tsx` | القائمة والإجراءان |
| `use-sent-invitations.ts` | طلبات من يدعو |
| `require-inviter.tsx` | الحارس حول الصفحتين |
| `invitation-link-page.tsx` | الصفحة التي يفتحها الرابط |
| `invitation-card.tsx` | الدعوة، و«قبول الدعوة» و«رفض» |
| `use-received-invitations.ts` | طلبات المدعو |
| `calendar-days.ts` | كم يومًا بقي |

و`kept-invitation.ts` في المجلد `web/src/features/accounts/`، لأن صفحات التسجيل والدخول تستخدمه.

---

## 4. الكود بترتيب التشغيل

### 4.1 صف الدعوة

هذا جزء من جدول `invitations` في `schema.ts`:

```ts
    /** Hash of the token in the emailed link. A new token replaces it, and ends the old link. */
    tokenHash: text('token_hash').notNull().unique('invitations_token_hash_unique'),
    /** "Expired" is not a status: it is `pending` with `expires_at` in the past. */
    status: text('status', { enum: ['pending', 'accepted', 'declined', 'cancelled'] })
      .notNull()
      .default('pending'),
```

- `tokenHash` بصمة الرمز، لا الرمز نفسه. نرى السبب في القسم 4.3.
- `status` فيها أربع قيم فقط. «منتهية» نحسبها من `expires_at`، فلا نحتاج برنامجًا يمر كل يوم ويغيّر الصفوف.
- `invitedBy` تشير إلى **عضوية** الداعي، لا إلى حسابه. من غادر الشركة ثم عاد له عضوية جديدة، فلا يدير دعواته القديمة.

وفهرس يمنع دعوتين معلّقتين للإيميل نفسه في الشركة نفسها:

```ts
    uniqueIndex('invitations_tenant_id_email_lower_pending_unique')
      .on(table.tenantId, sql`lower(${table.email})`)
      .where(sql`${table.status} = 'pending'`),
```

`where` تجعل الفهرس على الدعوات المعلّقة فقط. من رُفضت دعوته أو أُلغيت يستطيع أن يُدعى من جديد.

### 4.2 من يستطيع أن يدعو؟

| الشخص | يدعو؟ | بأي دور؟ |
|---|---|---|
| المدير التنفيذي (`ceo`) | دائمًا | موظف أو مدير تنفيذي |
| موظف عنده صلاحية الدعوة | نعم | موظف فقط |
| موظف دونها | لا | — |

الصلاحية صف في جدول `permission_grants`. هي سارية ما دام `revoked_at` فارغًا. فلا نحذف الصف عند السحب، ونبقى نعرف من منحها ومتى.

الفحص الأول في العنوان، قبل أن ننظر إلى الحقول:

```ts
  router.post('/', async (req, res) => {
    const membership = currentMembership(req);
    // Before the fields: somebody who may not invite learns nothing about them (G1).
    await invitations.requireInviter(membership);
    const input = parseBody(createInvitationRequestSchema, req.body);
    const userId = currentUser(req).id;
    res.status(201).json(await invitations.createInvitation({ userId, membership }, input));
```

- `currentMembership(req)` تعطينا الشركة ودور الشخص فيها. لا نأخذ الشركة من الـ body أبدًا.
- `requireInviter` ترمي `FORBIDDEN` لمن لا يستطيع أن يدعو.
- بعدها فقط نفحص الحقول. فمن لا يملك الصلاحية لا يتعلم شيئًا عن النموذج.

والفحص الثاني داخل الـ transaction، بعد الأقفال:

```ts
    await requireInviteGrant(tx, membership);
    if (!isCeo && role === 'ceo') throw new AppError('FORBIDDEN');
    if (teamId === null) return { teamArchived: false };
```

**لماذا مرتين؟** بين الفحصين وقت قصير. قد يسحب المدير الصلاحية فيه، أو ينتظر الطلب قفلًا. الفحص الثاني يقفل صف الصلاحية، فلا يسحبها أحد حتى ننتهي. والسطر الثاني يمنع موظفًا من أن يعطي دورًا أعلى من دوره.

وبعد هذه الأسطر يُفحص الفريق إن وُجد: المدير التنفيذي يختار أي فريق فعّال، والموظف يختار فقط فريقًا هو السكرام ماستر فيه.

### 4.3 الرمز المميز، ولماذا نحفظ بصمته فقط

في `token-crypto.ts`، وهو نفسه الذي يصنع رموز الجلسات:

```ts
export function createToken(): string {
  return randomBytes(32).toString('base64url');
}
```

```ts
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
```

- `randomBytes(32)` تعطي 32 بايتًا عشوائيًا. عدد الاحتمالات هائل، فلا فائدة من التخمين.
- `base64url` تكتبها بأحرف تصلح في الروابط: 43 حرفًا.
- **البصمة** (hash) نص نحسبه من الرمز. الرمز نفسه يعطي البصمة نفسها دائمًا، ولا نستطيع أن نعود من البصمة إلى الرمز.

**لماذا لا نحفظ الرمز؟** من يرى جدول الدعوات، من نسخة احتياطية مسروقة مثلًا، لا يأخذ منه أي رابط يعمل. ونحن لا نحتاج الرمز: عندما يصل من المتصفح، نحسب بصمته ونبحث عنها.

**والثمن؟** لا نستطيع أن نعيد إرسال الرابط نفسه، لأننا لا نعرفه. لذلك كل إعادة إرسال تصنع رمزًا جديدًا.

**ولماذا تكفي هنا بصمة بسيطة، وليس كرمز التحقق؟** رمز التحقق 6 أرقام، أي مليون احتمال فقط. من يسرق بصمته يجرّبها كلها، فنضيف إليها مفتاحًا سريًا. أما 32 بايتًا فلا يجرّبها أحد.

### 4.4 ماذا في الـ transaction الواحدة؟

`createInvitation` في `invitation-service.ts` تكتب ثلاثة صفوف، أو لا تكتب شيئًا:

| الصف | لماذا معها؟ |
|---|---|
| `invitations` | الدعوة نفسها |
| `activity_log`، وفيه `invitation_sent` | كل دعوة تُسجَّل مع من أرسلها. إذا لم يُكتب السجل، فلا دعوة |
| `emails` بحالة `pending` | لنعرف أن إيميلًا كان يجب أن يُرسل |

هذه كتابة السجل:

```ts
          action: 'invitation_sent',
          targetType: 'invitation',
          targetId: saved.id,
          teamId,
          details: { email, role, ...(pending !== undefined && { renewed: true }) },
          createdAt: now,
```

- `details` فيها الإيميل والدور، وليس فيها الرمز.
- `renewed` تظهر إذا كانت هناك دعوة منتهية للإيميل نفسه. عندها نستخدم صفها، ونستبدل **كل** ما فيه: الدور والفريق والرسالة والداعي. لو بقي الدور القديم، لاستطاع موظف أن يجدد دعوة قديمة بدور مدير تنفيذي.

وسجل النشاط للإضافة فقط. في قاعدة البيانات **trigger**، أي دالة تعمل وحدها قبل التغيير، ترفض أي `UPDATE` أو `DELETE` عليه.

والإرسال بعد الـ commit:

```ts
      // Only now, when nothing is locked any more (D137).
      await emailService.deliver(queued, content);
      return { ...invitation, expiresAt: invitation.expiresAt.toISOString() };
```

إذا فشل الإرسال ثلاث مرات، فالجواب `EMAIL_FAILED`، لكن الدعوة محفوظة. تقول الصفحة ذلك، و«إعادة الإرسال» في القائمة تحاول من جديد.

### 4.5 الأقفال، بترتيب واحد

القفل يجعل الطلب الثاني ينتظر حتى ينتهي الأول. هنا عدة أقفال:

```ts
        // Always in this order, so two requests cannot block each other: person, company,
        // membership, grant, team, address, invitation. The person first because their limit is
        // about all their companies.
        const inviter = (await lockUser(tx, userId))?.user;
        if (inviter === undefined) throw new Error('the person of the request was not found');
        const { company, membership } = await lockMember(tx, requested);
        const { teamArchived } = await checkPermission(tx, membership, { role, teamId });
```

| الترتيب | القفل | ماذا يحمي؟ |
|---|---|---|
| 1 | الشخص | حدّه في كل شركاته |
| 2 | الشركة | حدّها، وكل تغيير على دعواتها وأعضائها |
| 3 | العضوية | لا يتغير دوره ولا تنتهي عضويته الآن |
| 4 | الصلاحية | لا تُسحب الآن |
| 5 | الفريق | لا يُؤرشف الآن |
| 6 | الإيميل المدعو | حدّه من كل الشركات |
| 7 | الدعوة | لا يرد عليها أحد الآن |

كل إجراء يأخذ ما يحتاجه فقط، لكن **بهذا الترتيب دائمًا**:

| الإجراء | ما يقفله |
|---|---|
| الدعوة وإعادة الإرسال | كل ما سبق |
| الإلغاء | الشركة، والعضوية، والصلاحية، والدعوة |
| القبول | الشخص، والشركة، والفريق، والدعوة |
| الرفض | مثل القبول |

وتغيير الأعضاء، مثل الترقية وإنهاء العضوية، يتبع الترتيب نفسه. شرحه في [`members.md`](members.md).

**لماذا الترتيب مهم؟** تخيل أن طلبًا قفل الشخص وينتظر الشركة، وطلبًا آخر قفل الشركة وينتظر الشخص. لا ينتهي أي منهما. هذا اسمه **deadlock**. إذا أخذ الجميع الأقفال بترتيب واحد، فلا يحدث.

وقفل الشركة أخف من غيره:

```ts
  const [company] = await tx
    .select({ name: companies.name })
    .from(companies)
    .where(eq(companies.id, tenantId))
    .for('no key update');
  return company;
```

كل صف جديد في جدول يشير إلى الشركة يحتاج أن يتأكد أنها موجودة. `FOR UPDATE` يوقف ذلك أيضًا، فتتوقف أعمال لا علاقة لها بالدعوات. `NO KEY UPDATE` يوقف من يريد القفل نفسه فقط.

وقفل الإيميل مختلف، لأن الإيميل قد لا يكون له صف في أي جدول:

```ts
export async function lockAddress(tx: Tx, address: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(lower(${address}), 0))`);
}
```

**Advisory lock** قفل على رقم نختاره نحن، لا على صف. نحسب الرقم من الإيميل بأحرف صغيرة، فمن يطلب الإيميل نفسه ينتظر.

### 4.6 مثال: طلبان في اللحظة نفسها

سارة وعمر في نسق، وعمر عنده صلاحية الدعوة. كلاهما يدعو لينا الآن:

| اللحظة | طلب سارة | طلب عمر |
|---|---|---|
| 1 | يقفل شركة نسق | — |
| 2 | يبحث عن دعوة معلّقة للينا، فلا يجد | يصل، وينتظر قفل الشركة |
| 3 | يحفظ الدعوة، ثم commit | ينتظر |
| 4 | يرسل الإيميل | يأخذ القفل، ويبحث، فيجد دعوة سارة |
| 5 | الجواب 201 | الجواب `INVITATION_PENDING` |

دعوة واحدة، وإيميل واحد. لو بحث طلب عمر قبل القفل، لما وجد شيئًا.

ولاحظ متى نقرأ الساعة:

```ts
        // After the locks, so that a request that had to wait does not decide with an old time.
        const now = clock();
```

الطلب قد ينتظر. لو أخذنا الوقت قبل الانتظار، لقررنا بوقت قديم: هل انتهت الدعوة؟ هل وصلنا إلى الحد؟

### 4.7 الحدود

كل دعوة إيميل إلى شخص قد لا يعرفنا. دون حدود يستطيع أحد أن يغرق بريده.

```ts
export const INVITATION_LIMITS: InvitationLimits = {
  perPerson: 30,
  perCompany: 100,
  perAddress: 5,
  unknownLinksPerIp: { max: 30, windowMs: 60 * 60_000 },
};
```

| الحد | المدة | من أين نعدّ؟ |
|---|---|---|
| 30 للشخص، في كل شركاته | 24 ساعة | `activity_log` |
| 100 للشركة | 24 ساعة | `activity_log` |
| 5 للإيميل المدعو، من كل الشركات | 24 ساعة | `emails`، دون ما فشل إرساله |
| 30 رابطًا مجهولًا لكل IP | ساعة | ذاكرة الخادم |

**لماذا لا نعدّ من جدول `invitations`؟** إعادة الإرسال تستخدم الصف نفسه. لو عددنا الصفوف، لأُرسلت الدعوة نفسها ألف مرة وهي صف واحد. السجل فيه سطر لكل إرسال، ولا يُحذف منه شيء.

**ولماذا نعدّ إيميلات الدعوة وحدها؟** لرموز الدخول حدود على الإيميل نفسه. لو كان العدّ مشتركًا، لاستطاع غريب أن يدعو سارة خمس مرات، فلا يصلها رمز الدخول.

والجواب `TOO_MANY_ATTEMPTS` لا يقول أي حد وصلنا إليه. حد الإيميل يُحسب من كل الشركات، فلو ذكرناه لعرفت شركة أن غيرها تدعو الشخص نفسه.

### 4.8 الإيميل والرابط: لماذا الرمز بعد `#`؟

```ts
    const account = await findAccountByEmail(tx, email);
    const kind = account === undefined ? 'new' : 'account';
```

من له حساب تصله رسالة قصيرة بلغته. ومن ليس له حساب تصله رسالة بلغة الداعي، فيها تعريف بـ Loopline وسطر باللغة الأخرى. والجواب الذي يصل إلى سارة لا يقول أيهما حدث.

والرابط:

```ts
        // After `#`, which a browser never sends, so the token is in no log of a server.
        link: `${appUrl}/invitations#${token}`,
```

الجزء بعد `#` في أي عنوان يبقى في المتصفح. عندما يفتح عمر الرابط، يصل إلى الخادم هذا فقط:

```text
GET /invitations
```

**ماذا نكسب؟** العناوين تُكتب في أماكن كثيرة: سجل خادمنا، وسجل أي خادم في الطريق. لو كان الرمز جزءًا من المسار، لبقي هناك مكشوفًا.

و`appUrl` من الإعداد `APP_URL`، لا من الطلب. من يرسل الطلب يستطيع أن يكتب فيه أي اسم موقع، فيصل عمر رابط إلى موقع آخر.

والاسم والرسالة كتبهما مستخدم، فنمررهما على `escapeHtml` قبل أن يدخلا في HTML. فإذا كتب أحد `<b>` في رسالته، تظهر كما هي ولا تعمل.

### 4.9 الصفحة تأخذ الرمز وتخفيه

في `invitation-link-page.tsx`:

```tsx
function KeepToken({ token }: { token: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    keepInvitation({ token });
    void navigate('/invitations', { replace: true });
  }, [navigate, token]);
  return <LoadStatus error={null} onRetry={() => undefined} />;
}
```

1. `keepInvitation` تحفظ الرمز في `sessionStorage`.
2. `navigate` تضع `/invitations` مكان العنوان الذي فيه الرمز.
3. لا يُرسل أي طلب عن الدعوة قبل ذلك.

- **`sessionStorage`** مخزن في المتصفح لهذا الـ tab وحده. يبقى بعد التحديث، وينتهي مع الـ tab.
- **`replace: true`** تستبدل الصفحة في سجل التنقل ولا تضيف صفحة. فزر الرجوع لا يعود إلى عنوان فيه الرمز.

ثم ترسل الصفحة الرمز في الـ body:

```tsx
        '/api/received-invitations/open',
        // In the body, because addresses are written into logs.
        {
          method: 'POST',
          body: { token } satisfies OpenInvitationRequest,
          userId: null,
          signal,
        },
```

هو `POST` مع أنه لا يغيّر شيئًا. السبب واحد: الـ body لا يُكتب في السجل، والعنوان يُكتب.

**متى يُحذف الرمز من المتصفح؟** بعد القبول أو الرفض، أو عندما يقول الخادم إن الرابط لا يعمل، أو عند الخروج من قائمة الحساب. ويبقى أثناء التسجيل والدخول.

### 4.10 عمر ليس له حساب

الخادم يبحث بالبصمة، ثم يفحص حالة الدعوة. ومن ليس داخل الموقع يأخذ القليل فقط:

```ts
        const account = await findAccountByEmail(db, found.email);
        return {
          status: 'sign_in_first',
          companyName: found.companyName,
          email: found.email,
          hasAccount: account !== undefined,
        };
```

من معه الرابط قد لا يكون عمر. لذلك لا نعطيه اسم الداعي ولا الرسالة ولا الدور. يأخذ ما يحتاجه النموذج: اسم الشركة، والإيميل، وهل له حساب.

والصفحة تختار النموذج:

```tsx
    const state: FormState = { email: data.email, invited: true };
    return <Navigate to={data.hasAccount ? '/sign-in' : '/sign-up'} replace state={state} />;
```

`invited` علامة فقط. الرمز يبقى في `sessionStorage` ولا يدخل في حالة الـ router، لأن كل صفحة سابقة في المتصفح تحتفظ بنسخة من تلك الحالة، ولا نستطيع أن نحذفها منها.

بعد رمز التحقق، في `after-sign-in.tsx`:

```tsx
  // Before every other step: whoever came from an invitation wants to answer it (UC09).
  const hasInvitation = entered.invited === true && readInvitation() !== undefined;
```

الدعوة أولًا، قبل أي صفحة أخرى. تُفتح `/invitations` من جديد، ويُرسل الرمز مرة ثانية. الآن عمر داخل، فيأتي الجواب `ready` وفيه الدعوة كاملة.

**وإذا دخل بإيميل آخر؟** الجواب `INVITATION_EMAIL_MISMATCH`، وتعرض الصفحة الإيميلين، مع زر لتسجيل الخروج.

**وإذا أغلق الـ tab؟** الرابط في إيميله ما زال يعمل. ومن ليس في شركة يرى الدعوة أيضًا في صفحة الاختيار `/start`، دون الرابط.

### 4.11 القبول

القبول بمعرّف الدعوة `id`، لا بالرمز. فما الذي يثبت أنه عمر؟ جلسته، مع إيميل **مؤكد** يطابق الإيميل المدعو:

```ts
    const email = await findVerifiedEmail(tx, userId);
    if (email === undefined) throw new AppError('NOT_FOUND');
    const first = await findInvitationSentTo(tx, { id, email });
    if (first === undefined) throw new AppError('NOT_FOUND');
```

- `findVerifiedEmail` تعيد الإيميل إذا أكده صاحبه برمز التحقق.
- `findInvitationSentTo` تبحث بالمعرّف **وبالإيميل** معًا. من يجرّب معرّف دعوة لغيره يأخذ `NOT_FOUND`، فلا يعرف أنها موجودة.
- هنا الشركة تأتي من صف الدعوة، لا من `currentMembership`. هذا الاستثناء الوحيد من القاعدة، لأن عمر ليس عضوًا بعد.

بعد الأقفال والفحوص، هذه أول الكتابات:

```ts
        // Always a new one, also for somebody who was here before (UC15).
        const membershipId = await insertMembership(tx, { tenantId, userId, role, startedAt: now });
        await endInvitation(tx, { tenantId, id, status: 'accepted', respondedAt: now });
```

وفي الـ transaction نفسها:

| الكتابة | ماذا لو فشلت وحدها؟ |
|---|---|
| عضوية جديدة بالدور المدعو | دعوة «مقبولة»، وعمر خارج الشركة |
| الدعوة تصبح `accepted` | عمر عضو، والدعوة ما زالت تنتظر |
| عضوية الفريق، إن وُجد فريق | — |
| `users.last_company_id` | الدخول التالي يفتح شركة أخرى |
| سطر `invitation_accepted` في السجل، وسطر للفريق | لا نعرف كيف دخل |

لذلك كلها معًا أو لا شيء.

**وقبول الدعوة في اثنين من الـ tabs؟** الطلبان ينتظران قفل الشخص نفسه. الأول ينضم. والثاني يجد العضوية، فيأخذ `ALREADY_MEMBER` ومعه الشركة، فتعرض الصفحة زرًا يفتحها.

**والرفض** أقصر: الدعوة تصبح `declined`، وسطر في السجل دون صاحب. `actorId` فارغ لأن عمر ليست له عضوية نشير إليها، وإيميله في التفاصيل.

### 4.12 القائمة

```ts
      const invitedBy = role === 'ceo' ? undefined : id;
      const now = clock();
      return (await findSentInvitations(db, { tenantId, invitedBy })).map(
        ({ status, expiresAt, respondedAt, ...invitation }) => ({
          ...invitation,
          status: status === 'pending' && expiresAt <= now ? 'expired' : status,
```

- المدير التنفيذي يرى كل دعوات شركته. والموظف يرى ما أرسله هو في عضويته الحالية.
- «منتهية» يقررها الخادم، لأن ساعة جهاز المستخدم قد تكون خاطئة.

**وكم يومًا بقي؟** تحسبه دالة واحدة، في `calendar-days.ts`:

```ts
export function calendarDaysUntil(date: string, now: number): number {
  return dayNumber(Date.parse(date)) - dayNumber(now);
}
```

هي أيام التقويم، لا 24 ساعة. فـ«تنتهي غدًا» تعني الغد فعلًا. وتستخدمها القائمة وصفحة عمر معًا، فيرى الاثنان العدد نفسه إذا كانا في المنطقة الزمنية نفسها.

### 4.13 إعادة الإرسال

الفحوص كما في دعوة جديدة، ثم:

```ts
        const saved = await renewLink(tx, {
          tenantId,
          id,
          tokenHash: hashToken(token),
          invitedBy: first === undefined ? membership.id : invitedBy,
          expiresAt: new Date(now.getTime() + VALID_MS),
        });
```

- بصمة جديدة مكان القديمة. الرابط القديم لا يجد صفه بعد الآن، فجوابه `NOT_FOUND`. لا نحتاج قائمة بالروابط الملغاة.
- 7 أيام جديدة.
- الدور والفريق والرسالة لا تتغير.
- الداعي الأول يبقى. وإذا غادر الشركة، يصبح من أعاد الإرسال هو الداعي.

**إذا فشل الإيميل هنا؟** الرابط القديم لا يعمل، لأن البصمة الجديدة محفوظة. لذلك لهذه الحالة رسالة خاصة، وتطلب أن تعيد الإرسال.

### 4.14 الإلغاء

```ts
        const { email, role, teamId } = await lockPending(tx, { tenantId, id });

        const now = clock();
        await endInvitation(tx, { tenantId, id, status: 'cancelled', respondedAt: now });
```

`lockPending` تقفل الدعوة، وتتأكد أنها ما زالت `pending`. إذا قبلها عمر قبل لحظة، فالجواب `STALE_STATE`، أي «تغيّرت الحالة منذ أن فتحت الصفحة». تحمّل الصفحة القائمة من جديد وتقول ذلك.

لا نغيّر البصمة هنا. فالرابط يجد دعوته، ويقول لعمر «أُلغيت هذه الدعوة» بدل «الرابط لا يعمل».

وتُلغى دعوة أيضًا دون أن يضغط أحد «إلغاء»: عندما يُنزَّل مدير تنفيذي أو تنتهي عضويته، تُلغى دعواته المعلّقة بدور مدير تنفيذي. السبب في القسم 4.4 من [`members.md`](members.md).

### 4.15 كيف تعرف الصفحات من يستطيع أن يدعو؟

`GET /api/company` يعيد حقلًا اسمه `canInvite`:

```ts
async function canInvite(
  db: Pick<Db, 'select'>,
  { id: membershipId, tenantId, role }: Membership,
): Promise<boolean> {
  return role === 'ceo' || hasInviteGrant(db, { tenantId, membershipId });
}
```

منه تعرف صفحة «الأعضاء» هل تعرض التبويبين، «الأعضاء» و«الدعوات»، وزر «دعوة شخص»، في `members-frame.tsx`:

```tsx
        {company.canInvite && (
          <Button size="lg" asChild>
            <Link to={companyPath(company.id, '/members/invite')}>{t('invite.title')}</Link>
          </Button>
        )}
```

ومنه يعرف الحارس حول الصفحتين، في `require-inviter.tsx`:

```tsx
  return company.canInvite ? <Outlet /> : <CannotInvite />;
```

**وإذا سُحبت الصلاحية والصفحة مفتوحة؟** `canInvite` في المتصفح قديمة الآن. لكن الخادم يسأل قاعدة البيانات في كل طلب، فالطلب التالي يأخذ `FORBIDDEN`. عندها:

```tsx
        // The permission was taken away. RequireInviter reads this and shows the message.
        if (hasCode(error, 'FORBIDDEN')) {
          await queryClient.invalidateQueries({ queryKey: companyInfoKey(companyId) });
        }
```

`invalidateQueries` تقول: هذا الجواب قديم، اسأل من جديد. فتصل `canInvite` بقيمة `false`، ويختفي التبويبان، وتُفتح صفحة «لا يمكنك دعوة أشخاص إلى هذه الشركة».

**انتبه:** `canInvite` تقرر ما يظهر فقط. من يغيّرها في متصفحه يرى الصفحة، ولا يستطيع أن يرسل شيئًا.

---

## 5. ماذا يحدث عند الفشل؟

من يدعو:

| ماذا حدث | الجواب | ماذا يرى؟ |
|---|---|---|
| لا صلاحية، أو سُحبت الآن | `FORBIDDEN` | «لا يمكنك دعوة أشخاص إلى هذه الشركة» |
| الشخص عضو | `ALREADY_MEMBER` | رسالة تحت الإيميل |
| دعوة صالحة تنتظر | `INVITATION_PENDING` | رسالة تحت الإيميل |
| وصل إلى حد | `TOO_MANY_ATTEMPTS` | كم ينتظر |
| فشل الإيميل | `EMAIL_FAILED` | القائمة، ورسالة حمراء |
| تغيّرت الدعوة قبل لحظة | `STALE_STATE` | القائمة الجديدة، و«تغيّرت هذه الدعوة» |

المدعو:

| ماذا حدث | الجواب | ماذا يرى؟ |
|---|---|---|
| رابط قديم أو ناقص | `NOT_FOUND` | «رابط الدعوة لا يعمل» |
| هو عضو من قبل | `ALREADY_MEMBER` | زر يفتح الشركة |
| رد عليها من قبل | `INVITATION_ALREADY_ANSWERED` | رسالة |
| أُلغيت | `INVITATION_CANCELLED` | رسالة |
| مرت 7 أيام | `INVITATION_EXPIRED` | رسالة |
| دخل بإيميل آخر | `INVITATION_EMAIL_MISMATCH` | الإيميلان، وزر الخروج |

الجدول الثاني بترتيب الفحص. «إيميل آخر» في آخره عن قصد: لا نريد أن يخرج أحد من حسابه ويدخل بآخر، ثم يقرأ أن الدعوة انتهت.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `invitation.test.ts` | من يدعو، وما يُحفظ، والحدود، والطلبات المتزامنة |
| `manage-invitations.test.ts` | القائمة، وإعادة الإرسال، والإلغاء، وكل تقاطع بينها وبين الرد |
| `received-invitation.test.ts` | كل حالة للرابط، والقبول والرفض، وأن الرمز لا يدخل في السجل |
| `invitation-email.test.ts` | نص الرسالتين باللغتين، وHTML في كل نص كتبه مستخدم |
| `sent-invitations.test.tsx` | النموذج والقائمة، وسحب الصلاحية والصفحة مفتوحة |
| `invitation-pages.test.tsx` | الرابط، وبقاء الدعوة بعد كل تحديث، والرد |
| `e2e/invitation.spec.ts` و`e2e/manage-invitations.spec.ts` | الرحلة في متصفح حقيقي، مع رابط من Mailpit |

وكل عنوان داخل الشركة له اختبار `expectIsolated`، المشروح في القسم 6 من [`companies.md`](companies.md).

### اختبار واحد بالتفصيل

نريد أن نثبت مثال القسم 4.6. المشكلة أن طلبين «في اللحظة نفسها» قد لا يلتقيان، فينجح الاختبار بالحظ. لذلك نجعلهما يلتقيان:

```ts
  it('the same email: one invitation', async () => {
    await inWorld(async ({ sara, omar, invite, grantTo }) => {
      await grantTo(omar);
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query(holdCompanies),
        waiting: WAITS_FOR_COMPANY,
        calls: [() => invite(sara), () => invite(omar, { email: NEW.toUpperCase() })],
      });
      expect(statuses(results)).toEqual([201, 409]);
      expect(await allInvitations()).toHaveLength(1);
```

- `grantTo(omar)` تعطي عمر الصلاحية.
- `hold`: الاختبار نفسه يقفل الشركات أولًا.
- `calls`: يرسل الطلبين، ويكتب عمر الإيميل بأحرف كبيرة.
- `waiting`: ينتظر حتى تقول PostgreSQL إن الطلبين **واقفان عند قفل الشركة**. ثم يترك القفل، فيتسابقان.
- النتيجة: جواب 201، وجواب 409، ودعوة واحدة.

إذا حذف أحد القفل، لا يقف أي طلب، ويفشل الاختبار برسالة `the calls did not all wait for the lock`.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. معنى خيارات `curl`، وطريقة إرسال SQL إلى `psql`، في القسم 7 من [`verification-code.md`](verification-code.md).

**التجهيز: قاعدة بيانات للتجارب وحدها.** سجل النشاط لا يُحذف منه شيء، فلا نستطيع أن ننظف بعد التجارب في قاعدة التطوير. لذلك ننشئ قاعدة أخرى، ونحذفها كلها في النهاية.

أوقف `npm run dev` إذا كان يعمل. ثم، في terminal منفصل:

```sh
docker compose up -d
docker compose exec -T db sh -c 'createdb -U "$POSTGRES_USER" loopline_learn'
export DATABASE_URL=postgres://loopline:loopline@127.0.0.1:5433/loopline_learn
npm run db:migrate
npm run dev
```

العنوان في السطر الثالث بقيم `.env.example`. إذا غيّرت كلمة المرور أو المنفذ في `.env`، فاستخدم قيمك. وما نكتبه بـ `export` يتقدّم على ما في `.env`، في هذا الـ terminal فقط.

ثم في terminal آخر، حساب لسارة وحساب لعمر:

```sh
for who in Sara Omar; do
  curl -s -w '\n' -c /tmp/loopline-$who.txt -H 'Content-Type: application/json' \
    -d "{\"name\":\"$who\",\"email\":\"learn-invite-$who@example.com\",\"password\":\"camel under the moon\",\"locale\":\"ar\"}" \
    http://127.0.0.1:3000/api/auth/sign-up
done
```

خذ الرمزين من `http://localhost:8025`. ضع رمز سارة مكان `111111`، ورمز عمر مكان `222222`:

```sh
curl -s -w '\n' -b /tmp/loopline-Sara.txt -c /tmp/loopline-Sara.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"111111"}' http://127.0.0.1:3000/api/auth/sign-up/verify
curl -s -w '\n' -b /tmp/loopline-Omar.txt -c /tmp/loopline-Omar.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"222222"}' http://127.0.0.1:3000/api/auth/sign-up/verify
```

ثم شركة لسارة، ونحفظ معرّفها:

```sh
NASAQ=$(curl -s -b /tmp/loopline-Sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Nasaq"}' http://127.0.0.1:3000/api/companies \
  | grep -o '"companyId":"[^"]*"' | cut -d '"' -f 4)
echo "$NASAQ"
```

### التجربة 1: أين الرمز؟

سارة تدعو عمر:

```sh
curl -s -w '\n' -b /tmp/loopline-Sara.txt -H "X-Company-Id: $NASAQ" \
  -H 'Content-Type: application/json' \
  -d '{"email":"learn-invite-Omar@example.com","role":"employee"}' \
  http://127.0.0.1:3000/api/invitations
```

افتح الرسالة في Mailpit، وانسخ ما بعد `#` في الرابط مكان `PASTE`. ثم احسب بصمته، واقرأ ما في قاعدة البيانات، وافتح الدعوة كزائر:

```sh
TOKEN='PASTE'
printf %s "$TOKEN" | sha256sum
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d loopline_learn' <<'SQL'
select email, status, token_hash from invitations;
select action, details from activity_log;
SQL
curl -s -w '\n' -H 'Content-Type: application/json' \
  -d "{\"token\":\"$TOKEN\"}" http://127.0.0.1:3000/api/received-invitations/open
```

**ماذا ترى؟**

- جواب الدعوة ليس فيه الرمز.
- البصمة التي حسبتها هي نفسها `token_hash`. والرمز نفسه ليس في أي جدول.
- في السجل سطر `invitation_sent`، وفيه الإيميل والدور.
- الزائر يأخذ `"status":"sign_in_first"` واسم الشركة والإيميل و`"hasAccount":true`، ولا شيء عن سارة.
- في الـ terminal الذي فيه `npm run dev` ترى الطلبات، ولا ترى الرمز.

### التجربة 2: أعد الإرسال وجرّب الرابطين

```sh
ID=$(curl -s -b /tmp/loopline-Sara.txt -H "X-Company-Id: $NASAQ" \
  http://127.0.0.1:3000/api/invitations | grep -o '"id":"[^"]*"' | head -1 | cut -d '"' -f 4)
curl -s -w '\n' -b /tmp/loopline-Sara.txt -H "X-Company-Id: $NASAQ" \
  -X POST "http://127.0.0.1:3000/api/invitations/$ID/resend"
```

خذ الرمز من الرسالة الجديدة، وافتح الرابطين بحساب عمر:

```sh
NEW_TOKEN='PASTE'
for token in "$TOKEN" "$NEW_TOKEN"; do
  curl -s -w ' %{http_code}\n' -b /tmp/loopline-Omar.txt -H 'Content-Type: application/json' \
    -d "{\"token\":\"$token\"}" http://127.0.0.1:3000/api/received-invitations/open
done
```

**ماذا ترى؟**

- معرّف الدعوة لم يتغير. الصف نفسه، وبصمة جديدة.
- الرابط القديم: `NOT_FOUND` و404.
- الجديد: `"status":"ready"` و200. وعمر داخل الآن، فيرى اسم سارة ودوره.

### التجربة 3: اقبل مرتين في اللحظة نفسها

```sh
for n in 1 2; do
  curl -s -w ' %{http_code}\n' -b /tmp/loopline-Omar.txt \
    -X POST "http://127.0.0.1:3000/api/received-invitations/$ID/accept" &
done
wait
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d loopline_learn' <<'SQL'
select u.name, m.role from memberships m join users u on u.id = m.user_id;
select action from activity_log order by created_at;
delete from activity_log;
SQL
```

**ماذا ترى؟**

- جواب 200 فيه الشركة، وجواب `ALREADY_MEMBER` و409.
- لعمر عضوية واحدة، وفي السجل سطر `invitation_accepted` واحد.
- أمر الحذف يفشل: `rows of activity_log cannot be changed or deleted`. هذا هو الـ trigger من القسم 4.4.

### التجربة 4: أعطِ عمر الصلاحية، ثم خذها والصفحة مفتوحة

أولًا دون صلاحية:

```sh
curl -s -w ' %{http_code}\n' -b /tmp/loopline-Omar.txt -H "X-Company-Id: $NASAQ" \
  -H 'Content-Type: application/json' \
  -d '{"email":"learn-invite-Lina@example.com","role":"employee"}' \
  http://127.0.0.1:3000/api/invitations
```

الجواب `FORBIDDEN` و403.

ثم افتح نافذة خاصة على `http://localhost:5173`، وادخل بالإيميل `learn-invite-Omar@example.com` وكلمة المرور `camel under the moon`، ثم الرمز من Mailpit. احفظ الملف الشخصي. ثم افتح «الأعضاء» من القائمة الجانبية: لا يوجد تبويب «الدعوات».

الآن أعطه الصلاحية. المدير التنفيذي يفعل ذلك من «…» في صفحة «الأعضاء»، وهنا نكتب الصف بأنفسنا لنرى ما يُحفظ:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d loopline_learn' <<'SQL'
insert into permission_grants (id, tenant_id, membership_id, permission, granted_by)
select uuidv7(), m.tenant_id, m.id, 'invite_members', boss.id
from memberships m
join users u on u.id = m.user_id
join memberships boss on boss.tenant_id = m.tenant_id and boss.role = 'ceo'
where u.name = 'Omar' and m.ended_at is null;
SQL
```

حدّث الصفحة، وادعُ `learn-invite-Lina@example.com` من «الأعضاء» ثم «دعوة شخص». ثم اترك قائمة الدعوات مفتوحة، وخذ الصلاحية:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d loopline_learn' <<'SQL'
update permission_grants set revoked_at = now() where revoked_at is null;
select email, status from invitations;
SQL
```

اضغط «إعادة الإرسال» بجانب دعوة لينا.

**ماذا ترى؟**

- بعد المنح: ظهر في صفحة «الأعضاء» تبويب «الدعوات» وزر «دعوة شخص»، وفي صفحة الدعوة لا يوجد حقل للدور، لأن عمر يدعو بدور موظف فقط.
- بعد السحب والضغط: «لا يمكنك دعوة أشخاص إلى هذه الشركة»، واختفى التبويبان.
- دعوة لينا ما زالت `pending`. السحب يوقف عمر، ولا يلغي ما أرسله.

**كيف تتراجع عن التجارب الأربع؟** أوقف `npm run dev` من الـ terminal الأول، ثم:

```sh
unset DATABASE_URL
docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" loopline_learn'
rm -f /tmp/loopline-Sara.txt /tmp/loopline-Omar.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit. قاعدة التطوير لم يتغير فيها شيء.

### التجربة 5: احفظ الرمز بدل بصمته

التجارب الباقية تغيّر الكود وتشغّل الاختبارات، ولا تحتاج `npm run dev`. تأكد أولًا أن الملفات ليس فيها تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/companies web/src/features/companies
```

> **هذا الأمر يغيّر ملف كود:** يحفظ الرمز نفسه في `token_hash`.

```sh
sed -i 's/tokenHash: hashToken(token)/tokenHash: token/' \
  server/src/modules/companies/invitation-service.ts
npx vitest run --project server server/src/modules/companies/invitation.test.ts
```

**ماذا ترى؟** يفشل اختباران من 35. أولهما `saves the invitation, its log and its email, and only the hash of the token`.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/companies/invitation-service.ts
```

### التجربة 6: احذف قفل الشركة

> **هذا الأمر يغيّر ملف كود:** يجعل `lockCompany` تقرأ الشركة دون أن تقفلها.

```sh
sed -i "/\.for('no key update')/d" server/src/modules/companies/invitation-repository.ts
npx vitest run --project server server/src/modules/companies/invitation.test.ts
```

**ماذا ترى؟** يفشل اختباران: `the same email: one invitation` و`the last place of the company`. والسبب فيهما: `the calls did not all wait for the lock`. كل اختبار آخر ينجح. خطأ كهذا لا يظهر إلا مع طلبين معًا، ولذلك نحتاج اختبارًا يجعلهما يلتقيان.

**كيف تتراجع؟**

```sh
git restore server/src/modules/companies/invitation-repository.ts
```

### التجربة 7: اترك الرابط في سجل التنقل

> **هذا الأمر يغيّر ملف كود:** يحذف `replace` من `KeepToken`، فيبقى العنوان الذي فيه الرمز خلف الصفحة.

```sh
sed -i "s/void navigate('\/invitations', { replace: true });/void navigate('\/invitations');/" \
  web/src/features/companies/invitation-link-page.tsx
npx vitest run --project web web/src/features/companies/invitation-pages.test.tsx
```

**ماذا ترى؟** اختبار واحد من 72 يفشل: `the address with the token has no place in the history`. ضغط الاختبار زر الرجوع، فوصل إلى عنوان الرابط بدل الصفحة التي قبله، وعادت الدعوة.

**كيف تتراجع؟**

```sh
git restore web/src/features/companies/invitation-link-page.tsx
```

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. سرق شخص نسخة من قاعدة البيانات. هل يستطيع أن يقبل دعوة لينا؟
2. لماذا الرمز بعد `#`، وليس `/invitations/<token>`؟
3. وصل رابط عمر إلى شخص آخر ففتحه. ماذا يرى؟ وهل يستطيع أن ينضم؟
4. لماذا نعدّ الحدود من سجل النشاط، لا من جدول الدعوات؟
5. كل الطلبات تأخذ الأقفال بالترتيب نفسه. ماذا قد يحدث لو أخذ الإلغاء قفل الدعوة قبل قفل الشركة؟
6. غيّر موظف `canInvite` إلى `true` في متصفحه. ماذا يستطيع أن يفعل؟
7. أُلغيت دعوة، وأُعيد إرسال أخرى. لماذا يقول الرابط القديم رسالة مختلفة في كل حالة؟

<br>
<br>

---

## الإجابات

1. لا. عنده البصمة، ولا يستطيع أن يعود منها إلى الرمز. والقبول نفسه يحتاج جلسة بإيميل لينا المؤكد.
2. المتصفح لا يرسل ما بعد `#` إلى أي خادم. في المسار كان سيُكتب في السجلات.
3. يرى اسم الشركة والإيميل المدعو، وصفحة التسجيل أو الدخول. لا ينضم، لأنه لا يستطيع أن يؤكد إيميل عمر.
4. إعادة الإرسال لا تضيف صفًا إلى `invitations`. السجل فيه سطر لكل إرسال، ولا يُحذف منه شيء.
5. deadlock: الإلغاء يمسك الدعوة وينتظر الشركة، والقبول يمسك الشركة وينتظر الدعوة. لا يكمل أحدهما حتى توقف PostgreSQL واحدًا منهما بخطأ.
6. يرى الرابط والصفحة فقط. كل طلب يأخذ `FORBIDDEN`، لأن الخادم يسأل قاعدة البيانات.
7. الإلغاء يترك البصمة، فيجد الرابط دعوته ويعرف حالتها. وإعادة الإرسال تستبدل البصمة، فلا يجد الرابط القديم أي صف.
