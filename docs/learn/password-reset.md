# كيف يعيّن المستخدم كلمة مرور جديدة إذا نسي القديمة؟

> شرح تعليمي لإعادة تعيين كلمة المرور، من الصفحة إلى الخادم (المهمتان 21 و22). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-31. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

**قبله:** هذه الميزة مبنية من أجزاء شرحناها من قبل، ولا نعيدها هنا:

- [`email.md`](email.md): الـ transaction والـ commit، وحفظ الإيميل ثم إرساله.
- [`verification-code.md`](verification-code.md): الرمز، والمحاولات الخمس، والقفل بـ `FOR UPDATE`.
- [`sign-up.md`](sign-up.md): الـ cookies، والـ token وبصمته، وبصمة كلمة المرور، والجلسة، والحدود.
- [`sign-up-pages.md`](sign-up-pages.md): النماذج، وصفحة الرمز، والانتقال بين الصفحات.
- [`sign-in.md`](sign-in.md): الجهاز المعروف، ومحاولة الدخول، وتغيّر المستخدم في الواجهة.
- [`sign-out.md`](sign-out.md): `BroadcastChannel`.

---

## 1. ماذا تفعل الميزة؟

شخص نسي كلمة المرور. نرسل رمزًا إلى إيميله، فيكتب الرمز وكلمة مرور جديدة معًا، ويصبح داخل الموقع.

الميزة مسؤولة عن:

- التأكد أن من يطلب يقرأ بريد صاحب الحساب.
- إعطاء الجواب نفسه لكل إيميل، فلا يعرف أحد من عنده حساب.
- حفظ كلمة المرور الجديدة، وإخراج كل من كان داخل الحساب.
- إخبار صاحب الحساب أن كلمة المرور تغيّرت.

**عناوين الـ API:**

| العنوان | عمله |
|---|---|
| `POST /api/auth/password-reset` | يستقبل الإيميل ويرسل رسالة |
| `GET /api/auth/password-reset` | يعيد حالة صفحة الرمز، لتبقى صحيحة بعد تحديثها |
| `POST /api/auth/password-reset/verify` | يستقبل الرمز وكلمة المرور الجديدة معًا |
| `POST /api/auth/password-reset/resend` | يرسل رسالة جديدة |

**الصفحات:** `/password-reset` للإيميل، و`/password-reset/code` للرمز وكلمة المرور الجديدة.

> **الوضع الآن:** الميزة تعمل من المتصفح، من رابط «نسيت كلمة المرور؟» في صفحة الدخول. وهي لمن هو خارج الموقع فقط: من هو داخل الموقع لا تُفتح له الصفحتان. ومن يعرف كلمة مروره يغيّرها من ملفه الشخصي، كما في [`change-password.md`](change-password.md).

---

## 2. الرحلة من «نسيت كلمة المرور؟» إلى الدخول

مصطلح واحد جديد:

- **محاولة إعادة تعيين (password reset attempt):** صف يقول إن هذا المتصفح طلب كلمة مرور جديدة لهذا الإيميل، وبقي عليه الرمز. صالح ساعة واحدة. ويُحفظ لأي إيميل، سواء كان له حساب أم لا.

```mermaid
sequenceDiagram
    actor U as المستخدم
    participant P as الصفحة
    participant S as الخادم
    participant D as قاعدة البيانات
    participant E as الإيميل
    U->>P: يكتب الإيميل
    P->>S: POST /password-reset
    S->>D: محاولة + رمز + إيميل، ثم commit
    S->>E: الرمز، أو «لا يوجد حساب»
    S-->>P: الجواب نفسه في الحالتين + cookie
    U->>P: يكتب الرمز وكلمة المرور الجديدة
    P->>S: POST /password-reset/verify
    S->>D: قفل المستخدم، ثم كل التغييرات، ثم commit
    S->>E: «كلمة مرور جديدة»
    S-->>P: المستخدم + cookies الجلسة والجهاز
    P->>P: إخبار باقي الـ tabs وفتح أول صفحة
```

الخطوات بالكلمات:

1. يكتب المستخدم إيميله. يحفظ الخادم محاولة، ويعطي المتصفح cookie فيها token المحاولة.
2. تصل رسالة واحدة دائمًا: الرمز لمن له حساب، و«لا يوجد حساب» لغيره. والصفحة لا تعرف أيهما.
3. يكتب المستخدم الرمز وكلمة المرور الجديدة، ويرسلهما معًا.
4. في transaction واحدة: يُستخدم الرمز، وتُحفظ كلمة المرور، وتُغلق كل الجلسات، وتُنسى كل الأجهزة، ثم يدخل هذا المتصفح.
5. بعد الـ commit يصل إيميل «كلمة مرور جديدة».
6. تخبر الصفحة باقي الـ tabs أن تسأل الخادم من المستخدم الآن.

---

## 3. الملفات

في الخادم، في المجلد `server/src/`:

| الملف | عمله |
|---|---|
| `modules/accounts/auth-routes.ts` | العناوين الأربعة، بجانب عناوين التسجيل والدخول |
| `modules/accounts/password-reset-service.ts` | خطوات إعادة التعيين بالترتيب |
| `modules/accounts/password-reset-repository.ts` | كود قاعدة البيانات للمحاولات، وقفل المستخدم، وحفظ البصمة الجديدة |
| `modules/accounts/session-service.ts` | الدالة `endEverywhere` التي تغلق الجلسات وتنسى الأجهزة |
| `modules/accounts/verification-code-service.ts` | آلية الرمز المشتركة، ومنها اختيار الرسالة |
| `email/no-account-email.ts` | رسالة «لا يوجد حساب» |
| `email/password-changed-email.ts` | رسالة «كلمة مرور جديدة» |

