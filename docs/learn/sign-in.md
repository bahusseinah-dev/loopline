# كيف يدخل المستخدم إلى Loopline؟

> شرح تعليمي للدخول، من الصفحة إلى الخادم (المهمتان 13 و14). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-30. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

**قبله:** أربعة ملفات لا نعيد ما فيها هنا:

- [`email.md`](email.md): `async` و`await`، والـ transaction، وإرسال الرسالة.
- [`verification-code.md`](verification-code.md): إنشاء الرمز، والتحقق منه، وقفل الصفوف، والستون ثانية.
- [`sign-up.md`](sign-up.md): الـ cookies، والـ token، وبصمة كلمة المرور، والجلسة، و`requireUser`.
- [`sign-up-pages.md`](sign-up-pages.md): النماذج، و`useQuery` و`useMutation`، وصفحة الرمز، والعدّ التنازلي.

---

## 1. ماذا تفعل الميزة؟

شخص له حساب يكتب إيميله وكلمة المرور. إذا كنا نعرف متصفحه، يدخل مباشرة. وإذا لم نعرفه، نرسل إليه رمزًا أولًا.

الميزة مسؤولة عن:

- فحص كلمة المرور، دون أن يعرف أحد من الجواب من عنده حساب.
- طلب رمز من كل **جهاز جديد**، حتى لا تكفي كلمة مرور مسروقة وحدها.
- تذكّر المتصفح سنة، لأكثر من شخص.
- إيقاف من يجرّب كلمات مرور كثيرة، دون أن يُمنع صاحب الحساب من أجهزته.
- حماية الصفحات التي تحتاج إلى دخول، والتصرف الصحيح عندما تنتهي الجلسة.

**عناوين الـ API:**

| العنوان | عمله |
|---|---|
| `POST /api/auth/sign-in` | يفحص كلمة المرور، ثم يُدخل المستخدم أو يرسل رمزًا |
| `GET /api/auth/sign-in` | يعيد حالة صفحة الرمز، لتبقى صحيحة بعد تحديثها |
| `POST /api/auth/sign-in/verify` | يستقبل الرمز ويُدخل المستخدم |
| `POST /api/auth/sign-in/resend` | يرسل رمزًا جديدًا |

**الصفحات:** `/sign-in` للإيميل وكلمة المرور، و`/sign-in/code` للرمز.

> **الوضع الآن:** الميزة تعمل من المتصفح. بعد الدخول تُفتح أول خطوة ناقصة: اختيار الشركة `/start`، ثم [الملف الشخصي](profile.md) `/profile`. وإذا لم ينقص شيء، تُفتح الصفحة التي أرادها المستخدم قبل الدخول، وإلا فصفحة [الشركة](companies.md). وتسجيل الخروج له ملف خاص: [`sign-out.md`](sign-out.md).

---

## 2. الرحلة من كلمة المرور إلى الجلسة

ثلاثة مصطلحات نحتاجها:

- **جهاز معروف (trusted device):** متصفح كتب فيه هذا الشخص رمزًا صحيحًا من قبل، ودخل منه خلال آخر سنة. نقول «جهاز»، ونقصد المتصفح: متصفحان على حاسوب واحد هما جهازان.
- **جهاز جديد:** أي متصفح آخر. ومنه متصفحك المعتاد بعد أن تحذف الـ cookies، أو بعد أن تتغير كلمة مرورك من متصفح آخر.
- **محاولة دخول (sign-in attempt):** صف يقول إن هذا المتصفح كتب كلمة المرور الصحيحة، وبقي عليه الرمز. صالح ساعة واحدة.

```mermaid
sequenceDiagram
    participant B as المتصفح
    participant S as الخادم
    participant D as قاعدة البيانات
    B->>S: الإيميل وكلمة المرور + cookie الجهاز إن وُجدت
    S->>D: الحساب، وهل يعرف هذا الجهاز؟
    S->>S: فحص الحدود ثم كلمة المرور
    alt كلمة المرور خاطئة، أو لا يوجد حساب
        S-->>B: INVALID_CREDENTIALS
    else جهاز معروف
        S->>D: جلسة جديدة
        S-->>B: cookie الجلسة + بيانات المستخدم
    else جهاز جديد
        S->>D: محاولة دخول + بصمة الرمز
        S-->>B: cookie المحاولة + الثواني الباقية
        Note over B: الرمز يصل في إيميل
        B->>S: الرمز + cookie المحاولة
        S->>D: حذف المحاولة، ثم جلسة + جهاز معروف
        S-->>B: cookie الجلسة + cookie الجهاز
    end
```

الخطوات بالكلمات:

1. يرسل المتصفح الإيميل وكلمة المرور. وترافقهما cookie الجهاز، إذا كانت عنده.
2. يقرأ الخادم الحساب، ويسأل: هل هذا الجهاز معروف **لهذا الشخص**؟
3. يفحص الحدود، ثم كلمة المرور.
4. جهاز معروف: ينشئ جلسة، وينتهي كل شيء في طلب واحد.
5. جهاز جديد: يحفظ محاولة دخول، ويرسل رمزًا. **لا توجد جلسة بعد.**
6. بعد الرمز الصحيح: جلسة، ويصبح الجهاز معروفًا.

---

## 3. الملفات

في الخادم، في المجلد `server/src/modules/accounts/`:

| الملف | عمله |
|---|---|
| `auth-routes.ts` | عناوين الـ API للدخول، بجانب عناوين التسجيل |
| `sign-in-service.ts` | خطوات الدخول بالترتيب |
| `sign-in-repository.ts` | كود قاعدة البيانات للحساب والجهاز ومحاولة الدخول |
| `password-crypto.ts` | مقارنة كلمة المرور، ولو لم يوجد حساب |
| `attempt-counter.ts` | يعدّ كلمات المرور الخاطئة لكل إيميل ولكل جهاز |
| `auth-cookies.ts` | الـ cookies، ومنها cookie الجهاز لعدة أشخاص |
| `limits.ts` | أرقام الحدود كلها |

وفي الواجهة، في المجلد `web/src/features/accounts/`:

| الملف | عمله |
|---|---|
| `sign-in-page.tsx` | صفحة الإيميل وكلمة المرور |
| `use-sign-in.ts` | طلب إرسال النموذج |
| `sign-in-code-page.tsx` | ما يخص الدخول في صفحة الرمز المشتركة |
| `require-user.tsx` | يحيط بكل صفحة تحتاج إلى دخول |
| `first-page.ts` | أي صفحة تُفتح بعد الدخول |
| `use-current-user.ts` | يسأل الخادم: من أنا؟ |
| `session.ts` | ما يُنسى عندما تنتهي الجلسة أو يتغير المستخدم |
| `create-query-client.ts` | يلاحظ نهاية الجلسة في جواب أي طلب |

