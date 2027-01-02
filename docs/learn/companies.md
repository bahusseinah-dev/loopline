# كيف يفصل Loopline بين الشركات؟

> شرح تعليمي للشركة والعضوية، من قاعدة البيانات إلى الصفحة (المهام 18 و19 و20). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-30. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4. الأقسام من 4.1 إلى 4.8 عن الخادم، والباقي عن الصفحات.

**قبله:** خمسة ملفات لا نعيد ما فيها هنا:

- [`email.md`](email.md): الـ transaction.
- [`verification-code.md`](verification-code.md): قفل الصفوف، والطلبات في اللحظة نفسها.
- [`sign-up-pages.md`](sign-up-pages.md): النماذج، و`apiRequest`، و`useQuery` و`useMutation`.
- [`sign-in.md`](sign-in.md): `RequireUser`، ونهاية الجلسة، والعودة إلى الصفحة نفسها.
- [`profile.md`](profile.md): `X-User-Id` و`USER_CHANGED`.

---

## 1. ماذا تفعل الميزة؟

شخص له حساب ينشئ شركة، فيصبح مديرها التنفيذي. بعدها يعمل داخلها، ولا يرى أحد من خارجها شيئًا منها.

الميزة مسؤولة عن:

- حفظ من هو عضو في أي شركة، وبأي دور، ومنذ متى.
- معرفة الشركة التي يخصها **كل طلب**، والتأكد أن صاحب الطلب عضو فيها.
- إنشاء الشركة مرة واحدة، حتى مع الضغط مرتين.
- اختيار الصفحة التي تُفتح بعد الدخول.
- صفحات الشركة: العنوان، والقائمة الجانبية، والرسالة لمن ليس عضوًا.

**عناوين الـ API:**

| العنوان | عمله | هل يحتاج شركة؟ |
|---|---|---|
| `POST /api/companies` | ينشئ شركة | لا، المستخدم فقط |
| `GET /api/company` | يعيد اسم الشركة الحالية، ودور المستخدم فيها، وهل يستطيع أن يدعو | نعم |
| `POST /api/company/leave` | يغادر المستخدم الشركة الحالية. شرحه في [`members.md`](members.md) | نعم |

الفرق في حرف واحد، وله معنى: `companies` عمل يقوم به شخص من خارج أي شركة، و`company` هي الشركة التي يعمل فيها الآن.

> **الوضع الآن:** في الشركة صفحة الترحيب والملف الشخصي وقائمة الأعضاء، وصفحتا الدعوات لمن يستطيع أن يدعو. الدعوات لها ملف خاص: [`invitations.md`](invitations.md)، والأعضاء أيضًا: [`members.md`](members.md). والكود يحمي من الآن كل جدول وكل عنوان سيأتي بعدها.

---

## 2. الرحلة من النموذج إلى صفحة الترحيب

```mermaid
sequenceDiagram
    actor U as المستخدم
    participant P as الصفحة
    participant S as الخادم
    participant D as قاعدة البيانات
    U->>P: اسم الشركة، ثم «إنشاء الشركة»
    P->>S: POST /api/companies + X-User-Id
    S->>D: قفل صف المستخدم
    S->>D: هل أنشأ الاسم نفسه قبل قليل؟ هل وصل إلى الحد؟
    S->>D: الشركة، ثم العضوية، ثم آخر شركة، ثم commit
    S-->>P: المستخدم والشركة
    P->>P: firstPageFor تختار الصفحة
    U->>P: يحفظ ملفه إن لم يحفظه من قبل
    P->>S: GET /api/company + X-Company-Id
    S->>D: هل لهذا المستخدم عضوية فعّالة في هذه الشركة؟
    S-->>P: الاسم والدور
    P-->>U: «أهلًا بك في نسق»
```

لاحظ أن الطلب الثاني يُفحص من جديد، مع أن الشركة أُنشئت قبل ثانية. الخادم لا يتذكر الجواب السابق، بل يسأل قاعدة البيانات في كل طلب.

---

## 3. الملفات

**الخادم**، في `server/src/modules/companies/`:

| الملف | عمله |
|---|---|
| `require-membership.ts` | الفحص قبل كل عنوان يخص شركة |
| `company-area.ts` | المكان الوحيد لعناوين الشركة، وحوله الفحصان |
| `company-routes.ts` | العناوين الثلاثة |
| `company-service.ts` | خطوات الفحص، وخطوات إنشاء الشركة |
| `company-repository.ts` | الاستعلامات داخل شركة واحدة |
| `across-companies.ts` | الاستعلامات القليلة التي تعبر أكثر من شركة |
| `company-test-world.ts` | شركتان للاختبارات، و`expectIsolated` |

والجداول في `server/src/db/schema.ts`. وشكل الطلب والجواب للطرفين في `shared/src/companies.ts`.

**الواجهة**، في `web/src/features/companies/`:

| الملف | عمله |
|---|---|
| `start-page.tsx` | الاختيار: شركة جديدة أو دعوة |
| `create-company-page.tsx` و`use-create-company.ts` | النموذج وطلبه |
| `company-layout.tsx` و`sidebar.tsx` | الإطار مع القائمة الجانبية |
| `require-company.tsx` | الحارس حول صفحات الشركة |
| `use-company.ts` | الشركة من العنوان، وبياناتها من الخادم |
| `company-data.ts` | أسماء بيانات الشركة في المخزن، ونسيانها |
| `welcome-page.tsx` | صفحة الترحيب |

