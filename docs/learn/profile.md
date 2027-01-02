# كيف يحفظ Loopline الاسم والتخصصات؟

> شرح تعليمي للملف الشخصي، من الصفحة إلى قاعدة البيانات (المهمتان 16 و17). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-30. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

**قبله:** أربعة ملفات لا نعيد ما فيها هنا:

- [`verification-code.md`](verification-code.md): قفل الصفوف، والطلبات في اللحظة نفسها.
- [`sign-up.md`](sign-up.md): الجلسة، و`requireUser`، وفحص مصدر الطلب.
- [`sign-up-pages.md`](sign-up-pages.md): النماذج، وZod، و`useQuery` و`useMutation`.
- [`sign-in.md`](sign-in.md): `RequireUser`، ونسيان بيانات الشخص السابق.

---

## 1. ماذا تفعل الميزة؟

المستخدم يفتح «الملف الشخصي» من قائمة الحساب، فيعدّل اسمه، ويختار ما يعمل فيه: Frontend أو Backend أو Database أو Mobile، أو «لا أبرمج».

الميزة مسؤولة عن:

- حفظ الاسم والتخصصات **معًا**: يُحفظ كل شيء، أو لا يُحفظ شيء.
- التفريق بين من اختار «لا أبرمج» ومن لم يحفظ ملفه بعد.
- خيار «Full-stack» الذي يحدد اثنين معًا، ولا يُخزَّن.
- ألا يُحفظ نموذج شخص في حساب شخص آخر.

**عناوين الـ API:**

| العنوان | عمله |
|---|---|
| `GET /api/profile` | يعيد المستخدم وتخصصاته |
| `PUT /api/profile` | يستبدل الاسم والتخصصات كلها، ويعيد الشكل نفسه |

`PUT` معناها: ضع هذا **مكان** الموجود. الصفحة ترسل القائمة الكاملة دائمًا، ولا ترسل «أضف هذا» أو «احذف ذاك».

لا يوجد معرّف مستخدم في العنوان. الخادم يعرف صاحب الملف من الجلسة، فلا يستطيع أحد أن يطلب ملف غيره.

> **الوضع الآن:** الصفحة خطوة للمستخدم الجديد بعد إنشاء شركته، وعنوانها `/profile`. وبعد ذلك مكانها داخل الشركة، مع القائمة الجانبية، وعنوانها `/companies/<id>/profile`. الشركة وصفحاتها في [`companies.md`](companies.md). وتحت النموذج قسم منفصل لكلمة المرور، يظهر بعد أول حفظ، وشرحه في [`change-password.md`](change-password.md). وداخل الشركة قسم أخير، «مغادرة الشركة»، وشرحه في [`members.md`](members.md).

---

## 2. الرحلة من النموذج إلى الصفوف

```mermaid
sequenceDiagram
    actor U as المستخدم
    participant P as الصفحة
    participant S as الخادم
    participant D as قاعدة البيانات
    U->>P: يفتح /profile
    P->>S: GET /api/profile
    S-->>P: المستخدم وتخصصاته
    U->>P: يختار ثم يضغط «متابعة»
    P->>S: PUT /api/profile + X-User-Id
    S->>S: من صاحب الجلسة؟ وهل هو من فُتحت له الصفحة؟
    S->>S: هل البيانات صحيحة؟
    S->>D: تعديل صف المستخدم (وقفله)
    S->>D: حذف التخصصات القديمة
    S->>D: إضافة الجديدة، ثم commit
    S-->>P: ما حُفظ
```

في أول حفظ اسم الزر «متابعة»، وبعده تنتقل الصفحة. وفي كل حفظ لاحق اسمه «حفظ»، وتبقى الصفحة وتقول «تم الحفظ.».

---

## 3. الملفات

**الخادم**، في `server/src/`:

| الملف | عمله |
|---|---|
| `db/schema.ts` | جدول `user_specialties` |
| `modules/accounts/profile-routes.ts` | العنوانان |
| `modules/accounts/profile-service.ts` | القراءة، والحفظ في transaction واحدة |
| `modules/accounts/profile-repository.ts` | الاستعلامات |
| `modules/accounts/require-user.ts` | من صاحب الجلسة؟ ومنها يأتي `USER_CHANGED` |

**الواجهة**، في `web/src/features/accounts/`:

| الملف | عمله |
|---|---|
| `profile-page.tsx` | الصفحة والنموذج |
| `profile-choices.ts` | قواعد الاختيار، دون أي شيء يظهر على الشاشة |
| `specialties-field.tsx` | المربعات |
| `use-profile.ts` | القراءة والحفظ |
| `session.ts` و`use-current-user.ts` | ماذا يحدث عندما يتغير المستخدم |