أعمدة جدولين مهمين:

| الجدول | أهم الأعمدة | معناه |
|---|---|---|
| `trusted_devices` | `user_id` و`token_hash` و`last_used_at` | هذا المتصفح معروف لهذا الشخص، وآخر دخول منه |
| `sign_in_attempts` | `user_id` و`token_hash` و`expires_at` | كلمة المرور صحيحة، وننتظر الرمز |

---

## 4. الكود بترتيب التشغيل

### 4.1 من الصفحة إلى الخادم

صفحة الدخول مبنية مثل صفحة التسجيل. الفرق أن الجواب الناجح له **شكلان**. وهما مكتوبان في `shared/src/accounts.ts`:

```ts
export const signInResponseSchema = z.discriminatedUnion('status', [
  userResponseSchema.extend({ status: z.literal('signed_in') }),
  codeSentResponseSchema.extend({ status: z.literal('code_required') }),
]);
```

- حذفنا من هذا المقطع `.meta()`، وهو وصف الحقل في توثيق الـ API.
- `discriminatedUnion` تعني: واحد من عدة أشكال، والحقل `status` يقول أيها.
- مع `signed_in` تأتي بيانات المستخدم. ومع `code_required` تأتي الثواني الباقية.
- بعد أن نفحص `status`، يعرف TypeScript أي الحقول موجودة.

والصفحة تتصرف حسب الشكل. إذا دخل المستخدم، يحفظه `use-sign-in.ts` في المخزن:

```ts
    onSuccess: async (answer) => {
      if (answer.status === 'signed_in') await saveCurrentUser(queryClient, answer.user);
    },
```

فتخرج الصفحة وحدها بـ `<Navigate>`، كما تخرج صفحة الرمز في القسم 4.8 من [`sign-up-pages.md`](sign-up-pages.md). وإذا احتاج إلى رمز، تفتح `sign-in-page.tsx` صفحة الرمز:

```tsx
      onSuccess: (answer) => {
        if (answer.status === 'code_required') void openCodePage(values.email);
      },
```

### 4.2 العنوان: `auth-routes.ts`

```ts
  router.post('/sign-in', limitWrongPasswords, async (req, res) => {
    const result = await signIn.startSignIn({
      ...parseBody(signInRequestSchema, req.body),
      deviceTokens: readDeviceTokens(req),
      oldSessionToken: readAuthCookie(req, 'loopline_session'),
    });
```

- نعطي الخدمة ما كتبه المستخدم، وما يحمله المتصفح: tokens الأجهزة، والجلسة القديمة إن وُجدت.
- `signInRequestSchema` تطلب كلمة مرور من 1 إلى 128 محرفًا فقط. قاعدة «8 على الأقل» لكلمة مرور **جديدة**. هنا الكلمة القصيرة خاطئة وحسب، ولا نقول أكثر من ذلك.

ثم الجواب، حسب النتيجة:

```ts
    if (result.status === 'signed_in') {
      setSignedIn(req, res, result);
      cookies.clear(res, 'loopline_sign_in');
      res.json({ status: 'signed_in', ...userResponse(result.user) } satisfies SignInResponse);
      return;
    }
    // Before sending, as in sign-up: after EMAIL_FAILED the browser needs the cookie.
    cookies.set(res, 'loopline_sign_in', result.token);
    const { resendInSeconds } = await result.send();
    res.json({ status: 'code_required', resendInSeconds } satisfies SignInResponse);
```

عندنا إذن cookie رابعة، `loopline_sign_in`، مدتها ساعة. تحمل token محاولة الدخول، ولا تفتح أي صفحة محمية.

### 4.3 سؤال واحد لقاعدة البيانات: `findSignInAccount`

```ts
    .from(users)
    .leftJoin(
      trustedDevices,
      and(
        // Only this person's devices: somebody else's token in the same browser proves nothing.
        eq(trustedDevices.userId, users.id),
        inArray(trustedDevices.tokenHash, query.deviceTokenHashes),
        gt(trustedDevices.lastUsedAt, query.deviceUsedAfter),
      ),
    )
    .where(eq(sql`lower(${users.email})`, sql`lower(${query.email})`))
```

**Join** يجمع صفوف جدولين في نتيجة واحدة. و`leftJoin` تعني: أعد المستخدم حتى لو لم يوجد له جهاز مطابق. عندها يكون `device` فارغًا، أي `null`.

الجهاز معروف بثلاثة شروط معًا:

1. الصف **لهذا المستخدم**. جهاز سارة لا ينفع عمر، ولو كانا على متصفح واحد.
2. البصمة مطابقة لأحد الـ tokens في الـ cookie.
3. آخر دخول منه خلال سنة. المتصفح يحذف الـ cookie بعد سنة أيضًا، لكن الخادم لا يعتمد عليه.

**لماذا سؤال واحد لا سؤالان؟** لو سألنا عن الجهاز فقط بعد أن نجد الحساب، لاحتاج الإيميل المسجّل إلى رحلة إضافية إلى قاعدة البيانات، ولكشف الوقتُ أنه مسجّل.

### 4.4 جواب واحد، ووقت واحد: `checkPassword`

عندنا ثلاث حالات فاشلة: إيميل مجهول، وكلمة مرور خاطئة، وحساب بلا كلمة مرور (سيأتي مع الدخول بـ Google). كلها تأخذ `INVALID_CREDENTIALS`:

```ts
    let wrong = false;
    try {
      // Always checked, even without an account, so every failure does the same work.
      wrong = !(await passwordMatches(account?.passwordHash ?? null, password));
      if (account === undefined || wrong) throw new AppError('INVALID_CREDENTIALS');
      return account;
    } finally {
      if (!wrong) giveBack();
    }
```

**لماذا لا نقول «هذا الإيميل غير مسجّل»؟** لأن أي شخص يستطيع عندها أن يجرّب إيميلات، ويعرف من يستخدم Loopline. ثم يجرّب كلمات المرور على الحسابات الموجودة وحدها. لذلك تقول الصفحة: «الإيميل أو كلمة المرور غير صحيحة»، فوق الحقلين، لا تحت واحد منهما.

**لكن النص وحده لا يكفي. الوقت يتكلم أيضًا.** فحص كلمة المرور بطيء عن قصد. لو أجبنا فورًا عندما لا يوجد حساب، لصار الجواب السريع معناه «غير مسجّل». لذلك نقوم بالعمل البطيء دائمًا، في `password-crypto.ts`:

```ts
// Made when the server starts, with the options above, so checking it is as slow as a real one.
const NOBODYS_HASH = await hash(randomBytes(32).toString('base64url'), OPTIONS);
```