و`first-page.ts` في المجلد `web/src/features/accounts/`، لأنها تعمل بعد كل دخول.

---

## 4. الكود بترتيب التشغيل

### 4.1 جدولان: الشركة والعضوية

لا نكتب الشركة في صف المستخدم. الشخص الواحد قد يكون في شركتين، والشركة فيها أشخاص كثيرون. لذلك نضع بينهما جدولًا ثالثًا:

| الجدول | معنى كل صف |
|---|---|
| `users` | شخص |
| `companies` | شركة |
| `memberships` | **مدة** قضاها شخص في شركة، بدور واحد |

والعضوية في `schema.ts`:

```ts
/** One period of a person in a company. Somebody who comes back gets a new row (D116). */
export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    tenantId: tenantId(),
    userId: userId(),
    role: text('role', { enum: ['ceo', 'employee'] }).notNull(),
    startedAt: time('started_at').notNull().defaultNow(),
    /** Null while the person is a member. */
    endedAt: time('ended_at'),
  },
```

- **`tenantId`** هو معرّف الشركة. كلمة tenant معناها مستأجر: شركات كثيرة تسكن في موقع واحد، ولكل واحدة مكانها. كل جدول تملكه شركة سيكون فيه هذا العمود.
- **`role`** في العضوية، لا في المستخدم. سارة مديرة في شركتها، وقد تكون موظفة في شركة أخرى.
- **`endedAt`** فارغة ما دام الشخص عضوًا. عندما يغادر نكتب الوقت، ولا نحذف الصف، فيبقى التاريخ.

مثال:

| الشخص | الشركة | الدور | البداية | النهاية |
|---|---|---|---|---|
| سارة | نسق | `ceo` | يناير | |
| عمر | نسق | `employee` | فبراير | مايو |
| عمر | نسق | `employee` | سبتمبر | |
| عمر | مدار | `ceo` | يونيو | |

عمر غادر نسق ثم عاد، فله فيها صفان. لكن لا يجوز أن يكون عضوًا مرتين في الوقت نفسه. وهذا ما تمنعه قاعدة البيانات نفسها:

```ts
    uniqueIndex('memberships_tenant_id_user_id_active_unique')
      .on(table.tenantId, table.userId)
      .where(sql`${table.endedAt} is null`),
```

`uniqueIndex` تمنع التكرار، و`where` تجعلها تنظر إلى الصفوف الفعّالة فقط. الصفوف المنتهية تتكرر كما تشاء.

وفي `users` عمود جديد، `last_company_id`. هو يقول أي شركة نفتح أولًا، ولا يثبت أن الشخص ما زال عضوًا فيها.

### 4.2 كل طلب يسمّي شركته

عمر في شركتين. يرسل «أعطني اسم الشركة». أي واحدة يقصد؟

الصفحة تقول ذلك في header اسمه `X-Company-Id`، مع **كل** طلب يخص شركة.

**لماذا لا يقرأ الخادم `last_company_id`؟** لأنها قيمة واحدة للشخص، وكل الـ tabs تشترك فيها:

| اللحظة | الـ tab الأول | الـ tab الثاني | آخر شركة |
|---|---|---|---|
| 1 | يفتح نموذجًا في نسق | — | نسق |
| 2 | يكتب | يفتح مدار | **مدار** |
| 3 | يضغط «حفظ» | — | مدار |

في اللحظة 3 سيُحفظ نموذج نسق داخل مدار. هذه المشكلة نفسها التي رأيناها بين سارة وعمر في القسم 4.9 من [`profile.md`](profile.md)، والحل نفسه: كل tab يقول ما يقصده.

### 4.3 الخادم لا يصدّق، بل يفحص

الـ header نص يستطيع أي شخص أن يكتب فيه ما يشاء. لذلك هو **سؤال**، والجواب من قاعدة البيانات. في `require-membership.ts`:

```ts
export function createRequireMembership(companies: CompanyService): RequestHandler {
  return async (req, _res, next) => {
    const companyId = req.get(COMPANY_ID_HEADER);
    req.membership = await companies.requireMembership(currentUser(req).id, companyId);
    next();
  };
}
```

هذا middleware، مثل `requireUser`، ويعمل بعده. المستخدم يأتي من الجلسة، والشركة من الـ header، ثم يسأل الـ service:

```ts
    requireMembership: async (userId, companyId) => {
      // PostgreSQL would fail on text that is not an id.
      if (!z.uuid().safeParse(companyId).success) throw new AppError('NOT_A_MEMBER');
      // Only a claim here. The query below is what proves it.
      const tenantId = companyId as TenantId;
      const membership = await findActiveMembership(db, { tenantId, userId });
      if (membership === undefined) throw new AppError('NOT_A_MEMBER');
      return membership;
    },
```

والاستعلام له ثلاثة شروط: هذه الشركة، وهذا الشخص، والعضوية لم تنتهِ:

```ts
      and(
        eq(memberships.tenantId, tenantId),
        eq(memberships.userId, userId),
        isNull(memberships.endedAt),
      ),
```

