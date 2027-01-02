# كيف يدير Loopline أعضاء الشركة؟

> شرح تعليمي لميزة الأعضاء كلها: القائمة، وصلاحية الدعوة، والترقية والتنزيل، وإنهاء العضوية، والمغادرة (S2.5 وS2.6 وS2.7 وS2.9 وS2.10، المهام من 29 إلى 32). الكود المعروض هنا منسوخ من المشروع كما كان في 2027-01-02. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4. الأقسام من 4.1 إلى 4.5 تتبع طلبًا واحدًا، والباقي عن الإجراءات الأخرى.

**قبله:** ملفان لا نعيد ما فيهما هنا:

- [`companies.md`](companies.md): جدول العضويات، والفحص قبل كل طلب، و`NOT_A_MEMBER`.
- [`invitations.md`](invitations.md): جدول الصلاحيات، وترتيب الأقفال، والـ deadlock، وسجل النشاط، و`canInvite`.

---

## 1. ماذا تفعل الميزة؟

سارة مديرة شركة «نسق»، وعمر موظف فيها. صفحة «الأعضاء» تعرض كل من في الشركة، ومن كان فيها. وبجانب كل شخص زر «…» لا يراه إلا المدير التنفيذي.

| الإجراء | من يستطيع؟ | العنوان |
|---|---|---|
| رؤية القائمة | كل عضو | `GET /api/members` |
| السماح بدعوة أشخاص، وإيقافه | المدير التنفيذي، لموظف | `POST /api/members/:id/allow-inviting`، و`/stop-inviting` |
| الترقية إلى مدير تنفيذي | المدير التنفيذي، لموظف | `POST /api/members/:id/promote` |
| التنزيل إلى موظف | المدير التنفيذي، لمدير آخر أو لنفسه | `POST /api/members/:id/demote` |
| إنهاء العضوية | المدير التنفيذي | `POST /api/members/:id/end` |
| مغادرة الشركة | كل عضو، لنفسه | `POST /api/company/leave` |

`:id` هو معرّف **العضوية**، لا معرّف الحساب. العضوية تخص شركة واحدة، فلا يستطيع أحد أن يصل بها إلى شركة أخرى للشخص نفسه.

وقاعدتان تحكمان كل شيء:

1. **يبقى في الشركة مدير تنفيذي واحد على الأقل** (القرار 37).
2. **كل تغيير يعمل من الطلب التالي**، ويُكتب في سجل النشاط.

> **الوضع الآن:** كل هذا يعمل من المتصفح. والكود يُخرج الشخص من فرقه أيضًا عندما تنتهي عضويته، مع أن صفحات الفرق لم تُبنَ بعد. والمهام وطلباتها تأتي مع جداولها.

---

## 2. رحلة طلب واحد

سارة تنهي عضوية عمر:

```mermaid
sequenceDiagram
    actor C as سارة
    participant P as الصفحة
    participant S as الخادم
    participant D as قاعدة البيانات
    C->>P: «…» ثم «إنهاء العضوية»
    P-->>C: سؤال يقول ماذا سيحدث
    C->>P: تؤكد
    P->>S: POST /api/members/ID/end
    S->>D: من صاحبة الجلسة؟ وهل هي عضو في هذه الشركة؟
    S->>D: هل ID من هذه الشركة؟
    S->>D: قفل الشركة، ثم عضوية سارة، ثم عضوية عمر
    S->>S: هل سارة ما زالت مديرة؟ وهل يبقى مدير بعد عمر؟
    S->>D: نهاية العضوية، والصلاحيات، والفرق، والدعوات، والسجل
    Note over S,D: commit
    S-->>P: 200 مع كائن فارغ
    P->>S: GET /api/members من جديد
    S-->>P: عمر بين الأعضاء السابقين
    P-->>C: «انتهت عضوية عمر.»
```

الخطوات بالكلمات:

1. الزر لا يرسل شيئًا. يفتح سؤالًا، لأن الإجراء لا يُعكس بضغطة: عودة عمر تحتاج إلى دعوة جديدة.
2. بعد التأكيد يُرسل الطلب. فيه من يرسل، وأي شركة، وأي عضوية.
3. يفحص الخادم كل ذلك من قاعدة البيانات، ولا يصدّق الصفحة في شيء.
4. يقفل، ثم يفحص **من جديد**، ثم يكتب كل شيء معًا.
5. الجواب فارغ. الصفحة لا تخمّن النتيجة، بل تحمّل القائمة من جديد.

---

## 3. الملفات

**الخادم**، في `server/src/modules/companies/`:

| الملف | عمله |
|---|---|
| `member-routes.ts` | العناوين التي تحت `/api/members` |
| `company-routes.ts` | وفيه عنوان المغادرة |
| `member-service.ts` | القواعد: من يستطيع، وبأي ترتيب، وماذا يتغير |
| `member-repository.ts` | الاستعلامات على العضويات والصلاحيات والفرق |
| `invitation-repository.ts` | الأقفال، وهي نفسها التي تستخدمها الدعوات |
| `activity-log-repository.ts` | الكتابة في سجل النشاط |

وشكل الأجوبة للطرفين في `shared/src/members.ts`.

**الواجهة**، في `web/src/features/companies/`:

| الملف | عمله |
|---|---|
| `members-page.tsx` | الصفحة: القائمة، والرسائل، وأي نافذة مفتوحة |
| `member-table.tsx` | الجدول، والبطاقات على الهاتف |
| `member-menu.tsx` | زر «…» وما فيه |
| `member-question.tsx` | السؤال قبل الترقية والتنزيل والإنهاء |
| `use-members.ts` | الطلبات |
| `company-change.ts` | ما يشترك فيه كل طلب يغيّر شيئًا في الشركة |
| `company-profile-page.tsx` | الملف الشخصي، وفي آخره «مغادرة الشركة» |
| `leave-company.tsx` و`use-leave-company.ts` | سؤال المغادرة، وما بعدها |
| `last-ceo-dialog.tsx` | «أنت المدير التنفيذي الوحيد» |
| `left-company-message.tsx` | «غادرت نسق.» مرة واحدة |

---

## 4. الكود بترتيب التشغيل

### 4.1 من الزر إلى الطلب

ما يظهر في «…» يتبع الشخص، في `member-menu.tsx`:

```tsx
function choicesOf({ role, hasInvitePermission, isYou }: Member): MemberChoice[] {
  if (isYou) return ['demote', 'leave'];
  if (role === 'ceo') return ['demote', 'end'];
  return [hasInvitePermission ? 'stop-inviting' : 'allow-inviting', 'promote', 'end'];
}
```

المدير التنفيذي يستطيع أن يدعو دائمًا، فلا معنى لصلاحية الدعوة عنده، ولا تظهر.

بعد التأكيد ترسل `use-members.ts` الطلب:

```ts
  const mutation = useChange(companyId, ({ userId, membershipId, change }: Change) =>
    apiRequest(changeMemberResponseSchema, `/api/members/${membershipId}/${change}`, {
      method: 'POST',
      userId,
      companyId,
    }),
  );
```

- `change` هي آخر كلمة في العنوان: `end` أو `promote` أو غيرهما.
- `userId` يصبح `X-User-Id`: لمن فُتحت الصفحة. إذا دخل شخص آخر من tab آخر، يُرفض الطلب.
- `companyId` يصبح `X-Company-Id`: الشركة التي في عنوان الصفحة.
- لا يوجد body. كل ما يحتاجه الخادم في العنوان والـ headers.

### 4.2 الخادم: العنوان، ثم الـ service

قبل أن يصل الطلب إلى العنوان يمر بالفحصين المشروحين في القسمين 4.3 و4.4 من [`companies.md`](companies.md). ثم في `member-routes.ts`:

```ts
  router.post('/:id/end', async (req, res) => {
    await members.endMembership(currentMembership(req), rowId(req.params.id));
    res.json({} satisfies ChangeMemberResponse);
  });
```

- `currentMembership(req)` عضوية سارة: معرّفها، وشركتها، ودورها.
- `rowId` تتأكد أن النص معرّف صحيح. وإلا فالجواب `NOT_FOUND`.
- العنوان لا يعرف أي قاعدة. القواعد كلها في الـ service.

والـ service فيها دالة واحدة لكل ما يفعله مدير بعضو، اسمها `changeMember`. أولها فحصان دون أي قفل:

```ts
    const wanted = { tenantId, membershipId: targetId };
    // Before the permission (G1). A former member is found too, and refused further below.
    if (!(await isMembership(db, wanted))) throw new AppError('NOT_FOUND');
    // Here too, so that an employee never holds up the company with its lock.
    if (role !== 'ceo') throw new AppError('FORBIDDEN');
```

- السطر الأول عن **العزل**: `isMembership` تبحث بالمعرّف وبالشركة معًا. عضوية من شركة أخرى كأنها غير موجودة.
- السطر الثاني عن **الصلاحية**. وهو هنا قبل القفل حتى لا يستطيع موظف أن يوقف عمل الشركة بطلبات مرفوضة تأخذ قفلها.

ثم الأقفال:

```ts
    await db.transaction(async (tx) => {
      await lockCompany(tx, { tenantId });
      const actor = await lockMembership(tx, { tenantId, membershipId: actorId });
      // Changed since the request began, for example while it waited for a lock.
      if (actor === undefined) throw new AppError('NOT_A_MEMBER');
      if (actor.role !== 'ceo') throw new AppError('FORBIDDEN');
      const target = await lockMembership(tx, wanted);
      // After the locks, so that a request that had to wait does not save an old time.
      await change(tx, { target, actorId, now: clock() });
    });
```

- `actor` من يفعل، أي سارة. و`target` من يتغير، أي عمر.
- `lockMembership` تعيد العضوية كما هي **الآن**، أو `undefined` إذا انتهت.
- فحص الدور يتكرر. بين الفحصين قد ينتظر الطلب، وقد تُنزَّل سارة أثناء ذلك.
- `change` هي الجزء المختلف: كل إجراء يعطي دالته، والباقي مشترك. فلا يستطيع إجراء جديد أن ينسى قفلًا أو فحصًا.

### 4.3 لماذا نقفل الشركة أولًا؟

هذا هو السؤال الأهم في الميزة. القاعدة: يبقى مدير تنفيذي واحد على الأقل. والفحص بسيط:

```ts
async function requireAnotherCeo(tx: Tx, { tenantId, role }: Membership): Promise<void> {
  if (role === 'ceo' && (await countCeos(tx, { tenantId })) < 2) throw new AppError('LAST_CEO');
}
```

في نسق الآن مديرتان: سارة وريم. كل منهما تضغط «مغادرة الشركة» في اللحظة نفسها.

**دون قفل الشركة:**

| اللحظة | طلب سارة | طلب ريم |
|---|---|---|
| 1 | كم مديرًا؟ 2 | كم مديرًا؟ 2 |
| 2 | إذن أستطيع أن أغادر | إذن أستطيع أن أغادر |
| 3 | commit | commit |

كل طلب فحص القاعدة، وكل طلب كان على حق لحظة الفحص. والنتيجة شركة بلا أي مدير. لا أحد يستطيع أن يرقّي أحدًا، فلا تُصلَح من داخل الموقع أبدًا.

**مع قفل الشركة:**

| اللحظة | طلب سارة | طلب ريم |
|---|---|---|
| 1 | يقفل صف نسق | يصل، وينتظر القفل |
| 2 | كم مديرًا؟ 2. يكتب نهاية العضوية | ينتظر |
| 3 | commit، فينفتح القفل | يأخذ القفل |
| 4 | الجواب 200 | كم مديرًا؟ **1**. الجواب `LAST_CEO` |

العدّ نفسه لم يتغير. تغيّر **متى** نعدّ: بعد القفل، لا قبله.

**ولماذا لا يكفي أن يقفل كل طلب عضويته؟** لأن لكل مديرة صفًا مختلفًا. سارة تقفل صفها، وريم تقفل صفها، ولا تنتظر إحداهما الأخرى. القاعدة عن الشركة كلها، فنقفل الشيء الوحيد الذي يشترك فيه الجميع: صف الشركة.

وهذا يعمل بشرط واحد: **كل** من يغيّر دورًا أو عضوية يأخذ القفل نفسه. لذلك تأخذه الترقية والتنزيل والإنهاء والمغادرة، وقبول الدعوة أيضًا.

**وفائدة ثانية:** سارة تنهي عضوية ريم، وريم تنهي عضوية سارة، معًا. دون قفل الشركة قد تمسك كل منهما صفها وتنتظر صف الأخرى، وهذا deadlock. ومع القفل يدخل طلب واحد فقط، ثم يجد الثاني أن عضوية صاحبته انتهت، فجوابه `NOT_A_MEMBER`.

**وهل يتوقف الموقع أثناء القفل؟** لا. من **يقرأ** لا ينتظر، فالقائمة وكل صفحة تُفتح عاديًا. ينتظر فقط من يغيّر في الشركة نفسها، ولأجزاء من الثانية. والشركات الأخرى لها صفوف أخرى. وترتيب بقية الأقفال في القسم 4.5 من [`invitations.md`](invitations.md).

### 4.4 ماذا تغيّر transaction واحدة عندما تنتهي العضوية؟

الدالة `finishMembership` تعمل للإنهاء وللمغادرة معًا:

| الجدول | ما يتغير | لماذا لا يجوز أن يُنسى؟ |
|---|---|---|
| `memberships` | `ended_at` فيها الوقت. الدور يبقى، وتعرضه القائمة «آخر دور» | هذا هو ما يوقف الوصول |
| `permission_grants` | `revoked_at` لكل صلاحية سارية | السجل يقول إن الصلاحية انتهت، ومتى |
| `team_members` | `left_at` في كل فريق هو فيه | لا يبقى في فريق من ليس في الشركة |
| `invitations` | `cancelled` لدعواته المعلّقة بدور مدير تنفيذي | نرى السبب بعد قليل |
| `activity_log` | سطر لكل تغيير مما سبق | نعرف من فعل ماذا |

أولها:

```ts
  await saveMembershipEnd(tx, { tenantId, membershipId, endedAt: now });
  await log({
    ...ofPerson,
    // Nobody ends their own membership: they leave, whatever the request was (D193).
    action: actorId === membershipId ? 'membership_left' : 'membership_ended',
    teamId: null,
    details: { role: target.role },
  });
```

ثم الصلاحيات:

```ts
  const revokedBy = actorId;
  const grants = await revokeAllGrants(tx, { tenantId, membershipId, revokedBy, revokedAt: now });
  for (const { permission, teamId } of grants) {
    await log({ ...ofPerson, action: 'permission_revoked', teamId, details: { permission } });
  }
```

- `revokeAllGrants` تغيّر كل الصفوف السارية بأمر واحد، وتعيد ما غيّرته. فنكتب سطرًا لكل صلاحية انتهت فعلًا، ولا سطر إذا لم توجد.
- `now` واحدة في كل الكتابات. لذلك ترى الوقت نفسه في أسطر السجل كلها.
- والفرق بعدها بالطريقة نفسها. وإذا كان عمر السكرام ماستر، فسطر آخر يقول إن المنصب فارغ.