```ts
export async function passwordMatches(
  storedHash: string | null,
  password: string,
): Promise<boolean> {
  const matches = await verify(storedHash ?? NOBODYS_HASH, oneForm(password));
  return storedHash !== null && matches;
}
```

- `NOBODYS_HASH` بصمة لنص عشوائي لا يعرفه أحد. تُصنع مرة واحدة عند تشغيل الخادم، بالإعدادات نفسها، ففحصها بطيء مثل فحص بصمة حقيقية.
- إذا لم توجد بصمة محفوظة، نقارن معها.
- السطر الأخير يضمن أن النتيجة «خطأ» دائمًا إذا لم توجد بصمة محفوظة.

ولا نقول إن الوقتين متساويان تمامًا، فكل طلب يختلف قليلًا عن غيره. المهم أن العمل واحد، فلا يبقى فرق واضح.

**ومن يرى أن الجهاز جديد؟** فقط من كتب كلمة المرور الصحيحة. `code_required` و`EMAIL_FAILED` لا يظهران لغيره.

أما `giveBack` و`finally`، فهما للحدود، في القسم 4.8.

### 4.5 الجهاز المعروف: `startSignIn`

بعد كلمة المرور الصحيحة نفتح transaction:

```ts
        const locked = await lockUser(tx, userId);
        // The password was changed while we were checking the old one.
        if (locked?.passwordHash !== passwordHash) throw new AppError('INVALID_CREDENTIALS');
        const now = clock();
```

فحص كلمة المرور يحدث **قبل** الـ transaction، لأنه بطيء. وفي هذا الوقت القصير قد تتغير كلمة المرور من مكان آخر، كما في القسم 4.7 من [`password-reset.md`](password-reset.md). لذلك نقفل صف المستخدم، ونتأكد أن البصمة ما زالت هي التي فحصناها.

ثم الطريق القصير:

```ts
        const deviceToken = deviceTokens.find((one) => hashToken(one) === device?.tokenHash);
        if (device !== null && deviceToken !== undefined) {
          await markDeviceUsed(tx, device.id, now);
          const sessionToken = await sessions.createSession(tx, userId, oldSessionToken);
          // The same device token again, not a new one: a lost answer then breaks nothing.
          return { status: 'signed_in', user: locked.user, sessionToken, deviceToken };
        }
```

- `markDeviceUsed` تكتب وقت الدخول، فتبدأ سنة جديدة لهذا الجهاز.
- `createSession` تنشئ الجلسة، وتلغي الجلسة التي كانت في هذا المتصفح، لأي شخص كانت. المتصفحات الأخرى لا تتأثر.
- token الجهاز **لا يتغير**. لو أعطينا المتصفح token جديدًا وانقطع الاتصال قبل وصول الجواب، لبقي عنده القديم، ولصار جهازًا جديدًا دون سبب.

### 4.6 الجهاز الجديد: محاولة دخول

إذا لم يكن الجهاز معروفًا، تكمل الدالة:

```ts
        await deleteExpiredSignInAttempts(tx, userId, now);
        const token = createToken();
        await insertSignInAttempt(tx, {
          userId,
          tokenHash: hashToken(token),
          createdAt: now,
          expiresAt: new Date(now.getTime() + SIGN_IN_ATTEMPT_VALID_MS),
        });
        const prepared = await verificationCodes.prepareCode(tx, { purpose: 'new_device', userId });
```

- ننظّف محاولات هذا الشخص المنتهية.
- نحفظ محاولة جديدة، وفيها بصمة الـ token فقط.
- نجهّز رمزًا بالآلية نفسها التي يستخدمها التسجيل. الفرق في `purpose`، وفي أن صاحب الرمز هو المستخدم.

**لماذا نحتاج إلى محاولة؟** بين كلمة المرور والرمز يمر طلبان مختلفان. يجب أن يتذكر الخادم أن هذا المتصفح نجح في الخطوة الأولى. ولا نستطيع أن ننشئ جلسة، لأن الجلسة تفتح الموقع. المحاولة تقول «نصف الطريق»، ولا تفتح شيئًا.

**ولماذا لا نرسل كلمة المرور مرة ثانية مع الرمز؟** لأن الصفحة يجب أن تحفظها حتى يصل الإيميل. ونحن ننساها فور إغلاق صفحة الدخول.

**الرمز للشخص، لا للمحاولة.** إذا كتبتَ كلمة المرور من جديد خلال 60 ثانية، ولو في متصفح آخر، فلا يصل إيميل ثانٍ. آخر رمز ما زال يعمل في المتصفحين، لكن مرة واحدة فقط.

### 4.7 من الرمز الصحيح إلى الجلسة: `confirmSignIn`

```ts
        async (tx) => {
          // Cancelled after we read it, for example by a password reset. Throwing here also
          // undoes the use of the code.
          if (!(await deleteSignInAttempt(tx, id))) throw new AppError('NOT_FOUND');
          return {
            user,
            sessionToken: await sessions.createSession(tx, user.id, oldSessionToken),
            deviceToken: await sessions.trustDevice(tx, user.id),
          };
        },
```

هذه هي دالة `onSuccess` التي تعمل في transaction الرمز نفسها:

- نحذف المحاولة. إذا كانت قد حُذفت قبلنا، مثلًا لأن كلمة المرور أُعيد تعيينها، نرمي خطأ، فيُلغى كل شيء، ومنه استخدام الرمز.
- ننشئ الجلسة، ونحفظ الجهاز كمعروف.

وصفحة الرمز `/sign-in/code` هي component التسجيل نفسه، `CodePage`، مع `flow="sign-in"` ونصوص أخرى. لذلك كل ما في القسمين 4.9 و4.10 من [`sign-up-pages.md`](sign-up-pages.md) صحيح هنا أيضًا.

### 4.8 الحدود: من يجرّب كلمات المرور؟

ثلاثة حدود لكلمات المرور **الخاطئة**، وواحد للإيميلات:

| الحد | العدد | يُحسب حسب |
|---|---|---|
| لكل عنوان IP | 20 في الساعة | عنوان من يرسل، مهما كان الإيميل. مشترك مع [تغيير كلمة المرور](change-password.md) |
| لكل إيميل، من أجهزة غير معروفة | 30 في 15 دقيقة | الإيميل المكتوب، سواء كان له حساب أم لا |
| لكل جهاز معروف | 30 في 15 دقيقة | صف الجهاز في `trusted_devices` |
| إيميلات الجهاز الجديد | 5 في الساعة و10 في اليوم | الحساب |

الثلاثة الأولى في ذاكرة الخادم، فتبدأ من الصفر إذا أُعيد تشغيله. والأخير يُحسب من جدول `emails`، وطريقة حسابه في القسم 4.9 من [`sign-up.md`](sign-up.md).

