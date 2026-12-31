# كيف يغيّر المستخدم كلمة مروره وهو داخل الموقع؟

> شرح تعليمي لتغيير كلمة المرور من الملف الشخصي، من الصفحة إلى الخادم (S1.8). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-31. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

**قبله:** معظم الأجزاء شرحناها من قبل، ولا نعيدها هنا:

- [`password-reset.md`](password-reset.md): الأقرب إلى هذه الميزة. فيه القفل، وما يُغلق مع كلمة المرور القديمة، وإيميل «كلمة مرور جديدة».
- [`sign-in.md`](sign-in.md): العدّاد الذي يحجز المكان قبل النتيجة، والجهاز المعروف، ونهاية الجلسة في الواجهة.
- [`sign-up.md`](sign-up.md): الـ token وبصمته، والجلسة، و`requireUser`، وقواعد كلمة المرور.
- [`sign-up-pages.md`](sign-up-pages.md): `useForm` و`useMutation`.
- [`profile.md`](profile.md): `USER_CHANGED`.

---

## 1. ماذا تفعل الميزة؟

شخص داخل الموقع يكتب كلمة مروره الحالية وكلمة جديدة. لا يحتاج رمزًا من الإيميل، لأن الكلمة الحالية تثبت أنه صاحب الحساب.

الميزة مسؤولة عن:

- التأكد من كلمة المرور الحالية، مع حد لمن يخمّنها.
- إخراج الحساب من كل متصفح آخر، مع بقاء هذا المتصفح داخل الموقع.
- إعطاء هذا المتصفح token جديدًا، حتى لا تعمل نسخة من القديم.

لها عنوان API واحد: `POST /api/auth/password`. يأخذ `currentPassword` و`password`، والثانية هي الجديدة. وجوابه بيانات المستخدم.

> **الوضع الآن:** الميزة تعمل من المتصفح، في قسم «كلمة المرور» تحت نموذج [الملف الشخصي](profile.md). ومن نسي كلمته الحالية يسجّل الخروج، ثم [يعيد تعيينها](password-reset.md).

---

## 2. الرحلة من الكلمة القديمة إلى الجديدة

```mermaid
sequenceDiagram
    actor U as المستخدم
    participant P as الصفحة
    participant S as الخادم
    participant D as قاعدة البيانات
    participant E as الإيميل
    U->>P: الكلمة الحالية والجديدة
    P->>S: POST /api/auth/password + cookie الجلسة
    S->>S: هل الجديدة مقبولة؟ وهل هي مختلفة؟
    S->>S: هل بقيت له محاولات؟ وهل الحالية صحيحة؟
    S->>D: قفل المستخدم، ثم كل التغييرات، ثم commit
    S->>E: «كلمة مرور جديدة»
    S-->>P: المستخدم + cookies جديدة للجلسة والجهاز
    P->>P: إغلاق الحقول وإظهار «تم تغيير كلمة المرور»
```

لاحظ أن الجواب يخرج **بعد** الإيميل. ستعرف في القسم 4.4 لماذا يهمنا هذا.

---

## 3. الملفات

في الخادم، في المجلد `server/src/modules/accounts/`:

| الملف | عمله |
|---|---|
| `auth-routes.ts` | العنوان، بجانب باقي عناوين الدخول |
| `password-change-service.ts` | الخطوات بالترتيب، والحد لكل مستخدم |
| `session-service.ts` | الدالة `endElsewhere`: إخراج الجميع إلا هذا المتصفح |
| `session-repository.ts` | كود قاعدة البيانات لها، ومنه `shortenSession` |
| `limits.ts` | رقم الحد الجديد |

وفي الواجهة، في المجلد `web/src/features/accounts/`:

| الملف | عمله |
|---|---|
| `password-section.tsx` | القسم كله: الزر، والحقلان، والرسائل |
| `use-change-password.ts` | طلب إرسال النموذج |
| `use-new-password-text.ts` | نص الخطأ تحت الكلمة الجديدة |
| `profile-page.tsx` | يعرض القسم تحت النموذج |

لا يوجد جدول جديد ولا migration.

---

## 4. الكود بترتيب التشغيل

### 4.1 ترتيب الفحوص

قبل كودنا يعمل اثنان من الـ middleware:

```ts
  router.post('/password', requireUser, limitWrongPasswords, async (req, res) => {
```