**لماذا كلها معًا؟** تخيل أن العضوية انتهت، ثم تعطل الخادم قبل الدعوات. عمر خارج الشركة، ودعواته ما زالت تعمل، ولا أحد يعرف. في transaction واحدة هذا غير ممكن: كلها أو لا شيء. وحتى سطر السجل شرط: إذا لم يُكتب، لا تنتهي العضوية.

**ولماذا تُلغى دعواته بدور مدير تنفيذي؟** لأن مديرًا يتوقع أن يُزال قد يدعو إيميلًا ثانيًا له بهذا الدور. يُزال اليوم، ويقبل الدعوة غدًا، فيعود مديرًا (القرار 173). أما الدعوات بدور موظف فتبقى صالحة، لأن أكثرها لأشخاص حقيقيين ينتظرون. ولذلك يقول السؤال قبل الإنهاء إنها تبقى، وإن إلغاءها من صفحة الدعوات.

**وما الذي لا يتغير؟** الحساب، والجلسة، والملف الشخصي، وشركاته الأخرى، و`last_company_id`.

### 4.5 لماذا يتوقف الوصول من الطلب التالي؟

لاحظ ما لم نفعله: لم نُخرج عمر من الموقع، ولم نرسل شيئًا إلى متصفحه. كتبنا وقتًا في عمود واحد. فكيف يتوقف كل شيء؟

لأن الخادم **لا يتذكر** أن عمر عضو. يسأل قاعدة البيانات في كل طلب، قبل أي عنوان داخل الشركة، وفي السؤال هذا الشرط، في `company-repository.ts`:

```ts
      and(
        eq(memberships.tenantId, tenantId),
        eq(memberships.userId, userId),
        isNull(memberships.endedAt),
      ),
```

قبل الـ commit يجد الاستعلام صفًا. وبعده لا يجد، فالجواب `NOT_A_MEMBER`. لا توجد نسخة قديمة في مكان آخر ننتظر أن تنتهي.

| أين كان طلب عمر لحظة الـ commit؟ | ماذا يحدث؟ |
|---|---|
| لم يُرسل بعد | يُرفض |
| قراءة مرّت من الفحص قبل لحظة | تكتمل مرة واحدة، والتالية تُرفض |
| تغيير ينتظر قفل الشركة | يفحص العضوية من جديد بعد القفل، فيُرفض |

السطر الأخير هو سبب الفحص الثاني في القسم 4.2. دونه قد يدعو عمر شخصًا بعد أن انتهت عضويته.

**وماذا يرى عمر إذا كانت صفحته مفتوحة؟** ما كان على الشاشة يبقى حتى يضغط شيئًا، أو يعود إلى النافذة. عندها يُرسل طلب، ويُرفض، فتظهر «لست عضوًا في هذه الشركة» وتُنسى بيانات نسق من المتصفح. الكود في القسم 4.12 من [`companies.md`](companies.md).

### 4.6 الجواب يعود إلى الصفحة

الجواب كائن فارغ. الحالة 200 تقول إن كل شيء حُفظ. ثم في `company-change.ts`:

```ts
    onSuccess: (_answer, input) =>
      afterwards ? afterwards(input) : loadAgain(queryClient, companyId),
    onError: async (error) => {
      if (hasCode(error, 'USER_CHANGED')) await loadChangedUser(queryClient);
      // The saved invitation, the new state of a row, or a permission that is gone.
      if (hasCode(error, ...OLD_LIST)) await loadAgain(queryClient, companyId);
    },
```

- `loadAgain` تحمّل بيانات الشركة من جديد: القائمة، وما تستطيع سارة أن تفعله.
- تنتظر الصفحة وصول القائمة قبل أن تغلق السؤال. فتظهر الرسالة والقائمة الجديدة معًا.
- وبعد أخطاء مثل `STALE_STATE` نحمّلها أيضًا، لأن الخطأ نفسه يعني أن ما على الشاشة قديم.

### 4.7 القائمة: استعلام واحد للحاليين والسابقين

`findMemberships` تقرأ كل عضويات الشركة، الفعّالة والمنتهية، في استعلام واحد. لو كانا استعلامين، وغادر عمر بينهما، لظهر في القائمتين أو اختفى منهما.

من غادر وعاد له أكثر من صف. هذه الدالة في `member-service.ts` تختار السابقين:

```ts
function formerOf(rows: MembershipRow[]): FormerMember[] {
  const seen = new Set(rows.filter(isActive).map(({ userId }) => userId));
  return rows
    .flatMap(({ endedAt, ...row }) => (endedAt === null ? [] : [{ ...row, endedAt }]))
    .toSorted((a, b) => b.endedAt.getTime() - a.endedAt.getTime())
    .filter(({ userId }) => {
      const isLatest = !seen.has(userId);
      seen.add(userId);
      return isLatest;
    })
```

1. `seen` مجموعة فيها من هو عضو الآن. لا يظهر بين السابقين، ولو غادر من قبل.
2. `flatMap` تُبقي الصفوف المنتهية فقط.
3. `toSorted` ترتّبها: آخر من غادر أولًا.
4. `filter` تأخذ أول صف لكل شخص، أي أحدث عضوية له. والباقي يُترك.

ثم تُعاد لكل شخص: الاسم، والإيميل، وآخر دور، ووقت النهاية.

### 4.8 صلاحية الدعوة