**أي عدّاد نستخدم؟** هذا القرار في أول `checkPassword`:

```ts
    // Decided by the browser's device token, never by whether the email has an account.
    const device = account?.device ?? null;
    const giveBack =
      device === null ? wrongByEmail.take(email.toLowerCase()) : wrongByDevice.take(device.id);
```

**لماذا يبقى الجهاز المعروف يعمل أثناء الهجوم؟** تخيل عدّادًا واحدًا لكل حساب. يكتب المهاجم 30 كلمة خاطئة، فيُمنع **صاحب** الحساب من الدخول. هكذا يصبح الحد نفسه سلاحًا. مع عدّادين:

- المهاجم لا يملك token الجهاز، فكل محاولاته في عدّاد الإيميل.
- صاحب الحساب على جهازه المعروف له عدّاد خاص به، لا يصل إليه المهاجم.
- وعنوان IP واحد يتوقف عند 20، قبل أن يصل إلى 30. فلا يستطيع وحده أن يملأ عدّاد الإيميل.

**وما الذي لا نحميه؟** ضعفان معروفان، وهما مكتوبان في القرار 144:

- مهاجم من عناوين IP كثيرة يستطيع أن يمنع صاحب الحساب من الدخول من جهاز **جديد**، ما دام الهجوم مستمرًا. يبقى له طريق واحد: [إعادة تعيين كلمة المرور](password-reset.md)، لأن هذا الحد لا يشملها.
- حد الـ IP يشمل الأجهزة المعروفة أيضًا. من يعملون في مكتب واحد لهم عنوان واحد، فقد تمنعهم 20 كلمة خاطئة كلهم حتى ساعة.

**العدّ قبل النتيجة.** في `attempt-counter.ts` تحجز `take` مكانًا للمحاولة قبل أن نعرف هل الكلمة صحيحة:

```ts
      if (window.count >= max) {
        const retryAfterSeconds = Math.ceil((window.endsAt - time) / 1_000);
        throw new AppError('TOO_MANY_ATTEMPTS', { retryAfterSeconds });
      }

      const taken = window;
      taken.count += 1;
```

- إذا امتلأ العدد، نرفض قبل فحص كلمة المرور. **حتى الكلمة الصحيحة تُرفض**، وإلا استطاع المهاجم أن يكمل التجربة حتى تنجح واحدة.
- وإلا نزيد العدد فورًا. لو انتظرنا النتيجة، لوصلت 100 محاولة في اللحظة نفسها، ورأت كلها أن المكان فارغ.

ثم تعيد `take` دالة ترجع المكان. نستدعيها في `finally`، وهو جزء يعمل دائمًا، نجح الكود قبله أم رمى خطأ:

```ts
    } finally {
      if (!wrong) giveBack();
    }
```

- كلمة صحيحة: يرجع المكان. لا يُعاقَب من يدخل كثيرًا.
- كلمة خاطئة: يبقى المكان محجوزًا.
- عطل أثناء الفحص: `wrong` ما زالت `false`، فيرجع المكان. العطل ليس من المستخدم.

ولا يحفظ العدّاد الإيميل نفسه في الذاكرة، بل بصمته. وحد الـ IP يعمل بالفكرة نفسها، في `ip-limit.ts`.

### 4.9 متصفح واحد لعدة أشخاص

تخيل أن سارة وعمر يستخدمان متصفحًا واحدًا، وأن الـ cookie تحفظ token واحدًا. يدخل عمر فيحل محل سارة. ثم تدخل سارة فتحتاج رمزًا، وتحل محل عمر. وهكذا يحتاج كل منهما رمزًا في كل مرة.

لذلك تحمل `loopline_device` حتى 5 tokens، بينها نقطة. القراءة في `auth-cookies.ts`:

```ts
export function readDeviceTokens(req: Request): string[] {
  const tokens = readAuthCookie(req, 'loopline_device')?.split('.') ?? [];
  return tokens.filter((token) => DEVICE_TOKEN.test(token)).slice(0, MAX_DEVICE_TOKENS);
}
```

والكتابة:

```ts
export function deviceCookieValue(token: string, known: readonly string[]): string {
  return [token, ...known.filter((one) => one !== token)].slice(0, MAX_DEVICE_TOKENS).join('.');
}
```

- `split('.')` تقسم النص عند كل نقطة، و`join('.')` تجمعه من جديد.
- `filter` في القراءة تحذف أي جزء ليس له شكل token. المستخدم يستطيع أن يكتب في الـ cookie ما يشاء.
- عند الكتابة نضع صاحب الدخول الحالي أولًا، ونحذف نسخته القديمة، ثم نأخذ أول 5.

مثال، وكل حرف token لشخص:

| ما حدث | الـ cookie بعده |
|---|---|
| خمسة أشخاص دخلوا بالترتيب: A ثم B ثم C ثم D ثم E | `E.D.C.B.A` |
| A دخل من جديد | `A.E.D.C.B` |
| شخص سادس F دخل | `F.A.E.D.C` |

خرج B، لأنه صاحب أقدم دخول. في المرة القادمة يحتاج رمزًا، ولا يضيع منه شيء آخر.

**لماذا لا يشترك الجميع في token واحد؟** لأن عمر يستطيع عندها أن يضع في المتصفح token يعرفه هو. ثم تؤكد سارة المتصفح برمزها، فيصبح token عمر موثوقًا لحسابها، ويستعمله من بيته.

وهذه الـ cookie لا تُدخل أحدًا وحدها. هي تعفي من الرمز فقط، وكلمة المرور مطلوبة دائمًا.

### 4.10 الصفحة المحمية: `RequireUser`

في `router.tsx` نضع الصفحات التي تحتاج إلى مستخدم داخل `RequireUser`. هذه هي الصفحات التي خارج الشركة:

```tsx
      {
        // No path either: every page in it needs a signed-in user.
        Component: RequireUser,
        children: [
          { path: '/', Component: FirstPageRedirect },
          { path: '/start', Component: StartPage },
          // Not a company with the id "new": React Router prefers the address without a parameter.
          { path: '/companies/new', Component: CreateCompanyPage },
          { path: '/profile', Component: FirstProfilePage },
          { path: '/invitations/:invitationId', Component: InvitationPage },
        ],
      },
```

هو layout route، مثل `AuthLayout`. لكنه لا يرسم إطارًا، بل يقرر من يرى الصفحة. كل صفحة جديدة نضعها في `children` تصبح محمية دون كود إضافي.

العنوان `/` ليس له صفحة خاصة. `FirstPageRedirect` ينقل المستخدم فورًا إلى الصفحة التي تختارها `firstPageFor`.