و`shared/src/accounts.ts` فيه شكل الطلب والجواب، للطرفين.

---

## 4. الكود بترتيب التشغيل

### 4.1 الجدول: صف لكل تخصص

الشخص الواحد له عدة تخصصات. لذلك لا نضعها في عمود واحد في `users`، بل في جدول خاص، وكل تخصص صف:

| `user_id` | `specialty` |
|---|---|
| سارة | `frontend` |
| سارة | `backend` |
| عمر | `mobile` |

والتعريف في `schema.ts`:

```ts
  {
    userId: userId(),
    specialty: text('specialty', { enum: ['frontend', 'backend', 'database', 'mobile'] }).notNull(),
  },
  (table) => [
    // Starts with user_id, so it is also the index for finding the rows of one user.
    primaryKey({ name: 'user_specialties_pk', columns: [table.userId, table.specialty] }),
    check(
      'user_specialties_specialty_check',
      sql`${table.specialty} in ('frontend', 'backend', 'database', 'mobile')`,
    ),
  ],
```

- **المفتاح الأساسي من عمودين معًا.** قد تتكرر سارة، وقد يتكرر `backend`، لكن الاثنين معًا لا يتكرران. فلا يمكن حفظ التخصص نفسه مرتين للشخص نفسه.
- **`check`** تجعل PostgreSQL نفسها ترفض أي كلمة أخرى، حتى لو كان في كودنا خطأ.

**لماذا لا نكتبها نصًا واحدًا، مثل `frontend,backend`؟** لأن سؤالًا مثل «من يعمل في Backend؟» يصبح بحثًا داخل نص. ومع الصفوف هو شرط بسيط. وقاعدة البيانات لا تستطيع أن تفحص كل كلمة داخل نص.

### 4.2 شكل الطلب

في `shared/src/accounts.ts`:

```ts
/** PUT /api/profile. An empty list means "I don't code" (D134), so the list is required. */
export const saveProfileRequestSchema = z.object({
  name: personNameSchema,
  specialties: z.array(specialtySchema),
});
```

- حذفنا من هذا المقطع `.meta()`، وهو وصف الحقل في توثيق الـ API.
- `personNameSchema` هي قاعدة الاسم نفسها في التسجيل.
- `z.array(specialtySchema)` قائمة، وكل عنصر فيها واحد من الأربعة.
- قائمة فارغة `[]` مقبولة. وطلب بلا `specialties` مرفوض بالخطأ `VALIDATION`. نرى السبب في القسم 4.5.

### 4.3 الحفظ: كل شيء أو لا شيء

في `profile-service.ts`:

```ts
    saveProfile: async (userId, { name, specialties: chosen }) => {
      const specialties = inOrder(chosen);
      return db.transaction(async (tx) => {
        const user = await updateProfile(tx, userId, { name, now: clock() });
        if (user === undefined) throw new Error('the user of the session was not found');
        await replaceSpecialties(tx, userId, specialties);
        return { user, specialties };
      });
    },
```

- `inOrder` ترتّب القائمة دائمًا بالترتيب نفسه، وتحذف المكرر.
- `updateProfile` تعدّل صف المستخدم.
- `replaceSpecialties` تستبدل الصفوف.

والاستبدال حذف ثم إضافة:

```ts
  await tx.delete(userSpecialties).where(eq(userSpecialties.userId, userId));
  if (specialties.length === 0) return;
  await tx.insert(userSpecialties).values(specialties.map((specialty) => ({ userId, specialty })));
```

`map` تحوّل كل تخصص إلى صف. وإذا كانت القائمة فارغة، نتوقف بعد الحذف، فلا يبقى أي صف.

**لماذا لا نحسب الفرق، فنحذف ما أُلغي ونضيف الجديد فقط؟** عندنا أربعة صفوف على الأكثر. الحذف والإضافة أبسط، والنتيجة نفسها.

**وإذا انقطع العمل بعد الحذف وقبل الإضافة؟** هنا فائدة الـ transaction. الأوامر الثلاثة وحدة واحدة:

| اللحظة | ما حدث | ماذا يرى الآخرون؟ |
|---|---|---|
| 1 | الاسم تعدّل | الاسم القديم |
| 2 | الصفوف القديمة حُذفت | الصفوف القديمة |
| 3 | فشلت الإضافة | — |
| 4 | PostgreSQL تلغي كل شيء (rollback) | الاسم القديم والصفوف القديمة |