**متى يعمل تغيير الدور أو نهاية العضوية؟** من الطلب التالي مباشرة، لأننا نسأل في كل طلب. الثمن استعلام إضافي صغير.

**لماذا الجواب واحد دائمًا؟** شركة ليست لك، وشركة غير موجودة، وعضوية انتهت، و`X-Company-Id` غائب أو خاطئ: كلها `NOT_A_MEMBER` بالحالة 403. لو اختلف الجواب، لعرف شخص من الخارج أي الشركات موجودة.

### 4.4 مكان واحد لكل عناوين الشركة

الفحص لا ينفع إذا نسيه عنوان جديد. لذلك لا نكتبه في كل ملف، بل مرة واحدة، في `company-area.ts`:

```ts
  const routers: Record<`/${string}`, Router> = {
    '/company': createCompanyRouter({ companies, members }),
    '/invitations': createInvitationRouter({ invitations }),
    '/members': createMemberRouter({ members }),
    ...testRouters,
  };

  const area = Router();
  // Per address, and not once for the whole area: an unknown address must stay NOT_FOUND (D130).
  for (const [path, router] of Object.entries(routers)) {
    area.use(path, requireUser, requireMembership, router);
  }
```

كل ميزة قادمة تضيف سطرًا في `routers`، فيصبح حولها الفحصان دون أي كود منها.

ومن داخل العنوان نأخذ الشركة من مكان واحد:

```ts
  router.get('/', async (req, res) => {
    res.json(await companies.getCompany(currentMembership(req)));
  });
```

`currentMembership(req)` تعيد العضوية التي وضعها الفحص. وإذا وضع أحد العنوان خارج هذا المكان، ترمي خطأ بدل أن تكمل دون فحص.

### 4.5 الطبقات التي تفصل بين الشركات

الفحص السابق يثبت أن عمر عضو في نسق. لكنه لا يفحص ما يفعله الاستعلام بعد ذلك. تخيل عنوانًا قادمًا يقرأ مهمة بمعرّفها، ونسي المبرمج أن يكتب «من هذه الشركة». عضو في مدار يرسل معرّف مهمة من نسق، فيقرؤها.

الحماية من هذا الخطأ في عدة طبقات، وكل واحدة تلتقط نوعًا:

| الطبقة | ماذا تلتقط؟ | متى؟ |
|---|---|---|
| `requireMembership` | شخصًا من خارج الشركة | في كل طلب |
| النوع `TenantId` | تمرير نص من الطلب، أو معرّف مستخدم، مكان معرّف الشركة | عند كتابة الكود، من TypeScript |
| الشكل `{ tenantId, ... }` | دالة تأخذ الشركة وتنسى أن تستخدمها | عند كتابة الكود، من ESLint |
| اختبار يقرأ كل الجداول | جدولًا جديدًا بلا `tenant_id` | في الاختبارات |
| `expectIsolated` | عنوانًا يصل إلى صفوف شركة أخرى، لأي سبب | في الاختبارات |

**النوع `TenantId`:**

```ts
export type TenantId = string & { readonly __brand: 'TenantId' };
```

عند التشغيل هو نص عادي. لكن TypeScript تراه نوعًا خاصًا، ولا تقبل مكانه أي نص. فلا نستطيع أن نكتب `findCompany(db, { tenantId: userId })` بالخطأ. ولا يُصنع إلا في مكانين: فحص العضوية، وإنشاء الشركة.

**الشكل `{ tenantId, ... }`:** كل دالة في الـ repository تأخذ كائنًا واحدًا:

```ts
export async function findCompany(
  db: Db,
  { tenantId }: { tenantId: TenantId },
): Promise<{ id: TenantId; name: string } | undefined> {
```

إذا أخذت الدالة `tenantId` ولم تستخدمها، يقول ESLint إن هذا متغير بلا استخدام، ويتوقف `npm run check`.

**وما الذي لا تلتقطه أول أربع طبقات؟** دالة لا تطلب `tenantId` أصلًا. لا يوجد متغير منسي، ولا نوع خاطئ. لا يكشفها إلا المراجعة و`expectIsolated`. لذلك كل عنوان جديد يحتاج هذا الاختبار، وشرحه في القسم 6.

**والاستعلامات التي يجب أن تعبر الشركات؟** مثل «في أي شركات أنا؟». هي قليلة، ونجمعها في ملف واحد، `across-companies.ts`، حتى تسهل مراجعتها. وكل واحدة منها عن شخص واحد: عضوياته هو، أو الدعوات التي وصلته، كما في [`invitations.md`](invitations.md).

### 4.6 إنشاء الشركة في transaction واحدة

`POST /api/companies` ليس داخل `company-area.ts`، لأن صاحبه ليس في شركة بعد. يحتاج `requireUser` فقط.

في النهاية يجب أن تتغير ثلاثة أشياء معًا. هذه أول الخطوات، من `company-service.ts`:

```ts
      db.transaction(async (tx) => {
        // A second request of this person waits here, and then sees what the first one saved.
        if ((await lockUser(tx, userId)) === undefined) {
          throw new Error('the user of the session was not found');
        }
        const now = clock();
```

وهذه آخرها:

```ts
        const tenantId = await insertCompany(tx, { name, createdAt: now });
        // The same time as the company: that is how findCreatedCompanies knows who created it.
        await insertMembership(tx, { tenantId, userId, role: 'ceo', startedAt: now });
        return open(tenantId);
```

1. نقفل صف المستخدم.
2. نضيف الشركة، ونأخذ معرّفها.
3. نضيف عضوية بدور `ceo`.
4. `open` تكتب `last_company_id`، وتعيد المستخدم والشركة.

**لماذا معًا؟** لو نجحت الخطوة 2 وفشلت الخطوة 3، لبقيت شركة بلا أي عضو. لا أحد يستطيع أن يفتحها، ولا أن يحذفها.

لاحظ أن `now` نفسها في الشركة وفي العضوية. بهذا نعرف لاحقًا **من أنشأ الشركة** دون عمود جديد: هو من بدأت عضويته في لحظة إنشائها. وكل من ينضم بعدها وقته مختلف، حتى لو كان مديرًا تنفيذيًا.

### 4.7 الضغط مرتين

عندنا حمايتان. الأولى في الصفحة:

```tsx
    if (create.isSending()) return;
```

هي تكفي للضغط السريع. لكنها لا تكفي عندما يضيع الجواب في الطريق: الشركة أُنشئت، والصفحة تقول «حدث خطأ»، فيضغط المستخدم من جديد. لذلك يسأل الخادم أيضًا: هل أنشأ هذا الشخص شركة بالاسم نفسه خلال آخر دقيقة؟

```ts
        const repeated = created.find(
          (company) =>
            company.name === name &&
            company.endedAt === null &&
            company.createdAt.getTime() > now.getTime() - REPEAT_MS,
        );
```

إذا وُجدت، نعيدها هي، بالجواب نفسه. لا خطأ، ولا شركة ثانية.

**وطلبان في اللحظة نفسها؟** هنا يعمل القفل:

| اللحظة | الطلب الأول | الطلب الثاني |
|---|---|---|
| 1 | يقفل صف سارة | — |
| 2 | يبحث، فلا يجد شيئًا | يصل، وينتظر القفل |
| 3 | يضيف الشركة، ثم commit | ينتظر |
| 4 | — | يأخذ القفل، ويبحث، فيجد شركة الأول |
| 5 | — | يعيدها |

لو بحث الثاني قبل القفل، لما وجد شيئًا، ولأنشأ شركة ثانية.

ويوجد حد أيضًا: 10 شركات جديدة للشخص في 24 ساعة، ثم `TOO_MANY_ATTEMPTS`. والعدّ تحت القفل نفسه، فلا يمر اثنان في المكان العاشر.

### 4.8 أي شركة تُفتح؟

كل جواب فيه المستخدم يحمل `companyId`، أي الشركة التي نفتحها له. يحسبها هذا الاستعلام في `across-companies.ts`:

```ts
export const companyToOpen = sql<TenantId | null>`${sql`(
  select ${memberships.tenantId} from ${memberships}
  where ${memberships.userId} = ${users.id} and ${memberships.endedAt} is null
  order by ${memberships.tenantId} is not distinct from ${users.lastCompanyId} desc,
    ${memberships.startedAt} desc, ${memberships.id} desc
  limit 1
)`}`;
```

- `where` تأخذ عضوياته الفعّالة فقط. فلا نعيد أبدًا شركة غادرها، ولو كانت مكتوبة في `last_company_id`.
- `order by` ترتّبها: آخر شركة استخدمها أولًا، ثم الأحدث.
- `limit 1` تأخذ الأولى. وإذا لم توجد أي عضوية، فالجواب `null`.

`is not distinct from` مثل `=`، لكنها تعمل أيضًا عندما تكون القيمة فارغة.

### 4.9 الشركة في عنوان الصفحة

من أين تعرف الصفحة ما تكتبه في `X-Company-Id`؟ من عنوانها هي:

```text
/companies/01a2c3cb-f5a2-798a-93b0-b48ae2ee0dec
/companies/01a2c3cb-f5a2-798a-93b0-b48ae2ee0dec/profile
```

```ts
export function useCompanyId(): string {
  const { companyId } = useParams();
  if (companyId === undefined) throw new Error('this page has no company in its address');
  return companyId;
}
```

`useParams` تعطي الأجزاء المتغيرة من العنوان. في `router.tsx` كتبنا `/companies/:companyId`، والنقطتان معناهما: هنا أي قيمة، واسمها `companyId`.

**ماذا نكسب؟**

- التحديث وزر الرجوع يعملان دون أي تخزين إضافي.
- اثنان من الـ tabs يعرضان شركتين، ولا يؤثر أحدهما في الآخر.
- رابط في إيميل يعرف أي شركة يقصد.

**وهل العنوان خطر؟** لا. هو يقول أي شركة **نقصد**. ومن يغيّر المعرّف بيده يأخذ `NOT_A_MEMBER` من الخادم.

ثم يصل المعرّف إلى الطلب:

```ts
    return await apiRequest(companyResponseSchema, '/api/company', { signal, companyId });
```

و`apiRequest` تطلب `companyId` لكل عنوان، إلا القليل الذي لا يخص شركة:

```ts
type PersonalPath =
  | `/api/auth/${string}`
  | '/api/profile'
  | '/api/companies'
  | '/api/received-invitations'
  | `/api/received-invitations/${string}`;
```