```tsx
  // The user first: a lost connection later is an error too, but it signs nobody out.
  // With the key, React builds the page again for another user, and keeps nothing of the first.
  if (user) return <Outlet key={user.id} />;
  if (user === null) {
    // In the router's state and never in the address: nobody can make a link that leads elsewhere.
    const returnTo = returnToOf(queryClient, createPath(location));
    const state = returnTo ? ({ returnTo } satisfies FormState) : null;
    return <Navigate to="/sign-in" replace state={state} />;
  }
```

`user` لها ثلاث حالات، وكل واحدة لها معنى:

| القيمة | معناها | ماذا نعرض؟ |
|---|---|---|
| مستخدم | هو داخل الموقع | الصفحة |
| `null` | الخادم قال: لا أحد | صفحة الدخول |
| `undefined` | لا نعرف بعد | «جارٍ التحميل…»، أو خطأ مع زر «إعادة المحاولة» |

**لماذا نفرّق بين `null` و`undefined`؟** إذا انقطع الاتصال، فنحن لا نعرف من المستخدم. لو عاملناها مثل `null`، لأخرجنا مستخدمًا جلسته سليمة إلى صفحة الدخول.

**انتبه:** `RequireUser` ليس هو الأمان. هو يقرر ما يظهر على الشاشة فقط. البيانات نفسها يحميها الخادم بـ `requireUser`، المشروح في [`sign-up.md`](sign-up.md).

**العودة إلى الصفحة نفسها.** سارة ضغطت رابطًا إلى صفحة في شركتها، وهي ليست داخل الموقع. بعد الدخول يجب أن تصل إلى تلك الصفحة. لذلك يرسل `RequireUser` عنوانها إلى صفحة الدخول في `state` الـ router، بجانب الإيميل، فيبقى بعد التحديث وبعد صفحة الرمز.

لكن العنوان ليس لكل من يدخل بعدها. هذه الدالة في `session.ts` تقرر ماذا نرسل:

```ts
export function returnToOf(queryClient: QueryClient, path: string): ReturnTo | undefined {
  const userId = queryClient.getQueryData<string>(SESSION_ENDED_KEY);
  if (userId !== undefined) return { path, userId };
  return queryClient.getQueryData(HAD_USER_KEY) === true ? undefined : { path };
}
```

| ماذا حدث؟ | ماذا نرسل؟ | من يعود إلى الصفحة؟ |
|---|---|---|
| زائر فتح رابطًا | العنوان | أي شخص يدخل |
| انتهت جلسة سارة | العنوان مع معرّف سارة | سارة وحدها |
| سارة سجّلت الخروج | لا شيء | لا أحد |

ثم تستخدمه `firstPageFor`، في `first-page.ts`:

```ts
export function firstPageFor(user: User, returnTo?: ReturnTo): string {
  if (user.companyId === null) return '/start';
  if (!user.profileCompleted) return '/profile';
  // The page of somebody else is not for this user.
  const isTheirs = returnTo?.userId === undefined || returnTo.userId === user.id;
  const page = returnTo && isTheirs ? pageInsideApp(returnTo.path) : undefined;
  return page ?? companyPath(user.companyId);
}
```

الخطوات الناقصة تأتي أولًا: الشركة، ثم الملف الشخصي. و`pageInsideApp` تقبل فقط عنوانًا داخل موقعنا. العنوان `//example.com` مثلًا يبدأ بـ `/`، لكنه عند المتصفح موقع آخر، فترفضه.

### 4.11 متى تنتهي الجلسة؟ وكيف نلاحظ؟

تنتهي الجلسة بعد 30 يومًا، أو عندما يحذف المستخدم الـ cookies، أو عندما تتغير كلمة مروره من متصفح آخر، بـ[إعادة التعيين](password-reset.md) أو [من الملف الشخصي](change-password.md). (تسجيل الخروج بالزر له طريق آخر، في [`sign-out.md`](sign-out.md).) الصفحة المفتوحة لا تعرف ذلك وحدها. تعرفه عندما ترسل أي طلب، ويجيب الخادم `UNAUTHENTICATED`.

لا نريد أن تفحص كل صفحة هذا الجواب بنفسها، فقد تنساه واحدة. لذلك نفحصه في مكان واحد، في `create-query-client.ts`:

```ts
    queryCache: new QueryCache({
      onError: (error) => {
        noticeEnd(error);
      },
    }),
```

- `QueryCache` هو مخزن كل القراءات، أي كل `useQuery`. و`onError` تعمل عندما تفشل أي قراءة.
- بجانبه `MutationCache` يفعل الشيء نفسه لكل `useMutation`.

والدالة `noticeEnd` في الملف نفسه:

```ts
  function noticeEnd(error: Error): void {
    if (isUnauthenticated(error)) endSession(queryClient);
    if (isNotAMember(error) && error.companyId !== undefined) {
      void leaveCompany(queryClient, error.companyId);
    }
  }
```

السطر الأول هو نهاية الجلسة. والباقي لحالة أخرى: الجلسة سليمة، لكن المستخدم لم يعد عضوًا في الشركة، فننسى بيانات هذه الشركة وحدها. شرحها في القسم 4.12 من [`companies.md`](companies.md).

وفحص نهاية الجلسة، في `session.ts`:

```ts
/** Checks our code and not the HTTP status: a wrong password is a 401 too. */
export function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'UNAUTHENTICATED';
}
```

كلمة المرور الخاطئة لها الرقم 401 أيضًا. لو فحصنا الرقم، لأنهى خطأ في الكتابة جلسة المستخدم.

ثم تنهي هذه الدالة كل شيء:

```ts
export function endSession(queryClient: QueryClient): void {
  const user = signedInUser(queryClient);
  if (!user) return;
  const isSigningOut = queryClient.isMutating({ mutationKey: SIGN_OUT_KEY }) > 0;
  forgetLoadedData(queryClient);
  if (!isSigningOut) queryClient.setQueryData(SESSION_ENDED_KEY, user.id);
  queryClient.setQueryData(HAD_USER_KEY, true);
  // RequireUser sees this and opens the sign-in page.
  queryClient.setQueryData(CURRENT_USER_KEY, null);
}
```

1. إذا لم يكن أحد داخل الموقع، لا نفعل شيئًا. الزائر لا يرى «انتهت جلستك»، لأنه لم تكن له جلسة.
2. ننسى كل البيانات المحمّلة.
3. نكتب علامة تقول إن جلسة هذا الشخص انتهت، إلا إذا كان المستخدم يسجّل الخروج في هذه اللحظة. هو يعرف أنها انتهت.
4. نجعل المستخدم `null`. يحدث render جديد لـ `RequireUser`، فيفتح صفحة الدخول.

**وإذا فشلت خمسة طلبات في اللحظة نفسها؟** الأول يجعل المستخدم `null`. والأربعة الباقية تتوقف عند `if (!user) return`. فيحدث انتقال واحد، وتظهر رسالة واحدة.