القسم 4.2 من [`invitations.md`](invitations.md) يشرح ما تسمح به الصلاحية، ولماذا لا نحذف صفها. والجديد هنا هو من يكتب الصف:

```ts
        const isGranted = await lockInviteGrant(tx, { tenantId, membershipId });
        if (change === 'revoke') {
          if (!isGranted) throw new AppError('STALE_STATE');
          await takePermission(tx, { tenantId, membershipId, actorId, now });
          return;
        }
        if (isGranted) throw new AppError('ALREADY_GRANTED');
```

بعدها تُكتب الصلاحية وسطر `permission_granted` في السجل.

إذا ضغطت مديرتان «السماح» معًا، فالثانية تنتظر القفل، ثم تجد الصلاحية موجودة: `ALREADY_GRANTED`. صف واحد، وسطر واحد في السجل. والمنح والسحب بلا سؤال، لأن كلًا منهما يعكس الآخر بضغطة.

### 4.9 الترقية والتنزيل

الاثنان دالة واحدة، `changeRole`. هذا جزؤها الأخير، بعد كتابة الدور وسطر السجل:

```ts
        if (role === 'employee') {
          await cancelCeoInvitations(tx, { tenantId, membershipId, actorId, now });
        } else if (await lockInviteGrant(tx, { tenantId, membershipId })) {
          // Otherwise it would come back by itself with a later demotion (D162).
          await takePermission(tx, { tenantId, membershipId, actorId, now });
        }
```

| | الترقية | التنزيل |
|---|---|---|
| الفحص | ليس مديرًا من قبل | ليس آخر مدير |
| الصلاحية | تنتهي | لا توجد أصلًا |
| دعواته بدور مدير تنفيذي | — | تُلغى |
| فرقه | تبقى | تبقى |

**لماذا تنتهي الصلاحية مع الترقية؟** المدير يدعو بحكم دوره، فلا يحتاجها. ولو بقي صفها، لعادت وحدها إذا نُزّل بعد سنة، دون أن يقرر أحد ذلك.

**وكيف تُسلَّم الشركة لغيرك؟** لا يوجد إجراء خاص: ترقّي شخصًا، ثم تنزّل نفسك. وبينهما مديران، فلا تبقى الشركة بلا مدير في أي لحظة.

### 4.10 المغادرة

المغادرة لا تمر من `changeMember`، لأن كل عضو يستطيعها. لكنها تبدأ بالقفل نفسه وتنتهي بالدالة نفسها:

```ts
        // The company first, as above, also for an employee: they can become a CEO meanwhile.
        await lockCompany(tx, { tenantId });
        const own = await lockMembership(tx, { tenantId, membershipId });
        // A second request, or a CEO was faster.
        if (own === undefined) throw new AppError('NOT_A_MEMBER');
        await finishMembership(tx, own, { actorId: membershipId, now: clock() });
```

لا يوجد معرّف في العنوان: الشخص لا يستطيع أن «يغادر» عن غيره.

والمختلف هو الصفحة. لو حمّلت بيانات الشركة من جديد كالعادة، لرأى من غادر «لست عضوًا في هذه الشركة»، كأن خطأً حدث. لذلك تعطي `use-leave-company.ts` دالة أخرى لما بعد النجاح:

```ts
    // The server knows which company opens now.
    await loadChangedUser(queryClient);
    const user = signedInUser(queryClient);
    // Somebody else signed in, or nobody is. RequireUser opens their page.
    if (user?.id !== userId) return;
    // No answer. The person did leave, and the start page asks the server again by itself.
    const next = user.companyId === id ? { ...user, companyId: null } : user;
    await updateCurrentUser(queryClient, next);
    queryClient.setQueryData<Left>(LEFT_KEY, { id, name });
    await navigate(firstPageFor(next), { replace: true });
```

1. نسأل الخادم «من أنا؟»، وفي الجواب الشركة التي تُفتح الآن. الخادم يتجاوز الشركة التي انتهت عضويتها.
2. نحفظ اسم الشركة التي غادرها في ذاكرة الصفحة فقط.
3. ننتقل: إلى شركته الأخرى، أو إلى `/start`.
4. الصفحة الجديدة تعرض «غادرت نسق.» وتنسى الاسم. فلا تعود الرسالة بعد التحديث.

---

## 5. ماذا يحدث عند الفشل؟

| ماذا حدث | الجواب | ماذا يرى؟ |
|---|---|---|
| الشخص من شركة أخرى، أو معرّف خاطئ | `NOT_FOUND` | القائمة الجديدة، و«تغيّرت بيانات هذا العضو» |
| من يضغط لم يعد مديرًا | `FORBIDDEN` | «هذا الإجراء للمدير التنفيذي فقط» |
| سبقه مدير آخر: الشخص غادر، أو له الدور الجديد | `STALE_STATE` | القائمة الجديدة، و«تغيّرت بيانات هذا العضو» |
| له الصلاحية من قبل | `ALREADY_GRANTED` | رسالة تقول ذلك |
| هو المدير الوحيد | `LAST_CEO` | نافذة «أنت المدير التنفيذي الوحيد» |
| من يضغط لم يعد عضوًا | `NOT_A_MEMBER` | «لست عضوًا في هذه الشركة» |
| لا اتصال، أو عطل | `INTERNAL` | السؤال يبقى مفتوحًا وفيه الخطأ |