وفي الواجهة، في المجلد `web/src/features/accounts/`:

| الملف | عمله |
|---|---|
| `password-reset-page.tsx` | صفحة الإيميل |
| `use-password-reset.ts` | طلب إرسال الإيميل |
| `password-reset-code-page.tsx` | ما يخص إعادة التعيين في صفحة الرمز المشتركة |
| `code-form.tsx` | حقل الرمز، ومعه هنا حقل كلمة المرور الجديدة |
| `use-open-code.ts` | طلبات صفحة الرمز، وإخبار الـ tabs بعد النجاح |
| `other-tabs.ts` | الرسائل بين الـ tabs |

أهم أعمدة الجدول `password_reset_attempts`:

| العمود | معناه |
|---|---|
| `token_hash` | بصمة الـ token الذي في cookie المتصفح |
| `email` | الإيميل كما كُتب |
| `locale` | لغة الصفحة، لرسالة «لا يوجد حساب» |
| `expires_at` | متى تنتهي المحاولة |

لاحظ ما **ليس** في الجدول: لا يوجد `user_id`، ولا أي عمود يقول إن للإيميل حسابًا.

---

## 4. الكود بترتيب التشغيل

### 4.1 الرابط في صفحة الدخول

```tsx
          <Link
            to="/password-reset"
            state={
              {
                email: typedEmail,
                returnTo: entered.returnTo,
                invited: entered.invited,
              } satisfies FormState
            }
            className="text-link font-medium underline underline-offset-4"
          >
            {t('signIn.forgotPassword')}
          </Link>
```

- `typedEmail` ما كتبه المستخدم في حقل الإيميل، فلا يكتبه مرتين.
- `returnTo` الصفحة التي أرادها قبل الدخول. تبقى معه حتى نهاية الرحلة.
- `invited` علامة على أنه جاء من رابط دعوة، فتُفتح الدعوة بعد الدخول.
- كلها في `state` الـ router، لا في العنوان. وكلمة المرور لا تدخل فيها أبدًا.

### 4.2 المحاولة المفتوحة: `startPasswordReset`

```ts
    startPasswordReset: async ({ email, locale }) => {
      const token = createToken();
      const prepared = await db.transaction(async (tx) => {
        const now = clock();
        await deleteOldPasswordResets(tx, new Date(now.getTime() - DELETE_AFTER_MS));
        const attempt = await insertPasswordReset(tx, {
          tokenHash: hashToken(token),
          email,
          locale,
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_VALID_MS),
          createdAt: now,
        });
        return verificationCodes.prepareCode(tx, {
          purpose: 'password_reset',
          passwordResetAttemptId: attempt.id,
        });
      });
      return { token, send: () => verificationCodes.sendPreparedCode(prepared) };
    },
```

الشكل نفسه في التسجيل: محاولة، ثم رمز، ثم دالة `send` تعمل بعد الـ commit. والفرق سطر لا تراه: **لا شيء هنا يسأل هل للإيميل حساب.**

**لماذا يتبع الرمز المحاولة، لا المستخدم؟** لأن الإيميل المجهول ليس له مستخدم. لو تبع الرمز المستخدم، لاحتاج الإيميل المجهول إلى طريق آخر في الكود، وكل فرق بين الطريقين قد يظهر في الجواب. وهناك فائدة ثانية: الرمز يعمل فقط في المتصفح الذي طلبه، لأن الـ token عنده وحده.

ثم العنوان في `auth-routes.ts`:

```ts
  router.post('/password-reset', limitPasswordResets, async (req, res) => {
    const { token, send } = await passwordReset.startPasswordReset(
      parseBody(passwordResetRequestSchema, req.body),
    );
    // Before sending, as in sign-up: after EMAIL_FAILED the browser needs the cookie.
    cookies.set(res, 'loopline_password_reset', token);
    res.json((await send()) satisfies CodeSentResponse);
  });
```

`loopline_password_reset` هي الـ cookie الخامسة في المشروع، ومدتها ساعة. لا تُدخل أحدًا إلى الموقع. تقول فقط: هذا المتصفح هو صاحب المحاولة. تُحذف بعد النجاح، وعند تسجيل الخروج أيضًا، لأن المحاولة تعرض إيميل صاحبها.

### 4.3 لماذا يأخذ كل إيميل الجواب نفسه؟

لو قالت الصفحة «لا يوجد حساب بهذا الإيميل»، لاستطاع أي شخص أن يجرّب إيميلات ويعرف من يستخدم Loopline. لذلك يكون الفرق في صندوق البريد وحده، ولا يراه إلا صاحبه. هذا الجزء من `writeMessage` يختار الرسالة:

```ts
    if (purpose === 'password_reset') {
      if (account === undefined) {
        return {
          to: recipient.email,
          template: 'no_account',
          content: renderNoAccountEmail({ locale: recipient.locale }),
        };
      }
      return {
        to: account.email,
        template: TEMPLATES[purpose],
        content: renderCodeEmail({ purpose, locale: account.locale, code }),
      };
    }
```

- لا حساب: رسالة «لا يوجد حساب»، بلغة الصفحة. والرمز يُنشأ وتُحفظ بصمته، لكنه لا يُرسل إلى أحد.
- له حساب: الرمز، بلغة الحساب.