ثم تبدأ `changePassword` في `password-change-service.ts`:

```ts
      // Both before the current password, so they do not use up a try. Neither tells a stranger
      // anything: they only look at what was typed.
      checkNewPassword(password);
      if (password === currentPassword) {
        throw new AppError('VALIDATION', {
          fields: [{ path: 'password', rule: 'same_as_current' }],
        });
      }
      const checkedHash = await checkCurrentPassword(userId, currentPassword);
      // Before the transaction, because it is slow on purpose.
      const passwordHash = await hashPassword(password);
```

الترتيب كله، ومن يفشل في خطوة لا يصل إلى التي بعدها:

| # | السؤال | الجواب عند الفشل |
|---|---|---|
| 1 | هل له جلسة؟ وهل هو من فُتح له النموذج؟ | `UNAUTHENTICATED` أو `USER_CHANGED` |
| 2 | هل وصل عنوان IP إلى حده؟ | `TOO_MANY_ATTEMPTS` |
| 3 | هل الكلمة الجديدة مقبولة؟ وهل هي مختلفة؟ | `VALIDATION` |
| 4 | هل بقيت لهذا المستخدم محاولات؟ | `TOO_MANY_ATTEMPTS` |
| 5 | هل الكلمة الحالية صحيحة؟ | `INVALID_CREDENTIALS` |
| 6 | هل ما زالت هي المحفوظة، بعد القفل؟ | `INVALID_CREDENTIALS` |

**لماذا الجديدة قبل الحالية؟** حتى لا تستهلك كلمة ضعيفة محاولة، كما في إعادة التعيين.

**ألا يكشف هذا شيئًا لمن لا يعرف الكلمة الحالية؟** لا. الخطوة 3 تقارن بين نصّين كتبهما هو، ولا تنظر إلى المحفوظ. من يكتب `wrong one` مرتين يأخذ `same_as_current`، مع أنها ليست كلمة الحساب.

**ولماذا نرفض الكلمة نفسها أصلًا؟** لأن شيئًا لن يتغير، ومع ذلك ستخرج كل أجهزته ويصل إليه إيميل.

**والخطوة 6؟** بين فحص الكلمة والقفل وقت قصير، قد يعيد فيه صاحب الحساب تعيين كلمته من مكان آخر. الفحص الثاني مشروح في القسم 4.7 من [`password-reset.md`](password-reset.md). هنا يمنع سارقًا من أن يكتب كلمته فوق كلمة صاحب الحساب الجديدة.

### 4.2 الحد لكل مستخدم

تخيل أن سارة تركت حاسوبها مفتوحًا، وجلس أمامه شخص آخر. هو داخل حسابها، لكنه لا يعرف كلمتها. دون حد، يستطيع أن يخمّن حتى ينجح، ثم يملك الحساب.

```ts
  // By user and not by session or address: somebody at an open computer could change both.
  const wrongByUser = createAttemptCounter(limits.wrongCurrentPasswordsPerUser, { now: clock });
```

الرقم 10 كلمات خاطئة في الساعة. والعدّاد هو نفسه المشروح في القسم 4.8 من [`sign-in.md`](sign-in.md): يحجز المكان قبل الفحص، ويعيده إذا كانت الكلمة صحيحة. الجديد هو **المفتاح** الذي نعدّ به:

| لو كان العدّ حسب | ماذا يفعل من يخمّن؟ |
|---|---|
| الجلسة | يخمّن من جلسة أخرى للحساب نفسه، فيبدأ من الصفر |
| عنوان IP وحده | يغيّر الشبكة، فيبدأ من الصفر |
| المستخدم | لا شيء. الحساب واحد |

**لماذا لا نستخدم عدّاد الدخول لكل إيميل؟** لأن أي غريب يستطيع أن يملأه من صفحة الدخول. ولو كان مشتركًا، لمنع الغريب سارة من تغيير كلمتها في أكثر وقت تحتاج فيه إلى ذلك. لكن هذا العدّاد لا يصل إليه إلا من هو داخل الحساب.

**وحد الـ IP؟** يبقى مشتركًا مع الدخول: 20 كلمة خاطئة في الساعة للصفحتين معًا. فلا يكسب أحد محاولات جديدة بالانتقال بينهما.

بعد الحد تُرفض الكلمة الصحيحة أيضًا، ويبقى المستخدم داخل الموقع. وإذا كان مستعجلًا، تبقى له إعادة التعيين بالإيميل.