في كل هذه الحالات لم يُحفظ شيء. وهناك استثناء واحد: إذا انقطع الاتصال **بعد** الـ commit، فالتغيير حُفظ والصفحة لا تعرف. المحاولة الثانية آمنة: تأخذ `STALE_STATE` أو `ALREADY_GRANTED`، وتُحمَّل القائمة الصحيحة. وفي المغادرة تأخذ `NOT_A_MEMBER`.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `members.test.ts` | القائمة، ومن غادر وعاد، والصلاحية منحًا وسحبًا |
| `change-role.test.ts` | الترقية والتنزيل، وآخر مدير، والطلبات المتزامنة |
| `end-membership.test.ts` | كل ما ينتهي مع العضوية، والمغادرة، والطلبات المتزامنة |
| `members-page.test.tsx` | الأزرار والأسئلة والرسائل باللغتين، ولوحة المفاتيح |
| `leave-company.test.tsx` | المغادرة من المكانين، وأن «لست عضوًا» لا تظهر في الطريق |
| `e2e/members.spec.ts` | الرحلات في متصفح حقيقي، وبعرض الهاتف |

### اختبار واحد بالتفصيل

مثال القسم 4.3 نفسه، مديرتان تغادران معًا:

```ts
  it('both CEOs leave: one stays', async () => {
    await inWorld(async ({ sara, reem, nasaq, leave }) => {
      const codes = await meet([sara, reem].map((ceo) => () => leave(ceo)));
      expect(codes.map(String).toSorted()).toEqual(['200', 'LAST_CEO']);
      expect(await ceos(nasaq)).toHaveLength(1);
    });
  });
```

- `inWorld` تجهّز شركتين وأشخاصًا في قاعدة بيانات الاختبار.
- `meet` تجعل الطلبين يقفان معًا عند قفل الشركة، ثم تتركهما. فلا نعتمد على الحظ. كيف تعمل؟ في القسم 6 من [`invitations.md`](invitations.md).
- `toSorted` لأننا لا نعرف من تسبق. ولا يهم: المهم أن واحدة تنجح، والأخرى `LAST_CEO`.
- والسطر الأخير يسأل قاعدة البيانات نفسها، لا الجواب: بقي مدير واحد.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. معنى خيارات `curl` في القسم 7 من [`verification-code.md`](verification-code.md).

**التجهيز: قاعدة بيانات ومنافذ للتجارب وحدها.** لا تحتاج أن توقف `npm run dev`، ولا يتغير شيء في قاعدة التطوير. في terminal أول:

```sh
docker compose up -d
docker compose exec -T db sh -c 'createdb -U "$POSTGRES_USER" loopline_members'
export DATABASE_URL=postgres://loopline:loopline@127.0.0.1:5433/loopline_members
export PORT=3100 APP_URL=http://localhost:5273
npm run db:migrate
npm run dev -w server
```

العنوان في السطر الثالث بقيم `.env.example`. إذا غيّرت كلمة المرور أو المنفذ في `.env`، فاستخدم قيمك. وما نكتبه بـ `export` يتقدّم على ما في `.env`، في هذا الـ terminal فقط.

وفي terminal ثانٍ، الصفحات:

```sh
PORT=3100 npm run dev -w web -- --port 5273 --strictPort
```

وفي terminal ثالث، ثلاث دوال قصيرة نستخدمها في كل التجارب:

```sh
sql() { docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d loopline_members '"$1"; }
api() {
  who=$1; method=$2; path=$3; shift 3
  curl -s -w ' %{http_code}\n' -b "/tmp/members-$who.txt" -H "X-Company-Id: $NASAQ" \
    -H 'Content-Type: application/json' -X "$method" "http://127.0.0.1:3100/api$path" "$@"
}
member() {
  echo "select m.id from memberships m join users u on u.id = m.user_id
    where u.name = '$1' and m.ended_at is null;" | sql -At
}
```

- `sql` ترسل SQL إلى قاعدة التجارب.
- `api` ترسل طلبًا باسم شخص: `api Sara GET /members`. وتطبع الجواب، ثم رقم الحالة.
- `member` تعيد معرّف عضوية الشخص الآن.

ثم حسابان:

```sh
for who in Sara Omar; do
  curl -s -w '\n' -c /tmp/members-$who.txt -H 'Content-Type: application/json' \
    -d "{\"name\":\"$who\",\"email\":\"learn-members-$who@example.com\",\"password\":\"camel under the moon\",\"locale\":\"ar\"}" \
    http://127.0.0.1:3100/api/auth/sign-up
done
```

خذ الرمزين من `http://localhost:8025`. ضع رمز سارة مكان `111111`، ورمز عمر مكان `222222`:

```sh
curl -s -w '\n' -b /tmp/members-Sara.txt -c /tmp/members-Sara.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"111111"}' http://127.0.0.1:3100/api/auth/sign-up/verify
curl -s -w '\n' -b /tmp/members-Omar.txt -c /tmp/members-Omar.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"222222"}' http://127.0.0.1:3100/api/auth/sign-up/verify
```