لا أحد يرى نصف حفظ. والسر في كلمة `tx`: كل دالة تستقبلها وتكتب من خلالها. لو كتبت دالة من خلال `db`، لخرجت كتابتها من الوحدة، وبقيت بعد الإلغاء. جرّب ذلك بنفسك في التجربة 4.

### 4.4 حفظان في اللحظة نفسها

سارة فتحت صفحتها في tab ثانٍ أيضًا. اختارت Frontend في الأول وMobile في الثاني، وحفظت الاثنين معًا. دون ترتيب قد يحدث هذا:

1. الأول يحذف الصفوف القديمة، والثاني يحذفها أيضًا.
2. الأول يضيف `frontend`.
3. الثاني يضيف `mobile`.

النتيجة: `frontend` و`mobile` معًا. وهذا لم تختره سارة في أي tab.

ما يمنع ذلك هو **الترتيب**: نعدّل صف المستخدم أولًا. وكل `UPDATE` في PostgreSQL يقفل الصف حتى تنتهي الـ transaction.

```mermaid
sequenceDiagram
    participant A as الحفظ الأول
    participant D as صف سارة في users
    participant B as الحفظ الثاني
    A->>D: UPDATE (قفل)
    B->>D: UPDATE
    Note over B,D: ينتظر
    A->>A: حذف وإضافة
    A->>D: commit
    D-->>B: القفل لك الآن
    B->>B: حذف ما أضافه الأول، وإضافة قائمته
    B->>D: commit
```

الحفظ الأخير يفوز **كاملًا**: اسمه وتخصصاته. لا يختلط اسم من الأول بتخصص من الثاني.

في [`verification-code.md`](verification-code.md) رأينا قفلًا بـ `FOR UPDATE`، لأننا نقرأ قبل أن نقرر. هنا لا نحتاجه: نحن نكتب في الصف أصلًا، والكتابة تقفله.

والقراءة لا تحتاج قفلًا. `findProfile` تقرأ المستخدم وصفوفه في **استعلام واحد**، والاستعلام الواحد يرى الحفظ كاملًا أو لا يراه.

### 4.5 «لا أبرمج» و`profile_completed_at`

«لا أبرمج» ليس تخصصًا، فلا نكتب له صفًا. الصفحة ترسل قائمة فارغة. لكن المستخدم الجديد أيضًا ليس له صفوف. كيف نفرّق؟

العمود `users.profile_completed_at` يحفظ وقت أول حفظ:

| `profile_completed_at` | الصفوف | المعنى | ماذا نعرض؟ |
|---|---|---|---|
| فارغ | لا يوجد | لم يحفظ بعد | لا شيء محدد |
| فيه وقت | لا يوجد | لا يبرمج | «لا أبرمج» محدد |
| فيه وقت | واحد أو أكثر | هذه تخصصاته | التخصصات محددة |

لهذا يرفض الخادم طلبًا بلا `specialties`. القائمة الفارغة **جواب**: «لا أبرمج». والقائمة الغائبة خطأ في الطلب، ولا يجوز أن نفهمها جوابًا ونحذف كل الصفوف.

ويُكتب الوقت مرة واحدة فقط، في `profile-repository.ts`:

```ts
  const firstSave = sql.param(now, users.profileCompletedAt);
  const [user] = await tx
    .update(users)
    .set({ name, profileCompletedAt: sql`coalesce(${users.profileCompletedAt}, ${firstSave})` })
    .where(eq(users.id, userId))
    .returning(signedInUser);
```

- `coalesce(a, b)` في SQL تعيد أول قيمة غير فارغة. إذا كان في العمود وقت، يبقى. وإذا كان فارغًا، نكتب الوقت الحالي.
- `sql.param` ترسل الوقت قيمةً منفصلة عن نص الاستعلام، وبالشكل الذي يناسب العمود.
- `returning` تعيد الصف بعد التعديل، فلا نحتاج استعلامًا آخر.

والصفحة تقرأ الجدول أعلاه بسطرين، في `profile-choices.ts`:

```ts
export function choicesOf({ user, specialties }: ProfileResponse): Choice[] {
  if (specialties.length > 0) return specialties;
  return user.profileCompleted ? [NO_CODE] : [];
}
```

**ومن لم يختر شيئًا أبدًا؟** الخادم لا يستطيع أن يفرّقه عمن لا يبرمج، فالقائمة فارغة في الحالتين. لذلك تمنعه الصفحة قبل الإرسال:

```ts
/** Empty means that nothing is chosen yet, so the page does not send it. */
export const choicesSchema = z.array(choiceSchema).min(1);
```

`choices` في الصفحة ليست `specialties`: فيها قيمة إضافية، `noCode`، لا يعرفها الخادم. ودالة `specialtiesOf` تحذفها قبل الإرسال.

### 4.6 قواعد الاختيار

```ts
export function toggleChoice(choices: Choice[], choice: Choice): Choice[] {
  if (choices.includes(choice)) return choices.filter((one) => one !== choice);
  return choice === NO_CODE ? [NO_CODE] : [...specialtiesOf(choices), choice];
}
```

1. إذا كان محددًا، نلغيه.
2. إذا كان «لا أبرمج»، يصبح وحده في القائمة، فتُلغى كل التخصصات.
3. وإلا نضيفه، ونحذف «لا أبرمج» إن وُجد.

الدالة تعيد **قائمة جديدة**، ولا تغيّر القديمة. وهي لا تعرف شيئًا عن الشاشة، فنفهمها ونختبرها بسهولة.

### 4.7 Full-stack: قيمة نحسبها ولا نحفظها

«Full-stack» اسم آخر لـ Frontend وBackend معًا. لا يوجد في قاعدة البيانات، ولا في الطلب، ولا حتى في قائمة النموذج. نحسبه في كل render:

```ts
export function fullStackState(choices: Choice[]): 'all' | 'some' | 'none' {
  const count = FULL_STACK.filter((one) => choices.includes(one)).length;
  if (count === FULL_STACK.length) return 'all';
  return count > 0 ? 'some' : 'none';
}
```

**لماذا لا نحفظه؟** لو حفظناه، لصار عندنا مكانان للحقيقة نفسها. يلغي المستخدم Backend، وننسى أن نلغي Full-stack، فيقول مكان شيئًا ويقول الآخر عكسه. القيمة المحسوبة لا تستطيع أن تخالف أصلها.

لذلك تعمل هذه الأشياء دون كود إضافي:

- من يختار Frontend ثم Backend، واحدًا بعد الآخر، يرى Full-stack محددًا أيضًا.
- الشارة بجانب الاسم تظهر فور اختيار الاثنين، قبل الحفظ.
- بعد تحديث الصفحة يعود Full-stack محددًا، مع أننا لم نحفظه.

والضغط عليه:

```ts
export function toggleFullStack(choices: Choice[]): Choice[] {
  const others = specialtiesOf(choices).filter((one) => !FULL_STACK.includes(one));
  return fullStackState(choices) === 'all' ? others : [...FULL_STACK, ...others];
}
```

إذا كان الاثنان محددين، نلغيهما. وإلا نحددهما. وفي الحالتين يبقى Database وMobile كما كانا.

### 4.8 الحالة الثالثة للمربع

Backend محدد وحده. هل Full-stack محدد؟ «نعم» غير صحيحة، و«لا» تخفي أن نصفه محدد. لمربع الاختيار في المتصفح حالة ثالثة لهذا، اسمها **indeterminate**، وتظهر خطًا صغيرًا بدل علامة الصح:

| المختار | `fullStackState` | المربع |
|---|---|---|
| لا أحد منهما | `none` | فارغ |
| واحد منهما | `some` | خط صغير |
| الاثنان | `all` | علامة صح |

في HTML نستطيع أن نكتب `checked`، لكن لا يوجد attribute للحالة الثالثة. هي خاصية نضعها من JavaScript على العنصر نفسه. لذلك نحتاج `ref`، في `specialties-field.tsx`:

```tsx
        // HTML has no attribute for the third state, only this property.
        ref={(input) => {
          if (input) input.indeterminate = partly;
          if (typeof ref === 'function') ref(input);
          else if (ref) ref.current = input;
        }}
        type="checkbox"
        checked={checked}
        onChange={onToggle}
```

- **`ref`** هنا دالة. يستدعيها React ويعطيها عنصر الصفحة الحقيقي. وهي دالة جديدة في كل render، فيستدعيها React كل مرة، وتبقى الحالة صحيحة بعد كل ضغطة.
- `if (input)` لأن React يستدعيها أيضًا بـ `null` عندما يختفي العنصر.
- السطران الأخيران يمرران العنصر إلى من طلبه من الخارج. مكتبة النماذج تحتاجه لتنقل المؤشر إلى أول مربع عند الخطأ.