إذا نسيه أحد في طلب آخر، فهو خطأ في TypeScript، لا مفاجأة عند المستخدم.

**والبيانات المحمّلة؟** نحفظها في المخزن تحت معرّف شركتها:

```ts
export function companyKey(companyId: string, ...rest: string[]): string[] {
  return ['company', companyId, ...rest];
}
```

فلا تظهر مهام نسق في صفحة مدار، ونستطيع أن ننسى كل بيانات شركة واحدة بأمر واحد.

### 4.10 أول صفحة: `firstPageFor`

بعد الدخول، وعند فتح `/`، دالة واحدة تختار الصفحة. ومن جاء من رابط دعوة يعود إلى دعوته أولًا، قبل هذه القواعد. القاعدة الأولى التي تنطبق تفوز:

| الترتيب | الشرط | الصفحة |
|---|---|---|
| 1 | لا شركة | `/start`، صفحة الاختيار |
| 2 | الملف الشخصي لم يُحفظ | `/profile` |
| 3 | أراد صفحة قبل الدخول | تلك الصفحة |
| 4 | غير ذلك | `/companies/<id>` |

كودها، ومتى تنطبق القاعدة 3، في القسم 4.10 من [`sign-in.md`](sign-in.md).

ونموذج إنشاء الشركة يستخدمها أيضًا بعد النجاح:

```tsx
        // In the place of this page in the history, so Back does not open the form again.
        onSuccess: (answer) => void navigate(firstPageFor(answer.user), { replace: true }),
```

النموذج لا يعرف ما الصفحة التالية. المستخدم الجديد يصل إلى ملفه الشخصي، ومن حفظه من قبل يصل إلى شركته. والقاعدة مكتوبة في مكان واحد.

### 4.11 الحارس حول صفحات الشركة: `RequireCompany`

كل صفحات الشركة داخل حارسين، في `router.tsx`:

```tsx
    children: [
      { Component: RequireUser, children: [{ Component: RequireCompany, children: pages }] },
    ],
```

`RequireUser` يسأل: هل أنت داخل الموقع؟ ثم `RequireCompany` يسأل: هل أنت عضو هنا؟

```tsx
  if (!user) return null;
  // The step before the company's pages (D133).
  if (!profileCompleted) return <Navigate to="/profile" replace />;
  // With the key, React builds the page again for another company, and a form never moves along.
  if (company) return <Outlet key={companyId} />;
  if (company === null) return <NotAMember user={user} />;
  return <LoadStatus error={error} onRetry={() => void refetch()} />;
```

| `company` | معناها | ماذا نعرض؟ |
|---|---|---|
| شركة | هو عضو | الصفحة |
| `null` | الخادم قال: لست عضوًا | «لست عضوًا في هذه الشركة» |
| `undefined` | لا نعرف بعد | «جارٍ التحميل…»، أو خطأ مع «إعادة المحاولة» |

هذه الحالات الثلاث نفسها التي في `RequireUser`. انقطاع الاتصال ليس جوابًا، فلا يُخرج أحدًا من شركته.

- **`key={companyId}`**: إذا انتقل الـ tab نفسه من شركة إلى أخرى، يبني React الصفحة من جديد. فلا ينتقل ما كُتب في نموذج نسق إلى مدار.
- **لماذا رسالة، ولا ننقله وحدنا إلى شركته الأخرى؟** لأنه قد لا ينتبه، فيعمل في الشركة الخطأ. ولأن الانتقال التلقائي قد يدور بلا نهاية بين صفحتين.
- زر الرسالة يسأل الخادم أولًا «من أنا؟»، لأن الشركة التي نتذكرها قد تكون هي التي انتهت.

**انتبه:** هذا الحارس يقرر ما يظهر على الشاشة فقط، مثل `RequireUser`. الأمان في الخادم، في القسم 4.3.

### 4.12 العضوية انتهت والصفحة مفتوحة

عمر في صفحة من نسق، وانتهت عضويته الآن. أي طلب من صفحته سيأخذ `NOT_A_MEMBER`. نلاحظ ذلك في مكان واحد لكل الطلبات، وهو `noticeEnd` المشروحة في القسم 4.11 من [`sign-in.md`](sign-in.md). وهي تستدعي:

```ts
export async function leaveCompany(queryClient: QueryClient, companyId: string): Promise<void> {
  // An answer that is still on its way says that the user is a member. That is the past.
  await queryClient.cancelQueries({ queryKey: companyInfoKey(companyId) });
  forgetCompanyData(queryClient, companyId);
  // RequireCompany sees this and shows the message.
  queryClient.setQueryData(companyInfoKey(companyId), null);
}
```

1. نلغي أي سؤال قديم عن هذه الشركة ما زال في الطريق.
2. ننسى بياناتها وحدها. بيانات مدار تبقى، والجلسة تبقى.
3. نكتب `null`، فيعرض الحارس الرسالة، وتختفي القائمة الجانبية.

---

## 5. ماذا يحدث عند الفشل؟