ثم شركة لسارة، ودالة تُدخل عمر إليها بدعوة. سنحتاجها أكثر من مرة:

```sh
NASAQ=$(curl -s -b /tmp/members-Sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Nasaq"}' http://127.0.0.1:3100/api/companies \
  | grep -o '"companyId":"[^"]*"' | cut -d '"' -f 4)
omar_joins() {
  api Sara POST /invitations -d '{"email":"learn-members-Omar@example.com","role":"employee"}'
  invitation=$(api Omar GET /received-invitations \
    | grep -o '"id":"[^"]*"' | head -1 | cut -d '"' -f 4)
  api Omar POST "/received-invitations/$invitation/accept"
}
omar_joins
```

### التجربة 1: صلاحية تعمل من الطلب التالي

عمر يدعو لينا قبل الصلاحية، وبعدها، وبعد سحبها:

```sh
LINA='{"email":"learn-members-Lina@example.com","role":"employee"}'
api Omar POST /invitations -d "$LINA"
api Sara POST "/members/$(member Omar)/allow-inviting"
api Omar POST /invitations -d "$LINA"
api Sara POST "/members/$(member Omar)/allow-inviting"
api Sara POST "/members/$(member Omar)/stop-inviting"
api Omar GET /invitations
sql <<'SQL'
select permission, granted_at, revoked_at from permission_grants;
SQL
```

**ماذا ترى؟**

- الأول `FORBIDDEN` و403. وبعد السماح: 201. لم يخرج عمر ولم يدخل من جديد.
- السماح مرة ثانية: `ALREADY_GRANTED` و409.
- بعد السحب: `FORBIDDEN` من جديد.
- في الجدول صف واحد، وفيه الوقتان. السحب كتب وقتًا، ولم يحذف شيئًا.

### التجربة 2: أنهِ عضوية مدير، واقرأ ما تغيّر

عمر يأخذ الصلاحية، ثم يُرقّى، ثم يدعو إيميلًا ثانيًا له بدور مدير تنفيذي. ثم تنهي سارة عضويته:

```sh
api Sara POST "/members/$(member Omar)/allow-inviting"
api Sara POST "/members/$(member Omar)/promote"
api Omar POST /invitations -d '{"email":"learn-members-Omar2@example.com","role":"ceo"}'
api Sara POST "/members/$(member Omar)/end"
api Omar GET /members
api Omar GET /auth/me
sql <<'SQL'
select action, created_at from activity_log order by created_at, id;
select email, role, status from invitations order by id;
select u.name, m.role, m.ended_at from memberships m join users u on u.id = m.user_id;
SQL
```

**ماذا ترى؟**

- `/members` يعطي `NOT_A_MEMBER` و403. لكن `/auth/me` يعطي 200: عمر ما زال داخل الموقع، و`companyId` صارت `null`.
- في السجل `member_promoted` و`permission_revoked` لهما **الوقت نفسه**، لأنهما من transaction واحدة. وكذلك `membership_ended` و`invitation_cancelled` في آخره.
- دعوة `Omar2` صارت `cancelled`. ودعوة لينا ما زالت `pending`، لأنها بدور موظف.
- صف عمر باقٍ، وفيه `ended_at`.

### التجربة 3: مديران يغادران في اللحظة نفسها

نعيد عمر ونرقّيه. ثم نمسك قفل الشركة 5 ثوانٍ من `psql`، حتى يلتقي الطلبان عنده:

```sh
omar_joins
api Sara POST "/members/$(member Omar)/promote"
sql <<'SQL' &
begin;
select name from companies for no key update;
select pg_sleep(5);
commit;
SQL
sleep 2
api Omar GET /company
api Sara POST /company/leave &
api Omar POST /company/leave &
sleep 1
sql <<'SQL'
select wait_event_type, left(query, 50) as query from pg_stat_activity
where datname = current_database() and wait_event_type = 'Lock';
SQL
wait
sql <<'SQL'
select u.name, m.role from memberships m join users u on u.id = m.user_id
where m.ended_at is null;
SQL
```

**ماذا ترى؟**

- `GET /company` يجيب فورًا والقفل ممسوك. القراءة لا تنتظر.
- الجدول الأول فيه صفان: الطلبان واقفان عند قراءة `companies`.
- بعد انتهاء الثواني الخمس: جواب 200، وجواب `LAST_CEO` و409.
- بقي شخص واحد، ودوره `ceo`. قد يكون سارة أو عمر، حسب من سبق.

### التجربة 4: أنهِ العضوية والصفحة مفتوحة

هذه التجربة تحتاج سارة مديرة وعمر موظفًا. إذا بقي عمر في التجربة السابقة، فأعد سارة أولًا بهذه الأوامر. وإذا بقيت سارة، فاستخدم `omar_joins` وحدها:

```sh
api Omar POST /invitations -d '{"email":"learn-members-Sara@example.com","role":"ceo"}'
invitation=$(api Sara GET /received-invitations \
  | grep -o '"id":"[^"]*"' | head -1 | cut -d '"' -f 4)
api Sara POST "/received-invitations/$invitation/accept"
api Sara POST "/members/$(member Omar)/demote"
```