### 4.3 كل شيء في transaction واحدة

```ts
        await savePasswordHash(tx, userId, passwordHash);
        const newSessionToken = await sessions.endElsewhere(tx, userId, sessionToken);
        await deleteSignInAttempts(tx, userId);
        await cancelOtherResetCodes(tx, { email: user.email }, clock());
        return {
          user,
          sessionToken: newSessionToken,
          deviceToken: await sessions.trustDevice(tx, userId),
          queued: await emailService.queue(tx, { to: user.email, template: 'password_changed' }),
        };
```

هذه خطوات إعادة التعيين نفسها، وسبب كل سطر في القسم 4.6 من [`password-reset.md`](password-reset.md). هناك فرقان فقط:

- `endElsewhere` مكان `endEverywhere`. هو موضوع القسم التالي.
- `cancelOtherResetCodes` دون `id`. لا توجد هنا محاولة إعادة تعيين نستثنيها، فتتعطل رموز **كل** المحاولات المفتوحة لهذا الإيميل.

### 4.4 token جديد، والقديم يعيش دقيقة

هذا الجزء الجديد حقًا. في `session-service.ts`:

```ts
    endElsewhere: async (tx, userId, token) => {
      const now = clock();
      const tokenHash = hashToken(token);
      const until = new Date(now.getTime() + REPLACED_SESSION_VALID_MS);
      if (!(await shortenSession(tx, tokenHash, { now, until }))) {
        throw new AppError('UNAUTHENTICATED');
      }
      await revokeOtherSessions(tx, { userId, tokenHash }, now);
      await deleteTrustedDevices(tx, userId);
      return createSession(tx, userId);
    },
```

1. الجلسة الحالية تنتهي بعد دقيقة، بدل 30 يومًا.
2. إذا لم نجدها مفتوحة، نرمي `UNAUTHENTICATED`، فيُلغى كل شيء. هذا لمن ضغط «تسجيل الخروج» في tab آخر في اللحظة نفسها: لا يجوز أن نُدخله من جديد.
3. كل جلسة أخرى لهذا المستخدم تُغلق فورًا.
4. كل أجهزته المعروفة تُنسى. وبعدها تجعل `trustDevice` هذا المتصفح معروفًا من جديد.
5. جلسة جديدة، لها token جديد.

**لماذا token جديد؟** ربما نسخ أحد الـ cookie من هذا المتصفح. النسخة تحمل الـ token نفسه، فلا يستطيع الخادم أن يفرّق بينها وبين صاحبها. لو أبقينا الـ token، لبقي السارق داخل الحساب بعد تغيير الكلمة. مع token جديد يصل إلى هذا المتصفح وحده، تموت النسخة.

**ولماذا لا يموت القديم فورًا؟** انظر إلى العنوان في `auth-routes.ts`:

```ts
    setSignedIn(req, res, tokens);
    await tellOwner();
    res.json(userResponse(user));
```

`setSignedIn` تجهّز الـ cookies، لكنها لا تسافر إلا مع الجواب، والجواب ينتظر الإيميل حتى 9 ثوانٍ. ماذا يحدث خلالها إذا كان لسارة tab آخر؟

| اللحظة | ما حدث | لو أُغلق القديم فورًا | مع الدقيقة |
|---|---|---|---|
| 1 | الـ commit: الكلمة تغيّرت | الـ token القديم ميت | القديم يعمل دقيقة |
| 2 | الـ tab الآخر يرسل طلبًا بالـ cookie القديمة | `UNAUTHENTICATED`، و«انتهت جلستك» | يعمل |
| 3 | يصل الجواب ومعه الـ cookie الجديدة | سارة خرجت من ذلك الـ tab دون سبب | كل الـ tabs تستخدم الجديدة |

دقيقة أطول بكثير من 9 ثوانٍ، فتكفي لشبكة بطيئة أيضًا. والثمن: النسخة المسروقة من هذا المتصفح تعمل دقيقة أخرى.

والكتابة في `session-repository.ts`:

```ts
    // Never later than it would have ended anyway.
    .set({ expiresAt: sql`least(${sessions.expiresAt}, ${until.toISOString()}::timestamptz)` })
```

`least` في SQL تعيد الأصغر من القيمتين. إذا بقيت للجلسة 10 ثوانٍ فقط، تبقى 10. الدقيقة تُقصّر الجلسة، ولا تطيلها أبدًا.