| ماذا حدث | الجواب | ماذا يرى المستخدم؟ |
|---|---|---|
| اسم فارغ، أو أطول من 100 حرف | لا يُرسل طلب | رسالة تحت الحقل |
| اسم خاطئ من أداة مثل curl | `VALIDATION` | لا يحدث من صفحتنا |
| لا جلسة | `UNAUTHENTICATED` | صفحة الدخول مع «انتهت جلستك» |
| شخص آخر دخل من tab آخر | `USER_CHANGED` | «دخل شخص آخر من هذا المتصفح، فلم تُنشأ الشركة…» |
| 10 شركات في 24 ساعة | `TOO_MANY_ATTEMPTS` | كم ينتظر |
| عطل، أو لا اتصال | `INTERNAL` | رسالة عامة، والاسم يبقى في الحقل |
| ليس عضوًا في شركة العنوان | `NOT_A_MEMBER` | «لست عضوًا في هذه الشركة» |

### مثال: ضاع الجواب في الطريق

| اللحظة | ما حدث |
|---|---|
| 1 | سارة تضغط «إنشاء الشركة»، والخادم ينشئ «نسق» |
| 2 | ينقطع الاتصال قبل وصول الجواب. الصفحة تقول «حدث خطأ. حاول مرة أخرى.» |
| 3 | تضغط من جديد بعد 20 ثانية، بالاسم نفسه |
| 4 | الخادم يجد «نسق» التي أنشأتها قبل 20 ثانية، ويعيدها |
| 5 | سارة في شركتها، وفي قاعدة البيانات شركة واحدة |

ولو انتظرت أكثر من دقيقة، لأُنشئت شركة ثانية بالاسم نفسه. لا نستطيع أن نعرف هل تقصد ذلك، فاخترنا دقيقة واحدة.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

في الخادم:

| الملف | ماذا يثبت |
|---|---|
| `schema.test.ts` | عضوية فعّالة واحدة لكل شخص، وكل جدول فيه `tenant_id` أو في قائمة الاستثناءات |
| `company.test.ts` | الجواب الواحد، ونهاية العضوية، والعزل، وأن `expectIsolated` نفسها تكشف الأخطاء |
| `create-company.test.ts` | الإنشاء، وكل خطأ، والفشل في الوسط، والضغط مرتين، والحد |
| `company-to-open.test.ts` | أي شركة تُفتح |

وفي الواجهة:

| الملف | ماذا يثبت |
|---|---|
| `create-company-page.test.tsx` | صفحة الاختيار، والنموذج، وكل خطأ |
| `company-pages.test.tsx` | أول صفحة، والحارس، وشركتان في اثنين من الـ tabs، وقائمة الهاتف |
| `first-page.test.ts` و`return-to.test.tsx` | القواعد الأربع، والعودة إلى الصفحة |
| `e2e/company.spec.ts` | شركتان في متصفح حقيقي |
| `e2e/sprint-goal.spec.ts` | الرحلة كلها باللغتين، من التسجيل إلى الدخول من جديد |

### اختبار واحد بالتفصيل

`expectIsolated` ليست اختبارًا واحدًا، بل دالة نعطيها أي عنوان. وعالم الاختبار فيه شركتان: في نسق سارة وعمر، وزين الذي غادرها. وفي الشركة الأخرى لينا، وهي مديرتها.

```ts
  const visitor = await request(app)[method](path).set(COMPANY_ID_HEADER, nasaq).send(body);
  await check('a visitor', visitor, 'UNAUTHENTICATED');
  for (const [who, person] of Object.entries({ 'another CEO': lina, 'a former member': zain })) {
    const res = await person.send(method, path, { ...options, company: nasaq });
    await check(who, res, 'NOT_A_MEMBER');
  }
  // Without a row the request is about her own company, so it succeeds and must not show Nasaq.
  const own = await lina.send(method, path, { ...options, company: other });
  await check('another CEO in her company', own, ofRow ? 'NOT_FOUND' : undefined);
```

- زائر، ثم لينا، ثم زين: كلهم يسمّون نسق، وكلهم يُرفضون.
- **الحالة الأخيرة هي الأهم.** لينا تسمّي شركتها هي، فتنجح في الفحص. لكنها ترسل معرّف صف من نسق. إذا نسي الاستعلام `tenantId`، فهنا فقط يظهر الخطأ.
- بعد كل طلب، `check` تتأكد من ثلاثة أشياء: رمز الخطأ، وأن الجواب ليس فيه معرّف أي صف من نسق، وأن صفوف نسق لم تتغير.

ثم في آخرها:

```ts
  const res = await allowed.send(method, path, { ...options, company: nasaq });
  expect(res.ok, `somebody allowed: ${res.text}`).toBe(true);
```

شخص مسموح له يرسل الطلب نفسه، ويجب أن ينجح. لماذا؟ لأن العنوان المكتوب خطأ يرفض الجميع أيضًا، وعندها يبدو كل رفض صحيحًا.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. تحتاج الخدمات، والموقع في terminal منفصل:

```sh
docker compose up -d
npm run dev
```

معنى خيارات `curl`، وطريقة إرسال SQL إلى `psql`، في القسم 7 من [`verification-code.md`](verification-code.md).

**التجهيز: حساب لسارة وحساب لعمر.**

> **هذه الأوامر تغيّر البيانات:** تنشئ حسابين في قاعدة بيانات التطوير، ورسالتين في Mailpit. التراجع في آخر التجربة 4.