**وكيف يفرّق سؤال «من أنا؟» بين الزائر ومن انتهت جلسته؟** الخادم يجيب الاثنين بـ `UNAUTHENTICATED`. الفرق فيما كنا نعرفه من قبل، في `use-current-user.ts`:

```ts
    // Not a failure: it is the answer for a visitor. For somebody who was signed in it stays an
    // error, and the query client ends the session as after any other request.
    if (isUnauthenticated(error) && !signedInUser(client)) return null;
    throw error;
```

**ومتى يُرسل هذا السؤال؟** عند فتح الموقع، وعندما تُعرض صفحة محمية، وعندما يعود المستخدم إلى الـ tab أو يعود الاتصال. لذلك تكفي العودة إلى الـ tab لنلاحظ أن الجلسة انتهت.

### 4.12 رسالة تظهر مرة واحدة

صفحة الدخول تقرأ العلامة، ثم تمحوها:

```tsx
  // Remembered by this page alone. Whoever opens it again later does not see the message.
  const [sessionEnded] = useState(() => hasSessionEnded(queryClient));
  useEffect(() => {
    forgetSessionEnded(queryClient);
  }, [queryClient]);
```

- `useState` مع دالة تقرأ العلامة مرة واحدة، عند فتح الصفحة، وتتذكرها ما دامت الصفحة مفتوحة.
- `useEffect` تمحو العلامة من المخزن بعد أن تظهر الصفحة.
- العلامة في ذاكرة الصفحة فقط. لذلك تختفي الرسالة بعد التحديث. لو وضعناها في `state` الـ router، لحفظها المتصفح، ولعادت بعد كل تحديث.

### 4.13 شخص آخر على المتصفح نفسه

سارة رأت مهامها، ثم انتهت جلستها، ثم دخل عمر. لا يجوز أن يرى عمر مهام سارة، ولو للحظة.

```ts
export function forgetPreviousUser(queryClient: QueryClient, next: User): void {
  const previous = signedInUser(queryClient);
  if (previous && previous.id !== next.id) forgetLoadedData(queryClient);
}
```

عندنا حمايتان، كل واحدة لمكان تختبئ فيه البيانات:

| أين تبقى البيانات؟ | كيف ننساها؟ |
|---|---|
| في مخزن الطلبات | `endSession` و`forgetPreviousUser` تحذفانها **قبل** أن يتغير المستخدم |
| في `useState` داخل الصفحة | `key={user.id}` على `Outlet` |

**ما عمل `key`؟** عندما تتغير قيمتها، يعتبر React أن هذا component آخر. فيحذف القديم مع كل ما في الـ state، ويبني واحدًا جديدًا.

والحماية الثانية تفيد في حالة خاصة: الموقع مفتوح في اثنين من الـ tabs، وانتهت جلسة سارة دون أن تضغط زر الخروج. يدخل عمر من الثاني، والـ cookie واحدة للمتصفح كله. عندما نعود إلى الأول، يقول الخادم إن المستخدم هو عمر. فيتحول الـ tab إليه، دون رسالة ودون بيانات من سارة. (بعد إعادة تعيين كلمة المرور لا ننتظر العودة إلى الـ tab، كما في القسم 4.10 من [`password-reset.md`](password-reset.md).)

---

## 5. ماذا يحدث عند الفشل؟

| ماذا حدث | الجواب | ماذا يرى المستخدم؟ |
|---|---|---|
| إيميل مجهول، أو كلمة مرور خاطئة، أو حساب بلا كلمة مرور | `INVALID_CREDENTIALS` | صندوق أحمر فوق الحقلين، وما كتبه يبقى |
| وصل إلى حد | `TOO_MANY_ATTEMPTS` | كم ينتظر، ولا نقول أي حد |
| كلمة المرور صحيحة، وفشل الإيميل | `EMAIL_FAILED` | صفحة الرمز مع «إعادة المحاولة» |
| مرّت ساعة على محاولة الدخول | `NOT_FOUND` | صفحة الدخول مع «انتهت محاولة الدخول هذه» |
| انتهت الجلسة | `UNAUTHENTICATED` | صفحة الدخول مع «انتهت جلستك» |
| انقطع الاتصال، والصفحة مفتوحة | `INTERNAL` في الواجهة | تبقى الصفحة، ولا يخرج أحد |

### الحالة الأولى: هجوم على حساب سارة

المهاجم يعرف إيميلها، ويجرّب كلمات من عدة عناوين IP:

| اللحظة | ما حدث | الجواب |
|---|---|---|
| 1 | المهاجم يكتب 20 كلمة خاطئة من عنوانه الأول | `INVALID_CREDENTIALS` في كل مرة |
| 2 | يكتب كلمة أخرى من العنوان نفسه | `TOO_MANY_ATTEMPTS`، حد الـ IP |
| 3 | يكتب 10 كلمات من عنوان ثانٍ. صار المجموع 30 | `INVALID_CREDENTIALS` في كل مرة |
| 4 | يكتب كلمة أخرى من العنوان الثاني | `TOO_MANY_ATTEMPTS`، حد الإيميل |
| 5 | سارة تدخل من حاسوبها المعتاد | تدخل مباشرة |
| 6 | سارة تدخل من هاتف جديد بكلمتها الصحيحة | `TOO_MANY_ATTEMPTS`، حتى تنتهي الـ 15 دقيقة، أو تعيد تعيين كلمة المرور من الهاتف |

ولو خمّن المهاجم الكلمة الصحيحة قبل الحد، لاحتاج رمزًا من بريد سارة. وتصل إليها رسالة «دخول من جهاز جديد»، فتعرف أن شخصًا عنده كلمة مرورها.

### الحالة الثانية: من يعرف كلمة المرور ولا يملك البريد

يستطيع أن يطلب رموزًا ويخمّنها. لكل رمز 5 محاولات، ولا يأخذ أكثر من 5 رموز في الساعة و10 في اليوم. أي 50 تخمينًا في اليوم من مليون احتمال.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `sign-in.test.ts` | الجواب الواحد، والجهاز الجديد والمعروف، والأشخاص الستة، والطلبات المتزامنة، وسرية الـ tokens |
| `auth-limits.test.ts` | كل رقم من الحدود، والجهاز المعروف أثناء الهجوم |
| `attempt-counter.test.ts` | العدّ، وإرجاع المكان، ونسيان ما انتهى |
| `sign-in-page.test.tsx` | الصفحتان باللغتين، وكل رسالة، ومنع الضغط مرتين |
| `session-end.test.tsx` | الزائر، ونهاية الجلسة، والشخص الآخر، وانقطاع الاتصال |
| `return-to.test.tsx` و`first-page.test.ts` | العودة إلى الصفحة نفسها، ولمن، وأي عناوين مرفوضة |
| `e2e/sign-in.spec.ts` | الرحلة في متصفح حقيقي مع cookies حقيقية |