ولاحظ أننا نغيّر `expires_at`، لا `revoked_at`. الجلسة لم تُلغَ، بل صار لها موعد أقرب. و`requireUser` يفحص الموعد في كل طلب، فلا نحتاج كودًا يعمل بعد دقيقة.

### 4.5 الـ tabs والأجهزة الأخرى

| أين؟ | ماذا يحدث؟ | متى يظهر ذلك؟ |
|---|---|---|
| هذا الـ tab | يبقى داخل الموقع | فورًا |
| tab آخر في المتصفح نفسه | يبقى داخل الموقع | لا يلاحظ شيئًا |
| متصفح أو هاتف آخر | خرج | عند طلبه التالي، أو عند العودة إلى الـ tab |
| نسخة من cookie هذا المتصفح | تتوقف | بعد دقيقة |
| شخص آخر يستخدم المتصفح نفسه | يبقى جهازه معروفًا | لا يلاحظ شيئًا، إلا إذا كان أقدم خمسة أشخاص |

**لماذا لا نرسل رسالة إلى الـ tabs الأخرى، كما في إعادة التعيين؟** هناك قد يتغير المستخدم: عمر في tab، وسارة تكمل في tab آخر. أما هنا فالمستخدم هو نفسه قبل التغيير وبعده، وبياناته لم تتغير. والـ cookie واحدة للمتصفح كله، فيأخذ كل tab الجديدة وحده في طلبه التالي.

**والمتصفح الآخر** جلسته مغلقة، فيرى «انتهت جلستك». ولأن جهازه نُسي، يحتاج إلى الكلمة الجديدة **ورمز** من الإيميل، مرة واحدة. وبهذا تُخرج حسابك من هاتف ضاع منك.

### 4.6 القسم في صفحة الملف الشخصي

في `profile-page.tsx`:

```tsx
          <ProfileForm user={user} profile={profile} />
          {/* Not in the first step of a new user, who has just chosen a password. */}
          {profile.user.profileCompleted && <PasswordSection user={profile.user} />}
```

هما نموذجان منفصلان. «حفظ» في الأعلى لا يرسل كلمة المرور، والعكس صحيح.

و`PasswordSection` يعرض زرًا فقط. الحقول component آخر، `PasswordForm`، يظهر بعد الضغط ويختفي بعد النجاح أو «إلغاء». وعندما يختفي component، ينسى React كل ما فيه. فلا نحتاج كودًا يمسح كلمات المرور من الحقول. والنسخة التي يحفظها الطلب تُنسى بسبب `gcTime: 0`، كما في التسجيل.

**أين يظهر كل خطأ؟**

```tsx
        onError: (error) => {
          // The user stays signed in: only UNAUTHENTICATED ends the session.
          if (isWrongPassword(error)) {
            setError('currentPassword', { type: 'INVALID_CREDENTIALS' }, { shouldFocus: true });
          }
          const rule = fieldRuleOf(error, 'password');
          if (rule !== undefined) setError('password', { type: rule }, { shouldFocus: true });
        },
```

- الكلمة الحالية خاطئة: الخطأ تحتها، والجديدة تبقى مكتوبة. الرمز `INVALID_CREDENTIALS` هو نفسه في صفحة الدخول، لكن النص هنا آخر: «كلمة المرور الحالية غير صحيحة». لا يوجد إيميل في هذا النموذج لنذكره.
- الكلمة الجديدة مرفوضة: الخطأ تحتها، بالقاعدة التي كسرتها.
- أي خطأ آخر: صندوق أحمر فوق الأزرار.

وثلاثة تفاصيل صغيرة:

```tsx
      <input type="text" autoComplete="username" value={user.email} readOnly hidden />
```

- هذا الحقل المخفي ليس للناس. به يعرف **مدير كلمات المرور** في المتصفح أي حساب يحدّث.
- أثناء الإرسال لا يعمل «إلغاء». لو أغلق الحقول، لما عرف المستخدم هل تغيّرت كلمته.
- رسالة النجاح داخل عنصر له `role="status"`، موجود في الصفحة دائمًا ولو كان فارغًا. قارئ الشاشة يقرأ التغيير داخل عنصر يعرفه من قبل، وقد لا يقرأ عنصرًا ظهر للتو.

---

## 5. ماذا يحدث عند الفشل؟