**لماذا لا نكتفي بعدم إرسال شيء للإيميل المجهول؟** لأن الإرسال يأخذ وقتًا، وقد يفشل. الجواب السريع، أو الذي لا يفشل أبدًا، سيقول «لا يوجد حساب» دون كلام.

والتشابه يجب أن يكون في كل خطوة، لا في الجواب الأول فقط:

| أين قد يظهر الفرق؟ | ماذا نفعل؟ |
|---|---|
| وقت الجواب بعد كتابة الإيميل | رسالة واحدة تُرسل في الحالتين |
| `EMAIL_FAILED` | يظهر في الحالتين عندما يتعطل الإرسال |
| الرمز الخاطئ | `CODE_INVALID` أربع مرات، ثم `CODE_EXPIRED`، في الحالتين |
| الحدود والستون ثانية | الرسالتان تُعدّان معًا |
| الإيميل في صفحة الرمز | كما كُتب |
| الوقت بعد كتابة الرمز | بصمة كلمة المرور تُحسب دائمًا، كما في القسم 4.5 |

**لماذا «كما كُتب»؟** سارة سجّلت بـ `sara@example.com`. يكتب غريب `SARA@example.com`. لو أعدنا الإيميل من جدول `users`، لتغيّرت الأحرف أمامه، ولعرف أن الحساب موجود.

```ts
      // The email as it was typed. In the letters of the account it would give the account away.
      const { id, email } = await openAttempt(token);
```

والنص في الصفحة صادق أيضًا: «أرسلنا إيميلًا إلى … إذا كان له حساب في Loopline، فستجد فيه رمزًا».

### 4.4 صفحة الرمز وكلمة المرور الجديدة

الصفحة هي `CodePage` نفسها، مع `flow="password-reset"`. وفي `code-page.tsx` سطر واحد يضيف الحقل الثاني:

```tsx
            withNewPassword={flow === 'password-reset'}
```

وعند الإرسال، في `code-form.tsx`:

```tsx
    verify.mutate(withNewPassword ? { code, password } : { code }, {
      onError: (error) => {
        const type = codeOf(error);
        if (type === 'CODE_INVALID' || type === 'CODE_EXPIRED') {
          setError('code', { type }, { shouldFocus: true });
        }
        // The code was not checked, so it still works and stays in its field.
        const rule = fieldRuleOf(error, 'password');
        if (rule !== undefined) setError('password', { type: rule }, { shouldFocus: true });
      },
    });
```

كل خطأ يظهر تحت حقله، وما كُتب في الحقل الآخر يبقى. من أخطأ في الرمز لا يكتب كلمة المرور من جديد.

**لماذا نرسل الاثنين معًا، لا في صفحتين؟** لو أرسلنا الرمز وحده أولًا، لاحتجنا أن نتذكر أن هذا المتصفح كتب رمزًا صحيحًا ولم يختر كلمة مرور بعد. حالة جديدة، ومدة جديدة، وأخطاء جديدة. مع الطلب الواحد إما أن يحدث كل شيء، أو لا يحدث شيء.

### 4.5 قبل الـ transaction

هذه بداية `confirmPasswordReset`:

```ts
      const { id, email } = await openAttempt(token);
      // Before the code, so a weak password does not use up a try.
      checkNewPassword(password);
      // Also before it, and for every email: hashing is slow, so hashing only after a correct code
      // or only for an account would say something. And no lock is held during the slow part.
      const passwordHash = await hashPassword(password);
```

الترتيب هنا مقصود:

1. **المحاولة أولًا.** إذا انتهت، فالجواب `NOT_FOUND`، وتعود الصفحة إلى خطوة الإيميل.
2. **كلمة المرور قبل الرمز.** من يختار `password` يأخذ `VALIDATION`، ويبقى رمزه بمحاولاته الخمس كلها.
3. **البصمة قبل فحص الرمز.** حسابها بطيء عن قصد. لو حسبناها بعد الرمز الصحيح فقط، لقال الوقتُ شيئًا. ولو حسبناها داخل الـ transaction، لانتظر غيرنا القفل أثناء الجزء البطيء.

### 4.6 كل شيء في transaction واحدة

`verifyCode` تفحص الرمز، ثم تشغّل هذه الدالة في الـ transaction نفسها:

```ts
        async (tx) => {
          const now = clock();
          // First the lock on the user. Every sign-in needs it too, so one with the old password
          // is either finished, and ended below, or it waits and then sees the new password.
          const user = await lockUserByEmail(tx, email);
          // Somebody guessed a code that was sent to nobody.
          if (user === undefined) return undefined;

          await savePasswordHash(tx, user.id, passwordHash);
          await sessions.endEverywhere(tx, user.id);
          await deleteSignInAttempts(tx, user.id);
          await endPasswordReset(tx, id, now);
          await cancelOtherResetCodes(tx, { id, email }, now);
          return {
            user,
            sessionToken: await sessions.createSession(tx, user.id, oldSessionToken),
            deviceToken: await sessions.trustDevice(tx, user.id),
            queued: await emailService.queue(tx, { to: user.email, template: 'password_changed' }),
          };
        },
```