```sh
curl -s -w '\n' -c /tmp/loopline-sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","email":"learn-company-sara@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
curl -s -w '\n' -c /tmp/loopline-omar.txt -H 'Content-Type: application/json' \
  -d '{"name":"Omar","email":"learn-company-omar@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
```

خذ رمز كل واحد من `http://localhost:8025`. ضع رمز سارة مكان `111111`، ورمز عمر مكان `222222`:

```sh
curl -s -w '\n' -b /tmp/loopline-sara.txt -c /tmp/loopline-sara.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"111111"}' http://127.0.0.1:3000/api/auth/sign-up/verify
curl -s -w '\n' -b /tmp/loopline-omar.txt -c /tmp/loopline-omar.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"222222"}' http://127.0.0.1:3000/api/auth/sign-up/verify
```

في الجوابين `"companyId":null`: لا شركة بعد. وهذا الأمر يعرض العضويات، وهو يقرأ فقط. نسميه «أمر العرض»:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select u.name as person, c.name as company, m.role,
  m.started_at = c.created_at as created_it,
  m.ended_at is null as active,
  u.last_company_id = c.id as opens_first
from memberships m
join users u on u.id = m.user_id
join companies c on c.id = m.tenant_id
where u.email like 'learn-company-%@example.com'
order by c.created_at;
SQL
```

### التجربة 1: ضغطتان في اللحظة نفسها

> **هذه الأوامر تغيّر البيانات:** تضيف شركة وعضوية، وتكتب `last_company_id`.

```sh
for n in 1 2; do
  curl -s -w '\n' -b /tmp/loopline-sara.txt -H 'Content-Type: application/json' \
    -d '{"name":"Nasaq"}' http://127.0.0.1:3000/api/companies &
done
wait
```

**ماذا ترى؟**

- جوابان ناجحان، ومعرّف الشركة نفسه في الاثنين.
- في أمر العرض صف واحد: سارة، `Nasaq`، `ceo`، والأعمدة الثلاثة الأخيرة كلها `t`، أي صحيح.

### التجربة 2: عمر يطلب شركة سارة

هذه التجربة لا تغيّر البيانات. نأخذ معرّف شركة سارة، ثم نرسله مع cookie كل واحد منهما:

```sh
NASAQ=$(curl -s -b /tmp/loopline-sara.txt http://127.0.0.1:3000/api/auth/me \
  | grep -o '"companyId":"[^"]*"' | cut -d '"' -f 4)
curl -s -w ' %{http_code}\n' -b /tmp/loopline-sara.txt -H "X-Company-Id: $NASAQ" \
  http://127.0.0.1:3000/api/company
curl -s -w ' %{http_code}\n' -b /tmp/loopline-omar.txt -H "X-Company-Id: $NASAQ" \
  http://127.0.0.1:3000/api/company
```

ثم شركة غير موجودة، ونص ليس معرّفًا، وطلب بلا header:

```sh
curl -s -w ' %{http_code}\n' -b /tmp/loopline-omar.txt \
  -H 'X-Company-Id: 00000000-0000-4000-8000-000000000000' http://127.0.0.1:3000/api/company
curl -s -w ' %{http_code}\n' -b /tmp/loopline-omar.txt \
  -H 'X-Company-Id: hello' http://127.0.0.1:3000/api/company
curl -s -w ' %{http_code}\n' -b /tmp/loopline-omar.txt http://127.0.0.1:3000/api/company
```

**ماذا ترى؟**

- سارة ترى الاسم والدور، والحالة 200.
- عمر يأخذ `NOT_A_MEMBER` و403 في المرات الأربع. لا يختلف إلا `requestId`. فلا يعرف أن شركة سارة موجودة، مع أن عنده معرّفها الصحيح.

### التجربة 3: شركتان في اثنين من الـ tabs

> **هذه التجربة تغيّر البيانات:** تضيف جلسة وجهازًا وشركة، وتحفظ ملف سارة، ورسالة في Mailpit.

1. افتح نافذة خاصة على `http://localhost:5173`، وادخل بالإيميل `learn-company-sara@example.com` وكلمة المرور `camel under the moon`، ثم الرمز من Mailpit.
2. اختر «لا أبرمج»، واضغط «متابعة». انظر إلى العنوان.
3. افتح tab ثانيًا على `http://localhost:5173/companies/new`، وأنشئ شركة باسم `Madar`.
4. عُد إلى الأول، وحدّث الصفحة.
5. في الأول، غيّر آخر حرف من المعرّف في العنوان، واضغط Enter.
6. اضغط «الانتقال إلى صفحتي الرئيسية».

**ماذا ترى؟**

- في الخطوة 1: بعد الرمز تُفتح صفحة الملف الشخصي، لأن لسارة شركة، ولم تحفظ ملفها. هذه القاعدة 2 من القسم 4.10.
- بعد الخطوة 2: «أهلًا بك في Nasaq»، وفي العنوان معرّف الشركة.
- بعد الخطوة 4: الأول ما زال في `Nasaq`، مع أن آخر شركة صارت `Madar`.
- بعد الخطوة 5: «لست عضوًا في هذه الشركة»، ولا توجد قائمة جانبية.
- بعد الخطوة 6: `Madar`، لأنها آخر شركة.

### التجربة 4: أنهِ عضوية والصفحة مفتوحة