| ماذا حدث | الجواب | ماذا يرى المستخدم؟ |
|---|---|---|
| الكلمة الجديدة قصيرة أو شائعة أو هي الحالية | `VALIDATION` | خطأ تحت الجديدة. لا تُستهلك محاولة |
| الكلمة الحالية خاطئة | `INVALID_CREDENTIALS` | خطأ تحت الحالية، ويبقى داخل الموقع |
| حساب بلا كلمة مرور | `INVALID_CREDENTIALS` | الشيء نفسه. أول كلمة مرور له تأتي من إعادة التعيين |
| وصل إلى حد | `TOO_MANY_ATTEMPTS` | كم ينتظر |
| خرج في tab آخر في اللحظة نفسها | `UNAUTHENTICATED` | صفحة الدخول، والكلمة لم تتغير |
| دخل شخص آخر من هذا المتصفح | `USER_CHANGED` | ملف ذلك الشخص مع رسالة |
| فشل إيميل «كلمة مرور جديدة» | النجاح | النجاح، بعد انتظار أطول |

### مثال: ضاع الجواب في الطريق

حُفظ كل شيء، لكن الاتصال انقطع قبل وصول الجواب. الصفحة لا تعرف ذلك، فتقول «حدث خطأ».

| اللحظة | ما حدث |
|---|---|
| 1 | المتصفح ما زال يحمل الـ token القديم. الجديد ضاع مع الجواب |
| 2 | سارة تضغط الزر مرة ثانية خلال الدقيقة: `INVALID_CREDENTIALS`، لأن «الحالية» التي كتبتها صارت القديمة |
| 3 | بعد دقيقة ينتهي الـ token القديم، فتخرج إلى صفحة الدخول |
| 4 | تدخل بكلمتها الجديدة، ومعها رمز، لأن token الجهاز ضاع أيضًا |

لم تخسر حسابها، ولا يبقى شيء في الوسط. وصفحة الدليل تشرح لها هذه الحالة.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `password-change.test.ts` | كل خطأ، والحدّان، وكل ما يُغلق، والدقيقة، والطلبات المتزامنة، وسرية كلمات المرور |
| `password-section.test.tsx` | القسم باللغتين، وكل خطأ تحت حقله، ومنع الضغط مرتين، وشخص آخر في tab آخر |
| `e2e/password-change.spec.ts` | متصفحان حقيقيان: اثنان من الـ tabs يبقيان، والمتصفح الآخر يخرج |

### اختبار واحد بالتفصيل

نريد أن نثبت القسم 4.4: الـ token القديم يعيش دقيقة بالضبط.

```ts
      const oldToken = browser.cookie('loopline_session');
      // Another tab that sent its request before the answer came back.
      const lateTab = new Browser(world.app);
      lateTab.cookies.set('loopline_session', oldToken);
```

`lateTab` تلعب دور tab ما زالت معه الـ cookie القديمة، وهي أيضًا دور النسخة المسروقة. الخادم لا يفرّق بينهما. ثم تتغير الكلمة، ونحرّك الساعة:

```ts
      expect(await meStatus(lateTab)).toBe(200);
      world.advance(REPLACED_SESSION_VALID_MS - 1);
      expect(await meStatus(lateTab)).toBe(200);
      world.advance(1);
      expect(await meStatus(lateTab)).toBe(401);
      expect(await meStatus(browser)).toBe(200);
```

- `meStatus` تسأل «من أنا؟» وتعيد رقم الجواب.
- `world.advance` تقدّم ساعة الاختبار، فلا ننتظر دقيقة حقيقية.
- قبل النهاية بميلي ثانية واحدة يعمل القديم، وعند النهاية لا يعمل. والمتصفح نفسه يبقى داخل الموقع بالـ token الجديد.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع، وكلها في الـ terminal نفسه. تحتاج الخدمات، والموقع في terminal منفصل:

```sh
docker compose up -d
npm run dev
```

معنى خيارات `curl`، وطريقة إرسال SQL إلى `psql`، في القسم 7 من [`verification-code.md`](verification-code.md).

**التجهيز: حساب ومتصفحان.**

> **هذه الأوامر تغيّر البيانات:** تنشئ حسابًا في قاعدة بيانات التطوير، ورسالتين في Mailpit. التراجع في آخر التجربة 3.

المتصفح الأول، `here`، يسجّل الحساب:

```sh
curl -s -w '\n' -c /tmp/loopline-here.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","email":"learn-change@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
```

خذ الرمز من `http://localhost:8025`، وضعه مكان `123456`:

```sh
curl -s -w '\n' -b /tmp/loopline-here.txt -c /tmp/loopline-here.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"123456"}' http://127.0.0.1:3000/api/auth/sign-up/verify
```

والمتصفح الثاني، `there`، يدخل من جهاز جديد:

```sh
curl -s -w '\n' -c /tmp/loopline-there.txt -H 'Content-Type: application/json' \
  -d '{"email":"learn-change@example.com","password":"camel under the moon"}' \
  http://127.0.0.1:3000/api/auth/sign-in
```

له رمز آخر في Mailpit. ضعه مكان `123456`:

```sh
curl -s -w '\n' -b /tmp/loopline-there.txt -c /tmp/loopline-there.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"123456"}' http://127.0.0.1:3000/api/auth/sign-in/verify
```

وهذه دالة قصيرة تغيّر كلمة المرور من `here`، لأننا سنكررها. نعطيها الكلمة الحالية ثم الجديدة:

```sh
change() {
  curl -s -w '\n' -b /tmp/loopline-here.txt -c /tmp/loopline-here.txt \
    -H 'Content-Type: application/json' \
    -d "{\"currentPassword\":\"$1\",\"password\":\"$2\"}" \
    http://127.0.0.1:3000/api/auth/password
}
```

### التجربة 1: ترتيب الفحوص

الكلمة الحالية خاطئة في الطلبات الثلاثة. لا يتغير شيء في قاعدة البيانات:

```sh
change 'wrong one' 'short'
change 'wrong one' 'wrong one'
change 'wrong one' 'a river behind the hill'
```

**ماذا ترى؟** `VALIDATION` مع `too_small`، ثم `VALIDATION` مع `same_as_current`، ثم `INVALID_CREDENTIALS`. الخطأ الأول والثاني عن الكلمة الجديدة، ولم يقل الخادم شيئًا عن الحالية.

### التجربة 2: ثلاثة tokens بعد التغيير

> **هذا الأمر يغيّر البيانات:** يغيّر كلمة المرور، ويغلق جلسة `there`، ويضيف جلسة وجهازًا وصف إيميل، ورسالة في Mailpit.

ننسخ الـ cookies أولًا، كأن أحدًا سرقها. ثم نغيّر الكلمة، ونسأل «من أنا؟» من الثلاثة:

```sh
cp /tmp/loopline-here.txt /tmp/loopline-copy.txt
change 'camel under the moon' 'a river behind the hill'
for name in here copy there; do
  curl -s -o /dev/null -w "$name %{http_code}\n" -b "/tmp/loopline-$name.txt" \
    http://127.0.0.1:3000/api/auth/me
done
```

ومباشرة بعدها، هذا الأمر يعرض الجلسات، وهو يقرأ فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select s.revoked_at is not null as closed, date_trunc('second', s.expires_at - now()) as time_left
from sessions s join users u on u.id = s.user_id
where u.email = 'learn-change@example.com'
order by s.created_at;
SQL
```

انتظر دقيقة، ثم اسأل من النسخة مرة ثانية:

```sh
sleep 60
curl -s -w '\n' -b /tmp/loopline-copy.txt http://127.0.0.1:3000/api/auth/me
```

**ماذا ترى؟**

- `here 200` و`copy 200` و`there 401`.
- ثلاث جلسات. الأولى مفتوحة وبقي لها أقل من دقيقة: هي القديمة. والثانية مغلقة: `there`. والثالثة مفتوحة وبقي لها نحو 30 يومًا: الجديدة.
- بعد الدقيقة تأخذ النسخة `UNAUTHENTICATED`.

### التجربة 3: صل إلى الحد

لا يتغير شيء في قاعدة البيانات، لأن العدّ في ذاكرة الخادم:

```sh
for n in 1 2 3 4 5 6 7 8 9 10; do change 'wrong one' 'lantern beside the river'; done
change 'a river behind the hill' 'lantern beside the river'
```

ثم ادخل بالكلمة نفسها من صفحة الدخول:

> **هذا الأمر يغيّر البيانات:** يضيف جلسة، ويغلق الجلسة التي كانت في `here`.

```sh
curl -s -w '\n' -b /tmp/loopline-here.txt -c /tmp/loopline-here.txt \
  -H 'Content-Type: application/json' \
  -d '{"email":"learn-change@example.com","password":"a river behind the hill"}' \
  http://127.0.0.1:3000/api/auth/sign-in