**انتبه:** الحالة الثالثة شكل فقط. قيمة `checked` ما زالت `false`، ولا يُرسل شيء عنها إلى الخادم. وقارئ الشاشة يقول إن المربع محدد جزئيًا، لأننا نستخدم مربع المتصفح العادي ولم نرسم واحدًا من عندنا.

### 4.9 شخص آخر دخل: `USER_CHANGED`

كل tabs المتصفح تشترك في cookie واحدة، أي في جلسة واحدة. وهذا يخلق مشكلة:

| اللحظة | الـ tab الأول | الـ tab الثاني | الجلسة لمن؟ |
|---|---|---|---|
| 1 | سارة تفتح ملفها وتكتب | — | سارة |
| 2 | النموذج ما زال مفتوحًا | يدخل عمر | **عمر** |
| 3 | سارة تضغط «حفظ» | — | عمر |

في اللحظة 3 يرسل المتصفح cookie عمر مع نموذج سارة. الخادم يرى جلسة سليمة لعمر، فيكتب اسم سارة وتخصصاتها في حساب عمر. لا أحد فعل شيئًا ممنوعًا، ومع ذلك فسدت البيانات.

**الحل:** الصفحة تقول لمن فُتحت، والخادم يقارن.

**أولًا، الصفحة تتذكر:**

```tsx
  // Whose form this is. Remembered, so it can never become somebody else's (D147).
  const [openedFor] = useState(profile.user.id);
```

`useState` تأخذ القيمة الأولى فقط، ولا تغيّرها بعد ذلك. لو قرأنا «المستخدم الحالي» عند الإرسال، لكان الجواب عمر أحيانًا، ولضاعت فائدة الفحص.

**ثانيًا، `apiRequest` ترسله** في الـ header المسمى `X-User-Id`. وTypeScript تجبر كل طلب يغيّر بيانات على كتابة `userId`، فلا ينساه نموذج جديد. نرى ذلك في [`sign-up-pages.md`](sign-up-pages.md).

**ثالثًا، الخادم يقارن** في `require-user.ts`:

```ts
    const user = await sessions.requireSessionUser(token);
    const openedFor = req.get(USER_ID_HEADER);
    if (openedFor !== undefined && openedFor !== user.id) throw new AppError('USER_CHANGED');
```

الفحص يعمل قبل كود العنوان، فلا يُحفظ شيء. وهو في `requireUser`، فيحمي كل النماذج، لا هذه الصفحة وحدها. نموذج [إنشاء الشركة](companies.md) يستخدمه أيضًا.

**هل هذا الـ header إثبات هوية؟** لا. أي شخص يستطيع أن يكتب فيه ما يشاء. الجلسة وحدها تحدد من المستخدم. والـ header يستطيع أن **يوقف** طلبًا فقط، ولا يفتح شيئًا. لذلك نقبل طلبًا من دونه.

**ولماذا لا تكفي الصفحة وحدها؟** تستطيع أن تسأل «من أنا؟» قبل الإرسال. لكن عمر قد يدخل بين السؤال والإرسال. الخادم وحده يعرف الجلسة في لحظة الحفظ نفسها.

**رابعًا، الصفحة تتحول إلى عمر.** بعد `USER_CHANGED` تسأل `loadChangedUser` من المستخدم الآن، ثم تستدعي `replaceUser` من `session.ts`:

```ts
export function replaceUser(queryClient: QueryClient, next: User): void {
  const isOther = signedInUser(queryClient)?.id !== next.id;
  forgetPreviousUser(queryClient, next);
  if (isOther) queryClient.setQueryData(USER_CHANGED_KEY, true);
  // RequireUser sees this and builds the page again.
  queryClient.setQueryData(CURRENT_USER_KEY, next);
}
```

1. ننسى كل ما حُمّل لسارة.
2. نكتب علامة تقول إن المستخدم تغيّر، لتظهر رسالة مرة واحدة.
3. نضع عمر مستخدمًا حاليًا. يتغير `key` في `RequireUser`، فيبني React الصفحة من جديد، ويختفي ما كتبته سارة.

النسيان، و`key`، والعلامة التي تظهر مرة واحدة، مشروحة في الأقسام 4.10 إلى 4.13 من [`sign-in.md`](sign-in.md).

والنتيجة: عمر يرى ملفه هو، وفوقه: «دخل شخص آخر من هذا المتصفح، فلم تُحفظ التعديلات الأخيرة. هذا الآن ملف عمر.» وسارة تفقد ما كتبته ولم تحفظه. هذا ثمن مقبول، لأن البديل أن يُكتب في حساب غيرها.