| السطر | ماذا يفعل؟ | لماذا؟ |
|---|---|---|
| `savePasswordHash` | يحفظ البصمة الجديدة | القديمة لا تعمل بعد الآن |
| `endEverywhere` | يغلق كل الجلسات، وينسى كل الأجهزة المعروفة | القسم التالي |
| `deleteSignInAttempts` | يحذف محاولات الدخول المفتوحة | من كتب الكلمة القديمة وبقي عليه الرمز لا يكمل |
| `endPasswordReset` | ينهي هذه المحاولة | لا تُستخدم مرتين |
| `cancelOtherResetCodes` | يعطل رموز المحاولات الأخرى للإيميل نفسه | القسم 4.8 |
| `createSession` و`trustDevice` | يُدخلان هذا المتصفح، ويجعلانه معروفًا | كتب الرمز وكلمة المرور، وهذا كل ما نطلبه من جهاز جديد |
| `queue` | يحفظ صف الإيميل بحالة `pending` | يُرسل بعد الـ commit |

**لماذا كلها معًا؟** تخيل أن كلمة المرور حُفظت، ثم تعطلت قاعدة البيانات قبل إغلاق الجلسات. يظن صاحب الحساب أنه أخرج السارق، والسارق ما زال داخله. في transaction واحدة لا توجد حالة في الوسط. وإذا فشل أي سطر، يعود الرمز صالحًا أيضًا، فيستطيع المستخدم أن يضغط الزر مرة ثانية.

**لماذا نغلق كل الجلسات وننسى كل الأجهزة؟** هذا في `session-service.ts`:

```ts
    endEverywhere: async (tx, userId) => {
      await revokeUserSessions(tx, userId, clock());
      await deleteTrustedDevices(tx, userId);
    },
```

- الجلسة لا تحتاج كلمة المرور. من سرق جلسة يبقى داخل الموقع 30 يومًا، مهما تغيّرت الكلمة، إلى أن نغلقها.
- والجهاز المعروف يعفي من الرمز. هاتف ضائع يجب أن يُسأل عن الرمز من جديد. وهناك طريقة ثانية لإخراج جهاز ضائع: تغيير كلمة المرور من داخل الموقع، كما في [`change-password.md`](change-password.md).
- الثمن: كل جهاز آخر لك يحتاج رمزًا مرة واحدة.
- الشرط هو `userId` هذا المستخدم. من يشاركك المتصفح لا يفقد جهازه المعروف.

**وإذا كان الرمز صحيحًا، ولا يوجد حساب؟** هذا يحدث فقط إذا خمّن أحد رمزًا لم يصل إلى أي شخص. تعود `undefined`، ثم نرمي `CODE_EXPIRED` بعد نهاية الـ transaction، كأي رمز منتهٍ.

### 4.7 دخول في اللحظة نفسها

شخص يعرف الكلمة القديمة، ويضغط «تسجيل الدخول» في اللحظة التي تضغط فيها «حفظ وتسجيل الدخول». هل تبقى له جلسة مفتوحة؟

الحل هو السطر الأول في الـ transaction، وهو في `password-reset-repository.ts`:

```ts
export async function lockUserByEmail(tx: Tx, email: string): Promise<SignedInUser | undefined> {
  const [user] = await tx
    .select(signedInUser)
    .from(users)
    .where(eq(sql`lower(${users.email})`, sql`lower(${email})`))
    .for('update');
  return user;
}
```

كل دخول يقفل صف المستخدم نفسه قبل أن ينشئ جلسة. فلا يعمل الاثنان معًا، بل واحد بعد الآخر. وتبقى حالتان فقط:

| من أخذ القفل أولًا؟ | ماذا يحدث للدخول بالكلمة القديمة؟ |
|---|---|
| الدخول | ينجح، ثم تأتي إعادة التعيين وتغلق جلسته الجديدة مع الباقي |
| إعادة التعيين | ينتظر، ثم يرى أن البصمة تغيّرت، فيأخذ `INVALID_CREDENTIALS` |

والحالة الثانية يكشفها هذا السطر من `sign-in-service.ts`:

```ts
        // The password was changed while we were checking the old one.
        if (locked?.passwordHash !== passwordHash) throw new AppError('INVALID_CREDENTIALS');
```

ومن بقي عليه رمز الجهاز الجديد فقط؟ محاولة دخوله حُذفت، فيأخذ `NOT_FOUND`.

**ماذا لو نسينا القفل؟** قد تُغلق إعادة التعيين الجلسات الموجودة، وبعدها بلحظة يحفظ الدخول القديم جلسته. جلسة لم يرها أحد، وتعمل 30 يومًا.

### 4.8 طلبات أخرى للإيميل نفسه

ربما ضغط المستخدم «إرسال الرمز» من هاتفه ومن حاسوبه. وربما فتح غريب طلبًا بإيميل سارة. بعد النجاح يجب ألا تعمل الرموز الأخرى. الحل السهل أن ننهي محاولاتها، لكنه يكشف شيئًا:

- الغريب كان يرى صفحة الرمز. فجأة يصبح جوابه `NOT_FOUND`.
- إذن أعاد أحد تعيين كلمة المرور. إذن **لهذا الإيميل حساب**.

لذلك تبقى المحاولة مفتوحة، ويتغير الرمز وحده، في `cancelOtherResetCodes`:

```ts
  await tx
    .update(verificationCodes)
    // No code has an empty hash, so none matches.
    .set({ codeHash: '' })
```

بصمة أي رمز 64 حرفًا، فلا يساوي أي رمز نصًا فارغًا. والغريب يأخذ `CODE_INVALID` كما كان، ولا يلاحظ شيئًا.

وقبلها يقفل الكود المحاولات الأخرى، بطريقة خاصة:

```ts
    // One whose code is being checked right now waits for the user's row, which we hold. Waiting
    // for it here would block both, so it is skipped: it comes after us, and the last one wins.
    .for('update', { skipLocked: true });
```

`skipLocked` تعني: إذا كان الصف مقفلًا عند غيرنا، فاتركه ولا تنتظر. تخيل طلبين صحيحين معًا، وكل منهما قفل محاولته. الأول معه صف المستخدم أيضًا، والثاني ينتظره. لو انتظر الأول محاولة الثاني، لانتظر كل منهما الآخر، وهذا هو الـ deadlock. مع `skipLocked` ينتهي الأول، ثم يعمل الثاني، وتبقى كلمة مروره هو.

### 4.9 إيميل «كلمة مرور جديدة»

لماذا نرسله إلى شخص غيّر الكلمة بنفسه؟ لأنه ربما لم يكن هو. ربما خدعه أحد ليعطيه الرمز. الرسالة تقول له ماذا يفعل، ولا تحتوي على كلمة المرور.

الصف حُفظ داخل الـ transaction. والإرسال في آخر العنوان، بعد كل شيء:

```ts
    setSignedIn(req, res, tokens);
    cookies.clear(res, 'loopline_password_reset');
    await tellOwner();
    res.json(userResponse(user));
```

و`tellOwner` تستدعي `notify` من `email-service.ts`:

```ts
    notify: async (email, content) => {
      try {
        await deliver(email, content);
      } catch (err) {
        // EMAIL_FAILED was already logged, with its reason.
        if (err instanceof AppError) return;
        logger.error({ err, emailId: email.id }, 'the result of an email was not saved');
      }
    },
```

- هي `deliver` نفسها، بمحاولاتها الثلاث. الفرق أنها **لا ترمي خطأ أبدًا**.
- رمز التحقق دون إيميل لا ينفع، لذلك يظهر `EMAIL_FAILED` للمستخدم. أما هنا فالعمل انتهى: كلمة المرور الجديدة تعمل. لو قلنا «فشل»، لظن المستخدم أنها لم تُحفظ.
- الفشل يبقى في جدول `emails` وفي السجل.
- الثمن: إذا كان خادم الإيميل معطلًا، ينتظر المستخدم حتى 9 ثوانٍ قبل الجواب.

### 4.10 كيف تعرف الـ tabs الأخرى؟

الـ cookie واحدة للمتصفح كله. تخيل أن عمر داخل الموقع في tab، وسارة تكمل إعادة التعيين في tab آخر. بعد النجاح صارت الجلسة لسارة، وعمر خرج من هذا المتصفح. لكن بياناته ما زالت ظاهرة في الـ tab الأول.

بعد النجاح، في `use-open-code.ts`:

```ts
    onSuccess: async ({ user }) => {
      await saveCurrentUser(queryClient, user);
      // Somebody else may have been signed in here. Their data must not stay in an open tab.
      if (flow === 'password-reset') tellOtherTabsToAskAgain();
    },
```

والرسالة في `other-tabs.ts`، عبر `BroadcastChannel` المشروحة في القسم 4.5 من [`sign-out.md`](sign-out.md):

```ts
export function tellOtherTabsToAskAgain(): void {
  const channel = new BroadcastChannel(ASK_AGAIN_CHANNEL);
  // Without an id: the server says who it is, and a message proves nothing.
  channel.postMessage(null);
  channel.close();
}
```

وكل tab يستمع، في `app.tsx`:

```tsx
  useEffect(
    () => listenForAskAgain(() => void queryClient.refetchQueries({ queryKey: CURRENT_USER_KEY })),
    [queryClient],
  );
```

`refetchQueries` تعيد السؤال «من أنا؟» الآن. يجيب الخادم «سارة»، فتُنسى بيانات عمر وتُبنى الصفحة من جديد، كما في القسم 4.13 من [`sign-in.md`](sign-in.md).

عندنا الآن رسالتان بين الـ tabs، والفرق بينهما مهم:

| | الخروج | إعادة التعيين |
|---|---|---|
| ماذا تقول؟ | «خرج هذا المستخدم» | «اسأل الخادم من جديد» |
| ماذا تحمل؟ | معرّف المستخدم | لا شيء |
| ماذا يفعل الـ tab؟ | ينسى البيانات ويفتح صفحة الدخول | يسأل، ثم يتصرف حسب الجواب |

**لماذا لا نرسل المستخدم الجديد في الرسالة؟** الخادم وحده يعرف لمن الجلسة. ولو تأخرت الرسالة ودخل شخص ثالث، يبقى الجواب صحيحًا، لأنه يأتي من الخادم.

**ولماذا قناة ثانية باسم آخر؟** قد يكون في المتصفح tab فيه نسخة قديمة من الموقع، تعرف القناة الأولى فقط. لو وصلت إليه رسالتنا هناك، لفهمها كخروج.

**والأجهزة الأخرى؟** `BroadcastChannel` لا تخرج من هذا المتصفح. المتصفح الآخر يكتشف عند طلبه التالي أن جلسته أُغلقت، فيرى «انتهت جلستك».

---

## 5. ماذا يحدث عند الفشل؟