```

**ماذا ترى؟**

- `INVALID_CREDENTIALS`، ثم `TOO_MANY_ATTEMPTS`. إذا لم تمر ساعة على التجربة 1، يأتي الحد عند المحاولة العاشرة هنا، لأن واحدة من طلباتها الثلاثة عُدّت: الأخيرة فقط.
- الأمر الأخير في السطر الثاني كلمته الحالية **صحيحة**، ويُرفض أيضًا.
- الدخول ينجح: `signed_in`. الحدّان منفصلان.

**كيف تتراجع؟** أوقف `npm run dev` وشغّله من جديد، فتبدأ العدّادات من الصفر. وهذا الأمر يحذف بيانات إيميل التجربة فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
begin;
create temp table learned on commit drop as
  select id from users where email = 'learn-change@example.com';
delete from sessions where user_id in (select id from learned);
delete from trusted_devices where user_id in (select id from learned);
delete from sign_in_attempts where user_id in (select id from learned);
delete from verification_codes where user_id in (select id from learned)
  or sign_up_attempt_id in
  (select id from sign_up_attempts where email = 'learn-change@example.com');
delete from emails where to_email = 'learn-change@example.com';
delete from sign_up_attempts where email = 'learn-change@example.com';
delete from users where id in (select id from learned);
commit;
SQL
rm -f /tmp/loopline-here.txt /tmp/loopline-there.txt /tmp/loopline-copy.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit.

### التجربة 4: احذف الدقيقة وشاهد الاختبارات تكشفك

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/accounts/session-service.ts
```

> **هذا الأمر يغيّر ملف كود:** يجعل الـ token القديم ينتهي فورًا.

```sh
sed -i 's/REPLACED_SESSION_VALID_MS = 60_000/REPLACED_SESSION_VALID_MS = 0/' \
  server/src/modules/accounts/session-service.ts
npx vitest run --project server server/src/modules/accounts/password-change.test.ts
```

**ماذا ترى؟** ثلاثة اختبارات تفشل، كلها في الجزء `this browser`:

- `gets a new session token, and the old one ends after a minute`
- `already works with the new session while the email is on its way`، وفيه `401` بدل `200`: هذا هو الـ tab الآخر وهو يخرج أثناء انتظار الإيميل.
- `a second request with the old token does not sign out, and changes nothing`

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/accounts/session-service.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. كتبتَ كلمة حالية خاطئة وكلمة جديدة قصيرة. أي خطأ يعود؟ وهل خسرتَ محاولة؟
2. لماذا نعدّ الكلمات الخاطئة حسب المستخدم، لا حسب الجلسة؟
3. لماذا يأخذ هذا المتصفح token جديدًا، مع أنه يبقى داخل الموقع؟
4. لماذا يعيش الـ token القديم دقيقة؟ وما ثمن ذلك؟
5. إعادة التعيين ترسل رسالة إلى الـ tabs الأخرى، وتغيير الكلمة لا يرسل. لماذا؟

<br>
<br>

---

## الإجابات

1. `VALIDATION` عن الكلمة الجديدة، لأنها تُفحص أولًا. ولم تخسر محاولة، لأن الخادم لم يصل إلى الكلمة الحالية.
2. لأن من يجلس أمام حساب مفتوح قد تكون له أكثر من جلسة، فيبدأ من الصفر في كل واحدة. الحساب نفسه لا يستطيع أن يغيّره.
3. لأن نسخة من الـ cookie تحمل الـ token نفسه. الجديد يصل إلى هذا المتصفح وحده، فتتوقف النسخة.
4. الـ cookie الجديدة تصل مع الجواب، والجواب ينتظر الإيميل حتى 9 ثوانٍ. خلالها ترسل الـ tabs الأخرى القديم، ولو كان ميتًا لخرجت. الثمن: نسخة مسروقة من هذا المتصفح تعمل دقيقة أخرى.
5. في إعادة التعيين قد يصبح المستخدم شخصًا آخر، فيجب أن تختفي بيانات الأول. هنا المستخدم هو نفسه، والـ cookie الجديدة مشتركة بين كل الـ tabs.