### 4.10 بعد النجاح

```tsx
        onSuccess: (answer) => {
          if (changedSinceSend.current) return;
          if (isFirstSave) {
            void navigate(firstPageFor(answer.user));
            return;
          }
          // Without the spaces around it, as it was saved.
          setValue('name', answer.user.name);
          setSaved(true);
        },
```

- `changedSinceSend` تعرف هل غيّر المستخدم شيئًا بعد الضغط. إذا غيّر، فلا نقول «تم الحفظ.»، لأن الجديد لم يُحفظ.
- هي `useRef` لا `useState`: قيمة نتذكرها، وتغييرها لا يسبب render، ونقرأ أحدث قيمة دائمًا.
- قبل هذه الدالة تكون `updateCurrentUser` قد وضعت الاسم الجديد في المخزن، فتتغير القائمة في أعلى الصفحة فورًا.

---

## 5. ماذا يحدث عند الفشل؟

| ماذا حدث | الجواب | ماذا يرى المستخدم؟ |
|---|---|---|
| لم يُختر شيء | لا يُرسل طلب | «اختر تخصصًا واحدًا على الأقل، أو «لا أبرمج».» |
| الاسم فارغ | لا يُرسل طلب | رسالة تحت حقل الاسم |
| تخصص مجهول، أو طلب بلا قائمة | `VALIDATION` | لا يحدث من صفحتنا، بل من أداة مثل curl |
| لا جلسة | `UNAUTHENTICATED` | صفحة الدخول مع «انتهت جلستك» |
| شخص آخر دخل | `USER_CHANGED` | صفحة ذلك الشخص مع رسالة |
| عطل، أو لا اتصال | `INTERNAL` | رسالة عامة، وما كتبه يبقى في النموذج |

في كل هذه الحالات لا يتغير شيء في قاعدة البيانات، مع استثناء واحد: إذا نجح الحفظ وضاع الجواب في الطريق، يرى المستخدم رسالة خطأ مع أن بياناته حُفظت. إعادة المحاولة آمنة، لأن `PUT` تكتب القائمة نفسها مرة ثانية، والنتيجة لا تتغير.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `server/src/db/schema.test.ts` | PostgreSQL ترفض التخصص المجهول والمكرر |
| `server/src/modules/accounts/profile.test.ts` | الحفظ، وكل خطأ، والفشل في الوسط، وحفظان معًا، و`X-User-Id` |
| `web/src/features/accounts/profile-page.test.tsx` | قواعد المربعات، والحالة الثالثة، والرسائل، وسارة وعمر |
| `e2e/profile.spec.ts` | حفظ حقيقي يبقى بعد التحديث، وشخصان في متصفح حقيقي |

### اختبار واحد بالتفصيل

نريد أن نثبت القسم 4.4: حفظان معًا لا يختلطان.

```ts
    const inputs = [
      { name: 'First', specialties: ['frontend' as const, 'backend' as const] },
      { name: 'Second', specialties: ['backend' as const, 'mobile' as const] },
    ];
    const results = await meetAtLock(database.pool, {
      hold: (client) => client.query('select 1 from users for update'),
      waiting: 'update "users"%',
      calls: inputs.map((input) => () => world.profiles.saveProfile(sara.id, input)),
    });
```

- `hold` تقفل صف المستخدم من اتصال ثالث.
- ثم يبدأ الحفظان، فيقفان عند `update "users"`.
- `meetAtLock` لا تفتح القفل حتى تقول PostgreSQL إن **الاثنين** ينتظران. فاللقاء مؤكد، ولا يعتمد على الحظ.

ثم نقرأ ما بقي:

```ts
    const { name, specialties } = await saved(sara.id);
    // Which one is last is up to PostgreSQL.
    expect(inputs).toContainEqual({ name, specialties: expect.any(Array) as unknown });
    const winner = inputs.find((input) => input.name === name);
    expect(specialties).toEqual([...(winner?.specialties ?? [])].sort());
```

لا نعرف من يفوز، ولا يهم. المهم أن الاسم والتخصصات من الشخص الفائز نفسه.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. تحتاج الخدمات، والموقع في terminal منفصل:

```sh
docker compose up -d
npm run dev
```

معنى خيارات `curl`، وطريقة إرسال SQL إلى `psql`، في القسم 7 من [`verification-code.md`](verification-code.md).

**التجهيز: حساب لسارة وحساب لعمر.**

> **هذه الأوامر تغيّر البيانات:** تنشئ حسابين في قاعدة بيانات التطوير، ورسالتين في Mailpit. التراجع في آخر التجربة 3.