طريقة تشغيل اختبارات المتصفح في القسم 6 من [`sign-up-pages.md`](sign-up-pages.md).

### اختبار واحد بالتفصيل

نريد أن نثبت الحالة الأولى من القسم 5: الحساب ممنوع على الأجهزة الجديدة، وجهاز سارة يعمل. هذا أول الاختبار، من `auth-limits.test.ts`:

```ts
  it('a known device keeps working while the account is blocked for new ones', async () => {
    await inWorld(async (world) => {
      const { app } = world;
      const cookie = await knownBrowser(world);
      for (let n = 0; n < 30; n += 1) await signIn(app, WRONG);
      expectBlocked(await signIn(app, SARA.password), 15 * 60);

      const res = await signIn(app, SARA.password, { cookie });
      expect([res.status, res.body]).toMatchObject([200, { status: 'signed_in' }]);
```

- `knownBrowser` تنشئ حساب سارة، وتعيد cookies المتصفح الذي يعرفه الحساب.
- `signIn` دون `cookie` هي طلب من جهاز جديد. وتستخدم عنوان IP جديدًا في كل مرة، فلا نصل إلى حد الـ IP.
- بعد 30 كلمة خاطئة، `expectBlocked` تتأكد أن الكلمة **الصحيحة** تأخذ `TOO_MANY_ATTEMPTS`، وأن الانتظار 15 دقيقة.
- ثم الكلمة نفسها مع الـ cookies: تدخل سارة مباشرة.

إذا جعل أحد العدّادين عدّادًا واحدًا بالخطأ، يفشل هذا الاختبار.

**وكيف نختبر «الوقت نفسه»؟** لا نقيس الوقت، لأنه يتغير من تشغيل إلى آخر، فيفشل الاختبار أحيانًا دون سبب. بدلًا من ذلك نعدّ العمل: في كل حالة فاشلة يجب أن تعمل `verify` مرة واحدة، على بصمة لها الإعدادات البطيئة نفسها.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. تحتاج الخدمات، والموقع في terminal منفصل:

```sh
docker compose up -d
npm run dev
```

معنى خيارات `curl`، وطريقة إرسال SQL إلى `psql`، في القسم 7 من [`verification-code.md`](verification-code.md).

**التجهيز: حساب للتجربة.**

> **هذا الأمر يغيّر البيانات:** ينشئ حسابًا في قاعدة بيانات التطوير، ورسالة في Mailpit. التراجع في آخر التجربة 4.

```sh
curl -s -w '\n' -c /tmp/loopline-known.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","email":"learn-sign-in@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
```

خذ الرمز من `http://localhost:8025`، وضعه مكان `123456`:

```sh
curl -s -w '\n' -b /tmp/loopline-known.txt -c /tmp/loopline-known.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"123456"}' http://127.0.0.1:3000/api/auth/sign-up/verify
```

الآن الملف `/tmp/loopline-known.txt` هو «المتصفح المعروف».

### التجربة 1: إيميل مجهول وكلمة مرور خاطئة

هذه التجربة لا تغيّر قاعدة البيانات.

```sh
for email in learn-sign-in@example.com nobody-here@example.com; do
  curl -s -w '\n%{http_code} %{time_total}s\n' -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"not the password\"}" \
    http://127.0.0.1:3000/api/auth/sign-in
done
```

`%{http_code}` حالة الجواب، و`%{time_total}` كم ثانية أخذ الطلب.

**ماذا ترى؟**

- الجواب نفسه مرتين: `INVALID_CREDENTIALS` و401. يختلف `requestId` فقط، وهو رقم عشوائي لكل طلب.
- الوقتان متقاربان. أعد الأمر مرة أو مرتين: مرة يكون الأول أبطأ قليلًا، ومرة الثاني.

لا تعده أكثر من ذلك، فكل كلمة خاطئة تُعدّ في الحد.

### التجربة 2: جهاز معروف وجهاز جديد

> **هذا الأمر يغيّر البيانات:** يضيف جلسة، ثم محاولة دخول ورمزًا وصف إيميل، ورسالة في Mailpit.

```sh
# مع cookies المتصفح المعروف
curl -s -w '\n' -b /tmp/loopline-known.txt -c /tmp/loopline-known.txt \
  -H 'Content-Type: application/json' \
  -d '{"email":"learn-sign-in@example.com","password":"camel under the moon"}' \
  http://127.0.0.1:3000/api/auth/sign-in
# متصفح جديد، دون cookies
curl -s -w '\n' -c /tmp/loopline-new.txt -H 'Content-Type: application/json' \
  -d '{"email":"learn-sign-in@example.com","password":"camel under the moon"}' \
  http://127.0.0.1:3000/api/auth/sign-in
```

**ماذا ترى؟**

- الأول: `"status":"signed_in"` مع بيانات سارة.
- الثاني: `{"status":"code_required","resendInSeconds":60}`، ورسالة «دخول من جهاز جديد» في Mailpit.

الآن اسأل من المتصفح الجديد: من أنا؟

```sh
curl -s -w '\n' -b /tmp/loopline-new.txt http://127.0.0.1:3000/api/auth/me
```

الجواب `UNAUTHENTICATED`. محاولة الدخول ليست جلسة. وهذا الأمر يعدّ الصفوف، وهو يقرأ فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select
  (select count(*) from sign_in_attempts where user_id = u.id) as attempts,
  (select count(*) from trusted_devices where user_id = u.id) as devices,
  (select count(*) from sessions where user_id = u.id) as sessions,
  (select count(*) from sessions where user_id = u.id and revoked_at is not null) as revoked
from users u where u.email = 'learn-sign-in@example.com';
SQL
```

ترى محاولة واحدة، وجهازًا واحدًا، وجلستين، واحدة منهما ملغاة. الملغاة هي جلسة التجهيز: الدخول الجديد في المتصفح نفسه حل محلها.

أكمل بالرمز من الرسالة، ثم أعد أمر العدّ:

```sh
curl -s -w '\n' -b /tmp/loopline-new.txt -c /tmp/loopline-new.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"123456"}' http://127.0.0.1:3000/api/auth/sign-in/verify
```

صارت المحاولات 0، والأجهزة 2، والجلسات 3.

### التجربة 3: أنهِ جلستك وأنت داخل الموقع

> **هذه التجربة تغيّر البيانات:** تضيف جلستين وجهازًا، ورسالة في Mailpit.

1. افتح `http://localhost:5173` في المتصفح. إذا كنت داخل الموقع بحساب آخر، فاستخدم نافذة خاصة.
2. ادخل بالإيميل `learn-sign-in@example.com` وكلمة المرور `camel under the moon`، ثم اكتب الرمز من Mailpit.
3. افتح أدوات المطور بالزر F12. في Chrome اختر Application ثم Cookies، وفي Firefox اختر Storage ثم Cookies. احذف `loopline_session` **وحدها**.
4. انتقل إلى tab آخر، ثم عُد.
5. حدّث الصفحة.
6. ادخل من جديد.