أبقِ الـ tab الثاني على `Madar`، وانتقل إلى الـ terminal.

> **هذا الأمر يغيّر البيانات:** ينهي عضوية سارة في `Madar`.

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
update memberships m set ended_at = now()
from users u, companies c
where u.id = m.user_id and c.id = m.tenant_id
  and u.email = 'learn-company-sara@example.com' and c.name = 'Madar';
SQL
```

في المتصفح انتقل إلى الـ tab الأول ثم عُد إلى الثاني. بعدها اضغط الزر.

**ماذا ترى؟**

- عند العودة: «لست عضوًا في هذه الشركة». لم تخرج سارة من الموقع، ولم يتغير إلا هذه الشركة.
- بعد الزر: `Nasaq`. ما زالت `Madar` مكتوبة في `last_company_id`، لكن العضوية انتهت، فاختار الخادم غيرها.
- في أمر العرض: صف `Madar` ما زال موجودًا، وفيه `active` تساوي `f`.

**كيف تتراجع عن التجارب الأربع؟** هذا الأمر يحذف بيانات الحسابين والشركات التي أنشآها فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
begin;
create temp table learners on commit drop as
  select id from users where email like 'learn-company-%@example.com';
create temp table learned on commit drop as
  select c.id from companies c join memberships m on m.tenant_id = c.id
  where m.user_id in (select id from learners) and m.started_at = c.created_at;
update users set last_company_id = null where id in (select id from learners);
delete from memberships where user_id in (select id from learners);
delete from companies where id in (select id from learned);
delete from user_specialties where user_id in (select id from learners);
delete from sessions where user_id in (select id from learners);
delete from trusted_devices where user_id in (select id from learners);
delete from sign_in_attempts where user_id in (select id from learners);
delete from verification_codes where user_id in (select id from learners)
  or sign_up_attempt_id in
  (select id from sign_up_attempts where email like 'learn-company-%@example.com');
delete from emails where to_email like 'learn-company-%@example.com';
delete from sign_up_attempts where email like 'learn-company-%@example.com';
delete from users where id in (select id from learners);
commit;
SQL
rm -f /tmp/loopline-sara.txt /tmp/loopline-omar.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit.

### التجربة 5: انسَ الشركة في استعلام وشاهد من يكشفك

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/companies/company-repository.ts
```

> **هذا الأمر يغيّر ملف كود:** يحذف شرط الشركة من فحص العضوية. فيصبح السؤال: «هل أنت عضو في أي شركة؟»

```sh
sed -i '/eq(memberships.tenantId, tenantId),/d' \
  server/src/modules/companies/company-repository.ts
npx eslint server/src/modules/companies/company-repository.ts
npx vitest run --project server server/src/modules/companies/company.test.ts
```

**ماذا ترى؟**

- ESLint يقول: `'tenantId' is defined but never used`. هذه الطبقة الثالثة من القسم 4.5، وقد كشفت الخطأ قبل تشغيل أي شيء.
- أحد عشر اختبارًا تفشل، وأولها `is isolated`. وفيه: `another CEO: expected undefined to be 'NOT_A_MEMBER'`. أي أن لينا طلبت نسق، ولم يرفضها أحد.
- TypeScript لا تقول شيئًا. الأنواع كلها صحيحة، والناقص هو الشرط. لذلك لا تكفي طبقة واحدة.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/companies/company-repository.ts
```

شغّل الأمرين مرة أخرى، ولن ترى أي خطأ.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. لماذا الدور في `memberships` وليس في `users`؟
2. عمر غادر نسق ثم عاد. كم صفًا له فيها؟ وماذا يمنع أن يكون عضوًا مرتين الآن؟
3. شخص عرف معرّف شركتك، وكتبه في العنوان. ماذا يرى؟ ومن أوقفه: الحارس في الصفحة أم الخادم؟
4. مبرمج كتب دالة تقرأ مهمة بمعرّفها، ولم يجعلها تأخذ `tenantId` أصلًا. أي الطبقات تكشفه؟
5. لماذا نقفل صف المستخدم قبل أن نبحث عن شركة بالاسم نفسه، لا بعده؟
6. لماذا لا ننقل من ليس عضوًا إلى شركته الأخرى وحدنا؟

<br>
<br>

---

## الإجابات

1. لأن الشخص قد يكون مديرًا في شركة وموظفًا في أخرى. الدور صفة لعلاقته بشركة، لا صفة له.
2. صفان، لكل مدة صف. ويمنع التكرار فهرس لا يقبل إلا صفًا واحدًا نهايته فارغة لكل شخص في كل شركة.
3. يرى «لست عضوًا في هذه الشركة»، كأن الشركة غير موجودة. أوقفه الخادم: لم يرسل أي بيانات. والحارس عرض الرسالة فقط.
4. لا TypeScript ولا ESLint، لأنه لا يوجد نوع خاطئ ولا متغير منسي. يكشفه `expectIsolated`، أو المراجعة.
5. لأن الطلب الثاني يجب أن يرى ما حفظه الأول. لو بحث قبل القفل، لما وجد شيئًا، ثم أنشأ شركة ثانية.
6. قد لا ينتبه أنه في شركة أخرى، فيعمل في المكان الخطأ. والانتقال التلقائي قد يدور بلا نهاية.