1. افتح **نافذة خاصة** على `http://localhost:5273`. المتصفح يشترك في الـ cookies بين كل منافذ `localhost`، والنافذة الخاصة تحمي دخولك في موقع التطوير.
2. ادخل بالإيميل `learn-members-Omar@example.com` وكلمة المرور `camel under the moon`، ثم الرمز من Mailpit.
3. اختر «لا أبرمج»، واضغط «متابعة». ثم افتح «الأعضاء».
4. في الـ terminal، أنهِ عضويته:

```sh
api Sara POST "/members/$(member Omar)/end"
```

5. انظر إلى الصفحة دون أن تضغط شيئًا. ثم اضغط «الرئيسية»، ثم الزر الذي يظهر.

**ماذا ترى؟**

- ليس عند عمر زر «…» بجانب أحد، لأنه موظف.
- بعد الأمر قد تبقى القائمة على الشاشة. الخادم لا يرسل شيئًا إلى المتصفح. وإذا عدت إلى النافذة من نافذة أخرى، تسأل الصفحة الخادم وحدها، فتظهر الرسالة قبل أن تضغط.
- بعد «الرئيسية»: «لست عضوًا في هذه الشركة»، واختفت القائمة الجانبية.
- بعد الزر: «كيف تريد أن تبدأ؟». ما زال داخل الموقع.

**كيف تتراجع عن التجارب الأربع؟** أوقف الأمرين في الـ terminal الأول والثاني بـ `Ctrl+C`. ثم في الثالث:

```sh
docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" loopline_members'
rm -f /tmp/members-Sara.txt /tmp/members-Omar.txt
```

وفي الأول `unset DATABASE_URL PORT APP_URL`، أو أغلقه. ثم احذف رسائل التجربة من صفحة Mailpit.

### التجربة 5: احذف قفل الشركة

التجربتان الباقيتان تغيّران الكود وتشغّلان الاختبارات. تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/companies/member-service.ts
```

> **هذا الأمر يغيّر ملف كود:** يحذف `lockCompany` من `changeMember` ومن المغادرة.

```sh
sed -i '/await lockCompany(tx, { tenantId });/d' server/src/modules/companies/member-service.ts
npx vitest run --project server server/src/modules/companies/end-membership.test.ts
```

**ماذا ترى؟** يفشل 8 اختبارات من 22، وكلها تحت `requests at the same time`. والسبب فيها: `the calls did not all wait for the lock`. والاختبارات الـ 14 التي ترسل طلبًا بعد طلب تنجح كلها. من يجرّب الصفحة وحده لن يرى هذا الخطأ أبدًا.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/companies/member-service.ts
```

### التجربة 6: انسَ دعوات المدير الذي غادر

> **هذا الأمر يغيّر ملف كود:** يحذف إلغاء الدعوات من آخر `finishMembership`، ولا يلمس التنزيل.

```sh
sed -i '/^  await cancelCeoInvitations(/d' server/src/modules/companies/member-service.ts
npx vitest run --project server server/src/modules/companies/end-membership.test.ts
```

**ماذا ترى؟** يفشل 3 اختبارات من 22. أحدها `a CEO: cancels what they sent for the role ceo (D173)`، وفيه الدعوة `pending` بدل `cancelled`. أي أن من غادر يستطيع أن يعود مديرًا بدعوة أرسلها لنفسه.

**كيف تتراجع؟**

```sh
git restore server/src/modules/companies/member-service.ts
```

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. في الشركة مديرتان، وكل منهما تنزّل نفسها في اللحظة نفسها. ما الجوابان؟ ولماذا؟
2. لماذا لا يكفي أن يقفل كل طلب عضوية صاحبه؟
3. انتهت عضوية عمر، ولم نحذف جلسته. لماذا لا يستطيع أن يقرأ شيئًا من نسق؟
4. لماذا يُفحص دور المدير مرتين، قبل القفل وبعده؟
5. أُزيل عمر، ثم عاد بدعوة جديدة. هل تعود صلاحيته في الدعوة؟ وأين يظهر في القائمة؟
6. غادرت سارة وكانت قد دعت شخصين، واحدًا بدور موظف وآخر بدور مدير تنفيذي. ماذا يحدث للدعوتين؟

<br>
<br>

---

## الإجابات

1. الأول 200، والثاني `LAST_CEO`. الثاني انتظر قفل الشركة، ثم عدّ المديرين بعد أن حُفظ الأول، فوجد واحدًا فقط.
2. لأن الصفين مختلفان، فلا ينتظر أحد أحدًا. القاعدة عن الشركة كلها، فالقفل على صف الشركة.
3. الجلسة تقول من هو، ولا تقول في أي شركة هو. العضوية تُقرأ من قاعدة البيانات في كل طلب، وشرطها أن `ended_at` فارغة.
4. قبل القفل، حتى لا يأخذ موظف قفل الشركة بلا فائدة. وبعده، لأن دور المدير قد تغيّر وهو ينتظر.
5. لا. له عضوية جديدة، والصلاحية كانت على القديمة وانتهت معها. ويظهر بين الأعضاء الحاليين فقط.
6. دعوة الموظف تبقى صالحة. ودعوة المدير التنفيذي تُلغى في الـ transaction نفسها، ولها سطر في السجل.