**ماذا ترى؟**

- في الخطوة 1: صفحة الدخول، دون رسالة. أنت زائر.
- بعد الخطوة 4: صفحة الدخول مع «انتهت جلستك. سجّل الدخول من جديد.».
- بعد الخطوة 5: الرسالة اختفت.
- في الخطوة 6: تدخل دون رمز، لأن `loopline_device` ما زالت موجودة.

### التجربة 4: صل إلى الحد

> **انتبه:** بعد هذه التجربة لا تستطيع الدخول من جهازك إلى موقع التطوير، حتى تمر ساعة أو تعيد تشغيل الخادم. العدد في ذاكرة الخادم، ولا يتغير شيء في قاعدة البيانات.

```sh
for n in $(seq 21); do
  curl -s -o /dev/null -w '%{http_code} ' -H 'Content-Type: application/json' \
    -d '{"email":"nobody-here@example.com","password":"not the password"}' \
    http://127.0.0.1:3000/api/auth/sign-in
done; echo
```

ثم جرّب الكلمة **الصحيحة** من المتصفح المعروف:

```sh
curl -s -w '\n' -b /tmp/loopline-known.txt -H 'Content-Type: application/json' \
  -d '{"email":"learn-sign-in@example.com","password":"camel under the moon"}' \
  http://127.0.0.1:3000/api/auth/sign-in
```

**ماذا ترى؟**

- أولًا 401 عدة مرات، ثم 429. كلمات التجربة 1 معدودة أيضًا، فيأتي 429 قبل المحاولة 21.
- الكلمة الصحيحة تأخذ `TOO_MANY_ATTEMPTS`، ومعها `retryAfterSeconds`، مع أن الجهاز معروف. هذا حد الـ **IP**، وهو لكل من يستخدم العنوان. لو جاءت الكلمات الخاطئة من عناوين أخرى، لدخلت سارة.

**كيف تتراجع عن الحد؟** أوقف `npm run dev` بـ Ctrl+C، ثم شغّله من جديد.

**وكيف تتراجع عن التجارب كلها؟** هذا الأمر يحذف بيانات `learn-sign-in@example.com` فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
begin;
delete from sessions where user_id in
  (select id from users where email = 'learn-sign-in@example.com');
delete from trusted_devices where user_id in
  (select id from users where email = 'learn-sign-in@example.com');
delete from sign_in_attempts where user_id in
  (select id from users where email = 'learn-sign-in@example.com');
delete from verification_codes where user_id in
  (select id from users where email = 'learn-sign-in@example.com')
  or sign_up_attempt_id in
  (select id from sign_up_attempts where email = 'learn-sign-in@example.com');
delete from emails where to_email = 'learn-sign-in@example.com';
delete from sign_up_attempts where email = 'learn-sign-in@example.com';
delete from users where email = 'learn-sign-in@example.com';
commit;
SQL
rm -f /tmp/loopline-known.txt /tmp/loopline-new.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit.

### التجربة 5: «سرّع» الخادم وشاهد اختبارًا يكشفك

قد يفكر مبرمج: لماذا نفحص كلمة المرور إذا لم يوجد حساب؟ لنجب فورًا. جرّب ذلك.

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/accounts/sign-in-service.ts
```

> **هذا الأمر يغيّر ملف كود:** يضيف سطرًا يجيب فورًا إذا لم يوجد حساب.

```sh
sed -i "s/^      wrong = !(await/      if (account === undefined) throw new AppError('INVALID_CREDENTIALS');\n&/" \
  server/src/modules/accounts/sign-in-service.ts
npx vitest run --project server server/src/modules/accounts/sign-in.test.ts
```

**ماذا ترى؟** اختباران يفشلان:

- `is the same answer, after the same work, in every failed case`: الجواب لم يتغير، لكن `verify` لم تعمل للإيميل المجهول. في الفرق ترى `[]`، أي صفر مرات. هذا هو تسريب الوقت.
- `TOO_MANY_ATTEMPTS: over the limit the slow check does not even start`: السطر الجديد يرمي الخطأ و`wrong` ما زالت `false`، فيرجع المكان. إذن الإيميل المجهول لا يصل إلى الحد أبدًا، والمسجّل يصل. وهذا فرق ثانٍ يكشف من عنده حساب.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/accounts/sign-in-service.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. لا يوجد حساب بهذا الإيميل. لماذا نفحص كلمة المرور مع ذلك؟
2. ما الفرق بين محاولة الدخول والجلسة؟
3. مهاجم أوصل حساب سارة إلى حد الإيميل. من أين تستطيع سارة أن تدخل؟ ومن أين لا تستطيع؟
4. لماذا نعدّ المحاولة قبل أن نعرف نتيجتها؟
5. انقطع الإنترنت وأنت في صفحة الشركة. هل تُفتح صفحة الدخول؟ ولماذا؟
6. لماذا تفحص الواجهة الرمز `UNAUTHENTICATED`، ولا تفحص الرقم 401؟

<br>
<br>

---

## الإجابات

1. حتى يأخذ الجواب الوقت نفسه تقريبًا. الجواب السريع يكشف أن الإيميل غير مسجّل، ولو كان النص واحدًا.
2. المحاولة تقول إن كلمة المرور صحيحة وبقي الرمز. لا تفتح أي صفحة، ومدتها ساعة. الجلسة تقول إن المستخدم داخل الموقع، ومدتها 30 يومًا.
3. تدخل من أي جهاز معروف، لأن له عدّادًا خاصًا. ولا تستطيع من جهاز جديد حتى تنتهي مدة الحد، ولو كانت كلمتها صحيحة، إلا إذا أعادت تعيين كلمة المرور.
4. حتى لا تمر محاولات كثيرة تصل في اللحظة نفسها. كل واحدة تحجز مكانها عند وصولها، والكلمة الصحيحة تعيد مكانها.
5. لا. انقطاع الاتصال ليس جوابًا من الخادم، والجلسة ما زالت سليمة. لا يُخرج المستخدم إلا الجواب `UNAUTHENTICATED`.
6. لأن كلمة المرور الخاطئة لها الرقم 401 أيضًا. لو فحصنا الرقم، لأنهى خطأ في الكتابة جلسة سليمة.