```sh
curl -s -w '\n' -c /tmp/loopline-sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","email":"learn-profile-sara@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
curl -s -w '\n' -c /tmp/loopline-omar.txt -H 'Content-Type: application/json' \
  -d '{"name":"Omar","email":"learn-profile-omar@example.com","password":"camel under the moon","locale":"ar"}' \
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

وهذا الأمر يعرض الملفين، وهو يقرأ فقط. نسميه «أمر العرض»:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select u.name, u.profile_completed_at, s.specialty
from users u
left join user_specialties s on s.user_id = u.id
where u.email like 'learn-profile-%@example.com'
order by u.email, s.specialty;
SQL
```

`left join` تعيد المستخدم حتى لو لم يكن له أي تخصص. عندها يكون عمود `specialty` فارغًا.

### التجربة 1: صف لكل تخصص

> **هذه الأوامر تغيّر البيانات:** تعدّل ملف سارة.

نفّذ أمر العرض أولًا، ثم هذا، ثم أمر العرض من جديد:

```sh
curl -s -w '\n' -X PUT -b /tmp/loopline-sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","specialties":["backend","frontend","backend"]}' \
  http://127.0.0.1:3000/api/profile
```

ثم اختر «لا أبرمج»، وانظر مرة ثالثة:

```sh
curl -s -w '\n' -X PUT -b /tmp/loopline-sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","specialties":[]}' \
  http://127.0.0.1:3000/api/profile
```

وأخيرًا طلب بلا قائمة:

```sh
curl -s -w '\n' -X PUT -b /tmp/loopline-sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara"}' http://127.0.0.1:3000/api/profile
```

**ماذا ترى؟**

- في البداية: سارة وعمر دون وقت ودون تخصص.
- بعد الأول: صفان لسارة، لا ثلاثة، مع أننا أرسلنا `backend` مرتين. وظهر الوقت.
- بعد الثاني: لا تخصص لسارة، لكن الوقت بقي كما هو، ولم يتغير. هذا الفرق بينها وبين عمر.
- الأخير: `VALIDATION`، ومعه اسم الحقل `specialties`.

### التجربة 2: حفظان معًا

> **هذا الأمر يغيّر البيانات:** يعدّل ملف سارة.

```sh
curl -s -w '\n' -X PUT -b /tmp/loopline-sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara One","specialties":["frontend","backend"]}' \
  http://127.0.0.1:3000/api/profile &
curl -s -w '\n' -X PUT -b /tmp/loopline-sara.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara Two","specialties":["mobile"]}' \
  http://127.0.0.1:3000/api/profile &
wait
```

**ماذا ترى؟** جوابان ناجحان. وفي أمر العرض واحد من اثنين فقط: `Sara One` مع `backend` و`frontend`، أو `Sara Two` مع `mobile`. كرّر الأمر كما تشاء: لن ترى خليطًا.

### التجربة 3: نموذج سارة وجلسة عمر

نأخذ معرّف سارة، ثم نرسل نموذجها مع cookie عمر. هذا بالضبط ما يفعله المتصفح في مثال القسم 4.9:

```sh
SARA_ID=$(curl -s -b /tmp/loopline-sara.txt http://127.0.0.1:3000/api/auth/me \
  | grep -o '"id":"[^"]*"' | cut -d '"' -f 4)
curl -s -w '\n' -X PUT -b /tmp/loopline-omar.txt -H 'Content-Type: application/json' \
  -H "X-User-Id: $SARA_ID" \
  -d '{"name":"Sara typed this","specialties":["mobile"]}' \
  http://127.0.0.1:3000/api/profile
```

**ماذا ترى؟** الجواب `USER_CHANGED`. وفي أمر العرض لم يتغير عمر ولا سارة.

ثم في المتصفح:

> **هذه الخطوات تغيّر البيانات:** تضيف جلسات وجهازين معروفين، ورسالتين في Mailpit، وقد تعدّل ملف سارة.