| ماذا حدث | الجواب | ماذا يرى المستخدم؟ |
|---|---|---|
| إيميل ليس له حساب | النجاح نفسه | صفحة الرمز. والحقيقة في بريد صاحب الإيميل |
| فشل إرسال الرمز | `EMAIL_FAILED` | صفحة الرمز مع «إعادة المحاولة» |
| كلمة مرور قصيرة أو شائعة | `VALIDATION` | خطأ تحت كلمة المرور، والرمز يبقى صالحًا |
| رمز خاطئ | `CODE_INVALID` | خطأ تحت الرمز، وكلمة المرور تبقى مكتوبة |
| رمز انتهى، أو خمس محاولات خاطئة | `CODE_EXPIRED` | زر «إرسال رمز جديد» |
| مرّت ساعة، أو لا توجد cookie | `NOT_FOUND` | صفحة الإيميل مع «انتهت محاولة إعادة التعيين هذه» |
| وصل إلى حد | `TOO_MANY_ATTEMPTS` | كم ينتظر |
| فشل إيميل «كلمة مرور جديدة» | النجاح | لا شيء. هو داخل الموقع |

**الحدود**، وكلها في `limits.ts`. طريقة حسابها في القسم 4.9 من [`sign-up.md`](sign-up.md):

| الحد | العدد | مشترك؟ |
|---|---|---|
| طلبات إعادة التعيين لكل IP | 20 في الساعة | خاص بها |
| الرسائل لكل عنوان إيميل، بالنوعين | 5 في الساعة و10 في اليوم | تُعدّ وحدها |
| إعادة الإرسال لكل IP | 20 في الساعة | مع التسجيل والدخول |
| الرموز الفاشلة لكل IP | 30 في الساعة | مع التسجيل والدخول |

من يخمّن له إذن 10 رموز في اليوم، ولكل رمز 5 محاولات: 50 تخمينًا من مليون احتمال.

### الحالة الأولى: سارق داخل حساب سارة

| اللحظة | ما حدث |
|---|---|
| 1 | السارق يعرف كلمة مرور سارة. هو داخل حسابها في متصفحه |
| 2 | سارة تعيد تعيين كلمة المرور من حاسوبها |
| 3 | الـ commit: جلسة السارق مغلقة، ومتصفحه غير معروف، والكلمة القديمة لا تعمل |
| 4 | السارق يضغط أي زر: `UNAUTHENTICATED`، ثم صفحة الدخول |
| 5 | يكتب الكلمة القديمة: `INVALID_CREDENTIALS` |

### الحالة الثانية: انقطع الاتصال أثناء الحفظ

ضغطت سارة «حفظ وتسجيل الدخول»، وحُفظ كل شيء، لكن الجواب ضاع. الصفحة لا تعرف ذلك، فتقول «حدث خطأ. حاول مرة أخرى.». تضغط سارة مرة ثانية:

- المحاولة انتهت، فالجواب `NOT_FOUND`، وتعود إلى صفحة الإيميل.
- لكن كلمة المرور الجديدة تعمل. لذلك ينصح الدليل بتجربة الدخول بها أولًا.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `password-reset.test.ts` | الأجوبة نفسها لكل إيميل، وكل خطأ، وكل ما يتغير بعد الرمز، والطلبات المتزامنة، والحدود، وسرية الرموز وكلمات المرور |
| `password-reset-emails.test.ts` | نص الرسالتين الجديدتين واتجاههما في اللغتين |
| `password-reset-pages.test.tsx` | الصفحتان باللغتين، وكل رسالة خطأ، ومنع الضغط مرتين، والـ tab الآخر |
| `e2e/password-reset.spec.ts` | الرحلة في متصفح حقيقي: متصفحان، واثنان من الـ tabs، وإيميل بلا حساب |

**كيف نختبر «الجواب نفسه»؟** يمشي الاختبار الرحلة كلها مرتين، مرة بإيميل له حساب ومرة بإيميل مجهول، ويسجّل كل ما يراه المتصفح: الحالة، والنص، والـ headers، والـ cookies. ويعدّ أيضًا كم مرة حُسبت بصمة كلمة المرور. ثم سطر واحد:

```ts
    expect(known).toEqual(unknown);
```

### اختبار واحد بالتفصيل

نريد أن نثبت القسم 4.7: لا تبقى جلسة لمن دخل بالكلمة القديمة في اللحظة نفسها. الاختبار يعمل 6 مرات، لثلاثة أنواع من الدخول، وكل نوع مرة قبل إعادة التعيين ومرة بعدها:

```ts
    ['on a known device', 'first', ['ok', 'ok']],
    ['on a known device', 'second', ['ok', 'INVALID_CREDENTIALS']],
    ['on a new device', 'first', ['ok', 'ok']],
    ['on a new device', 'second', ['ok', 'INVALID_CREDENTIALS']],
    ['with its emailed code', 'first', ['ok', 'ok']],
    ['with its emailed code', 'second', ['ok', 'NOT_FOUND']],
```

ثم يشغّل الاثنين بالترتيب المطلوب، ويفحص ما بقي:

```ts
        const results = await (place === 'first' ? inOrder(signIn, reset) : inOrder(reset, signIn));
        expect(results).toEqual(expected);

        // Only what the reset itself made.
        const open = await database.db.select().from(sessions).where(isNull(sessions.revokedAt));
        const devices = await database.db.select().from(trustedDevices);
        expect([...open, ...devices].map((row) => row.tokenHash)).toEqual(tokens);
        expect(await database.db.$count(signInAttempts)).toBe(0);
```

- `inOrder` تقفل صف المستخدم بنفسها، ثم تشغّل الأول وتنتظر حتى يقف عند القفل، ثم الثاني. وبعدها تفتح القفل. فالترتيب مؤكد، ولا نعتمد على الحظ.
- `tokens` فيها بصمتا الجلسة والجهاز اللذين أنشأتهما إعادة التعيين.
- التوقع: لا توجد جلسة مفتوحة ولا جهاز معروف إلا هذان، ولا محاولة دخول.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. تحتاج الخدمات، والموقع في terminal منفصل:

```sh
docker compose up -d
npm run dev
```

معنى خيارات `curl`، وطريقة إرسال SQL إلى `psql`، في القسم 7 من [`verification-code.md`](verification-code.md).

**التجهيز: حساب للتجربة.**

> **هذا الأمر يغيّر البيانات:** ينشئ حسابًا في قاعدة بيانات التطوير، ورسالة في Mailpit. التراجع في آخر التجربة 3.

```sh
curl -s -w '\n' -c /tmp/loopline-old.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","email":"learn-reset@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
```

خذ الرمز من `http://localhost:8025`، وضعه مكان `123456`:

```sh
curl -s -w '\n' -b /tmp/loopline-old.txt -c /tmp/loopline-old.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"123456"}' http://127.0.0.1:3000/api/auth/sign-up/verify
```

الآن الملف `/tmp/loopline-old.txt` هو «المتصفح القديم»: داخل الموقع، ومعروف.

### التجربة 1: إيميل له حساب وإيميل مجهول

> **هذه الأوامر تغيّر البيانات:** تضيف محاولتين ورمزين وصفّي إيميل، ورسالتين في Mailpit.

```sh
for name in learn-reset learn-nobody; do
  curl -s -w '\n' -c "/tmp/loopline-$name.txt" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$name@example.com\",\"locale\":\"ar\"}" \
    http://127.0.0.1:3000/api/auth/password-reset
done
```

ثم كلمة مرور قصيرة، ثم رمز خاطئ، لكل واحد منهما:

```sh
for name in learn-reset learn-nobody; do
  for password in short 'a river behind the hill'; do
    curl -s -w '\n' -b "/tmp/loopline-$name.txt" -H 'Content-Type: application/json' \
      -d "{\"code\":\"000000\",\"password\":\"$password\"}" \
      http://127.0.0.1:3000/api/auth/password-reset/verify
  done
done
```

وهذا الأمر يعرض الرمزين، وهو يقرأ فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select a.email, e.template, c.failed_attempts
from password_reset_attempts a
join verification_codes c on c.password_reset_attempt_id = a.id
join emails e on e.id = c.email_id
where a.email in ('learn-reset@example.com', 'learn-nobody@example.com')
order by a.created_at;
SQL
```

**ماذا ترى؟**

- الطلب الأول: `{"resendInSeconds":60}` للاثنين.
- كلمة المرور القصيرة: `VALIDATION` للاثنين. والرمز الخاطئ: `CODE_INVALID` للاثنين. لا يختلف إلا `requestId`.
- في الجدول `failed_attempts` يساوي 1، لا 2: كلمة المرور القصيرة لم تستهلك محاولة.
- الفرق الوحيد في Mailpit، وفي العمود `template`: رسالة فيها رمز، ورسالة «لا يوجد حساب في Loopline بهذا الإيميل».

### التجربة 2: كلمة مرور جديدة، والمتصفح القديم يخرج

ضع رمز إعادة التعيين من Mailpit مكان `123456`:

> **هذا الأمر يغيّر البيانات:** يغيّر كلمة المرور، ويغلق الجلسة القديمة، وينسى الجهاز القديم، ويضيف جلسة وجهازًا وصف إيميل، ورسالة في Mailpit.

```sh
curl -s -w '\n' -b /tmp/loopline-learn-reset.txt -c /tmp/loopline-learn-reset.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"123456","password":"a river behind the hill"}' \
  http://127.0.0.1:3000/api/auth/password-reset/verify
```

اسأل «من أنا؟» من المتصفحين، ثم عدّ الصفوف. هذان الأمران يقرآن فقط:

```sh
curl -s -w '\n' -b /tmp/loopline-old.txt http://127.0.0.1:3000/api/auth/me
curl -s -w '\n' -b /tmp/loopline-learn-reset.txt http://127.0.0.1:3000/api/auth/me
```

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select
  (select count(*) from sessions where user_id = u.id and revoked_at is null) as open,
  (select count(*) from sessions where user_id = u.id and revoked_at is not null) as closed,
  (select count(*) from trusted_devices where user_id = u.id) as devices
from users u where u.email = 'learn-reset@example.com';
SQL
```

والآن ادخل من المتصفح القديم، بالكلمة القديمة ثم بالجديدة:

> **هذا الأمر يغيّر البيانات:** يضيف محاولة دخول ورمزًا وصف إيميل، ورسالة في Mailpit.

```sh
for password in 'camel under the moon' 'a river behind the hill'; do
  curl -s -w '\n' -b /tmp/loopline-old.txt -H 'Content-Type: application/json' \
    -d "{\"email\":\"learn-reset@example.com\",\"password\":\"$password\"}" \
    http://127.0.0.1:3000/api/auth/sign-in
done
```

**ماذا ترى؟**

- المتصفح القديم يأخذ `UNAUTHENTICATED`، والجديد يعيد بيانات سارة.
- جلسة مفتوحة واحدة، وجلسة مغلقة واحدة، وجهاز واحد. الجهاز القديم حُذف، والجديد مكانه.
- الكلمة القديمة: `INVALID_CREDENTIALS`. والجديدة: `code_required`، لأن المتصفح القديم لم يعد معروفًا.
- في Mailpit رسالة «كلمة مرور جديدة لحسابك في Loopline».

### التجربة 3: اثنان من الـ tabs، والثاني يتغير وحده

> **هذه التجربة تغيّر البيانات:** تنشئ حسابًا لعمر، وتغيّر كلمة مرور سارة مرة ثانية، وتضيف جلسات وأجهزة، و3 رسائل في Mailpit.

1. افتح نافذة خاصة على `http://localhost:5173/password-reset`. اكتب `learn-reset@example.com`، واضغط الزر. اترك صفحة الرمز مفتوحة.
2. افتح نافذة خاصة ثانية بجانب الأولى، على `http://localhost:5173/sign-up`. النوافذ الخاصة المفتوحة معًا تشترك في الـ cookies. سجّل باسم `Omar` والإيميل `learn-reset-omar@example.com` وأي كلمة مرور، ثم اكتب رمزه.
3. انظر إلى الدائرة في أعلى نافذة عمر: فيها الحرف O.
4. عُد إلى الأولى، واكتب رمز سارة وكلمة مرور جديدة، واضغط الزر. **لا تلمس نافذة عمر.**

**ماذا ترى؟** نافذة عمر تتغير وحدها، وتصبح الدائرة S. لم ينقر أحد فيها. وصلت إليها الرسالة، فسألت الخادم، فقال «سارة».

**كيف تتراجع عن التجارب الثلاث؟** هذا الأمر يحذف بيانات إيميلات التجربة الثلاثة فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
begin;
create temp table learners on commit drop as select email from (values
  ('learn-reset@example.com'), ('learn-reset-omar@example.com'), ('learn-nobody@example.com')
) as t (email);
create temp table learned on commit drop as
  select id from users where email in (select email from learners);
delete from sessions where user_id in (select id from learned);
delete from trusted_devices where user_id in (select id from learned);
delete from sign_in_attempts where user_id in (select id from learned);
delete from verification_codes where user_id in (select id from learned)
  or sign_up_attempt_id in
  (select id from sign_up_attempts where email in (select email from learners))
  or password_reset_attempt_id in
  (select id from password_reset_attempts where email in (select email from learners));
delete from emails where to_email in (select email from learners);
delete from sign_up_attempts where email in (select email from learners);
delete from password_reset_attempts where email in (select email from learners);
delete from users where id in (select id from learned);
commit;
SQL
rm -f /tmp/loopline-old.txt /tmp/loopline-learn-reset.txt /tmp/loopline-learn-nobody.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit.

### التجربة 4: انسَ محاولات الدخول وشاهد الاختبارات تكشفك

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/accounts/password-reset-service.ts
```

> **هذا الأمر يغيّر ملف كود:** يحذف السطر الذي يحذف محاولات الدخول المفتوحة.

```sh
sed -i '/await deleteSignInAttempts(tx, user.id);/d' \
  server/src/modules/accounts/password-reset-service.ts
npx vitest run --project server server/src/modules/accounts/password-reset.test.ts
```

**ماذا ترى؟** ثلاثة اختبارات تفشل. وأهمها:

- `closes every session, and forgets every device and unfinished sign-in of this user`
- `a sign-in with the old password with its emailed code, that comes second, leaves nothing open`، وفيه الفرق بين `NOT_FOUND` المتوقعة و`ok`.

أي أن من كتب الكلمة القديمة قبل إعادة التعيين، وبقي عليه الرمز، يكمل الدخول بعدها. أُغلقت كل الجلسات، ثم فُتحت واحدة جديدة من الباب الجانبي.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/accounts/password-reset-service.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. إيميل بلا حساب. لماذا نرسل إليه رسالة، ولا نكتفي بالصمت؟
2. لماذا نفحص كلمة المرور الجديدة قبل الرمز؟
3. دخل السارق بالكلمة القديمة قبل إعادة التعيين بلحظة. لماذا لا تبقى جلسته؟
4. غريب عنده طلب مفتوح بإيميل سارة، ثم أعادت سارة تعيين كلمتها. لماذا لا ننهي طلب الغريب؟
5. فشل إيميل «كلمة مرور جديدة». لماذا لا نقول للمستخدم؟
6. لماذا لا تحمل رسالة إعادة التعيين بين الـ tabs معرّف المستخدم، مع أن رسالة الخروج تحمله؟

<br>
<br>

---

## الإجابات

1. الإرسال يأخذ وقتًا وقد يفشل. لو لم نرسل، لكان الجواب أسرع ولا يفشل أبدًا، ولعرف السائل أنه لا يوجد حساب.
2. حتى لا تستهلك كلمة ضعيفة واحدة من المحاولات الخمس. الرمز يبقى صالحًا، ويختار المستخدم كلمة أخرى.
3. الدخول وإعادة التعيين يقفلان صف المستخدم نفسه، فيعملان واحدًا بعد الآخر. إذا سبق الدخول، فجلسته محفوظة عندما تغلق إعادة التعيين كل الجلسات، فتُغلق معها.
4. لأن جوابه سيتغير فجأة إلى `NOT_FOUND`، فيعرف أن للإيميل حسابًا. نعطل الرمز فقط، فتبقى أجوبته كما كانت.
5. لأن كلمة المرور حُفظت وتعمل. رسالة خطأ تجعله يظن العكس. والفشل مسجّل عندنا.
6. رسالة الخروج أمر: «انسَ هذا المستخدم»، فيجب أن تقول من هو. أما هذه فطلب: «اسأل الخادم»، والخادم يعرف لمن الجلسة الآن.