1. افتح نافذة خاصة على `http://localhost:5173`، وادخل بحساب عمر. تحتاج رمزًا من Mailpit. ثم سجّل الخروج. الآن يعرف هذا المتصفح عمر، فلا يحتاج رمزًا في المرة القادمة.
2. في صفحة الدخول اكتب إيميل عمر وكلمة مروره، **ولا تضغط الزر**.
3. افتح نافذة خاصة ثانية بجانب الأولى، بحيث ترى الاثنتين. النوافذ الخاصة المفتوحة معًا تشترك في الـ cookies.
4. في الثانية ادخل بحساب سارة، برمز من Mailpit، وافتح «الملف الشخصي».
5. اضغط «لا أبرمج» لتلغي كل التخصصات. ثم اضغط «Backend»، ثم «Full-stack»، وراقب المربعات والشارة. ثم غيّر الاسم، ولا تحفظ.
6. في الأولى اضغط «تسجيل الدخول». دخل عمر.
7. في الثانية اضغط «حفظ».

**ماذا ترى؟**

- في الخطوة 5: بعد «Backend» يظهر خط صغير في مربع Full-stack. وبعد الضغط عليه يصبح علامة صح، ويتحدد Frontend، وتظهر الشارة.
- بعد الخطوة 7: صفحة سارة صارت ملف عمر، وفوقه الرسالة التي في القسم 4.9.

**لماذا نافذتان متجاورتان، لا اثنان من الـ tabs في نافذة واحدة؟** عندما تعود إلى tab مخفي، يسأل الموقع «من أنا؟» وحده، فيتحول إلى عمر قبل أن تضغط «حفظ»، ودون رسالة. النافذة الظاهرة لا تسأل، فتصل إلى الحالة التي يحمينا منها الخادم.

**كيف تتراجع عن التجارب الثلاث؟** هذا الأمر يحذف بيانات الحسابين فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
begin;
create temp table learners on commit drop as
  select id from users where email like 'learn-profile-%@example.com';
delete from user_specialties where user_id in (select id from learners);
delete from sessions where user_id in (select id from learners);
delete from trusted_devices where user_id in (select id from learners);
delete from sign_in_attempts where user_id in (select id from learners);
delete from verification_codes where user_id in (select id from learners)
  or sign_up_attempt_id in
  (select id from sign_up_attempts where email like 'learn-profile-%@example.com');
delete from emails where to_email like 'learn-profile-%@example.com';
delete from sign_up_attempts where email like 'learn-profile-%@example.com';
delete from users where id in (select id from learners);
commit;
SQL
rm -f /tmp/loopline-sara.txt /tmp/loopline-omar.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit.

### التجربة 4: اخرج من الـ transaction وشاهد اختبارًا يكشفك

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/accounts/profile-service.ts
```

> **هذا الأمر يغيّر ملف كود:** تصبح التخصصات تُكتب من خلال `db`، أي خارج الـ transaction.

```sh
sed -i 's/replaceSpecialties(tx, userId/replaceSpecialties(db, userId/' \
  server/src/modules/accounts/profile-service.ts
npx vitest run --project server server/src/modules/accounts/profile.test.ts
```

**ماذا ترى؟** اختبار واحد يفشل: `a failure in the middle: also the name and the old specialties stay`. الاسم عاد كما كان، لكن `backend` القديم اختفى: حُذف خارج الـ transaction، فلم يشمله الإلغاء.

ولاحظ أن باقي الاختبارات تنجح. خطأ كهذا لا يظهر ما دام كل شيء يعمل، لذلك نحتاج اختبارًا يُفشل الحفظ في وسطه عن قصد.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/accounts/profile-service.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. ليس لسارة ولا لعمر أي صف في `user_specialties`. كيف نعرف أن سارة لا تبرمج، وأن عمر لم يحفظ ملفه بعد؟
2. لماذا نعدّل صف المستخدم قبل حذف التخصصات، لا بعده؟
3. لماذا لا نحفظ Full-stack في قاعدة البيانات؟
4. شخص يرسل بـ curl طلبًا فيه معرّف سارة في `X-User-Id`، دون جلسة. ماذا يحدث؟
5. لماذا تتذكر الصفحة لمن فُتحت، ولا تقرأ المستخدم الحالي عند الإرسال؟

<br>
<br>

---

## الإجابات

1. من `profile_completed_at`: فيه وقت عند سارة، وهو فارغ عند عمر.
2. لأن التعديل يقفل الصف. الحفظ الثاني ينتظر عنده قبل أن يحذف أي شيء، فلا يختلط الحفظان.
3. لأنه يُحسب من Frontend وBackend. لو حفظناه، لاستطاع أن يخالفهما.
4. يأخذ `UNAUTHENTICATED`. الـ header لا يثبت شيئًا، والجلسة وحدها تحدد من المستخدم.
5. لأن المستخدم الحالي قد يكون عمر عند الإرسال. عندها يطابق الـ header الجلسة، ويُحفظ نموذج سارة في حسابه.
