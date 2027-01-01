# كيف يسجّل شخص جديد في Loopline؟

> شرح تعليمي للتسجيل والجلسة والحدود (المهمة 10). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-30. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

**قبله:** ملفان لا نعيد ما فيهما هنا:

- [`email.md`](email.md): `async` و`await`، والـ transaction، وإرسال الرسالة.
- [`verification-code.md`](verification-code.md): إنشاء الرمز، والـ hash، والتحقق، وقفل الصفوف.

---

## 1. ماذا تفعل الميزة؟

شخص جديد يكتب اسمه وإيميله وكلمة مرور. ثم يكتب الرمز الذي وصله. بعدها يصبح له حساب، ويكون داخل الموقع.

الميزة مسؤولة عن:

- حفظ ما كتبه في **محاولة تسجيل**، لا في حساب.
- تحويل كلمة المرور إلى بصمة، فلا نعرفها نحن أيضًا.
- إنشاء الحساب بعد الرمز الصحيح فقط.
- إبقاء المستخدم داخل الموقع 30 يومًا، بـ **جلسة**.
- منع ثلاثة أشياء: موقع آخر يتصرف باسم المستخدم، ومعرفة من عنده حساب، والإغراق بالطلبات.

**عناوين الـ API:**

| العنوان | عمله |
|---|---|
| `POST /api/auth/sign-up` | يستقبل النموذج ويرسل الرمز |
| `GET /api/auth/sign-up` | يعيد الإيميل، والثواني الباقية، وهل فشل آخر إيميل، لتبقى صفحة الرمز صحيحة بعد تحديثها |
| `POST /api/auth/sign-up/verify` | يستقبل الرمز وينشئ الحساب |
| `POST /api/auth/sign-up/resend` | يرسل رمزًا جديدًا |
| `GET /api/auth/me` | يعيد المستخدم الحالي |

> **الوضع الآن:** الميزة تعمل من المتصفح: صفحة التسجيل `/sign-up`، ثم صفحة الرمز `/sign-up/code`. وتستطيع تجربة الرحلة كلها من الـ terminal، كما في القسم 7.

---

## 2. الرحلة من النموذج إلى مستخدم

أربعة مصطلحات نحتاجها:

- **Cookie:** نص صغير يحفظه المتصفح لموقعنا، ويرسله وحده مع كل طلب إلى موقعنا.
- **Token:** نص عشوائي طويل يعمل كمفتاح. من يحمله يُعامَل كصاحبه.
- **محاولة تسجيل (sign-up attempt):** نموذج مملوء ينتظر الرمز. صالح ساعة واحدة.
- **جلسة (session):** صف في قاعدة البيانات يقول إن هذا المتصفح دخل بحساب فلان.

```mermaid
sequenceDiagram
    participant B as المتصفح
    participant S as الخادم
    participant D as قاعدة البيانات
    B->>S: الاسم والإيميل وكلمة المرور
    S->>S: فحص المصدر والحدود والشكل
    S->>S: بصمة كلمة المرور
    S->>D: محاولة تسجيل + بصمة الرمز
    S-->>B: cookie المحاولة + الثواني الباقية
    Note over B: الرمز يصل في إيميل
    B->>S: الرمز + cookie المحاولة
    S->>D: مستخدم + جلسة + جهاز معروف
    S-->>B: cookie الجلسة + cookie الجهاز
    B->>S: من أنا؟ + cookie الجلسة
    S-->>B: بيانات المستخدم
```

الخطوات بالكلمات:

1. يرسل المتصفح النموذج.
2. يتأكد الخادم أن الطلب من موقعنا، وأن الحدود لم تُتجاوز، وأن البيانات صحيحة.
3. يحسب بصمة كلمة المرور، ويحفظ محاولة تسجيل. **لا يوجد مستخدم بعد.**
4. يعطي المتصفح cookie فيها token المحاولة، ويرسل الرمز بالإيميل.
5. يرسل المتصفح الرمز. إذا كان صحيحًا، ينشئ الخادم المستخدم والجلسة معًا.
6. من الآن يحمل المتصفح cookie الجلسة، فيعرفه الخادم في كل طلب.

**لماذا لا ننشئ المستخدم من البداية؟** تخيل أن شخصًا سجّل بإيميلك وكلمة مرور من عنده. إذا أنشأنا الحساب فورًا، ثم أكدتَ أنت الإيميل، يصبح لك حساب يعرف غيرك كلمة مروره. مع المحاولات، لكل شخص محاولته وكلمة مروره ورمزه، والرمز يعمل مع محاولته وحدها (القرار 139).

---

## 3. الملفات

معظمها في المجلد `server/src/modules/accounts/`:

| الملف | عمله |
|---|---|
| `auth-routes.ts` | عناوين الـ API: يقرأ الطلب، ويكتب الـ cookies والجواب |
| `sign-up-service.ts` | خطوات التسجيل بالترتيب |
| `sign-up-repository.ts` | كود قاعدة البيانات للمحاولات والمستخدم الجديد |
| `password-rules.ts` | هل كلمة المرور مقبولة؟ |
| `password-crypto.ts` | بصمة كلمة المرور |
| `token-crypto.ts` | ينشئ الـ token ويحسب بصمته |
| `auth-cookies.ts` | يكتب الـ cookies ويحذفها ويقرؤها |
| `session-service.ts` | ينشئ الجلسة ويجد صاحبها ويغلقها |
| `session-repository.ts` | كود قاعدة البيانات للجلسات والأجهزة |
| `require-user.ts` | يحمي أي عنوان يحتاج إلى مستخدم داخل |
| `limits.ts` | أرقام الحدود كلها |

وملفات خارج المجلد:

| الملف | عمله |
|---|---|
| `server/src/middleware/same-origin.ts` | يرفض الطلبات القادمة من موقع آخر |
| `server/src/middleware/ip-limit.ts` | يعدّ الطلبات من كل عنوان IP |
| `shared/src/accounts.ts` | شكل البيانات المقبول، والواجهة تستخدمه أيضًا |
| `shared/src/passwords.ts` | طول كلمة المرور |

**Middleware** دالة تعمل قبل الوصول إلى الكود الأساسي للعنوان. تستطيع أن تمرر الطلب، أو ترفضه.

---

## 4. الكود بترتيب التشغيل

### 4.1 أول باب: هل الطلب من موقعنا؟

**المشكلة اسمها CSRF.** أنت داخل Loopline، ثم فتحت موقعًا سيئًا. صفحته تجعل متصفحك يرسل طلبًا إلى Loopline. المتصفح قد يضيف الـ cookies وحده، فيظن الخادم أنك أنت من طلب.

الحل في `same-origin.ts`، ويعمل قبل قراءة البيانات:

```ts
function comesFromOurSite(req: Request): boolean {
  // The browser writes both headers itself; the code of a page cannot change them.
  const fetchSite = req.get('Sec-Fetch-Site');
  if (fetchSite !== undefined) return fetchSite === 'same-origin';

  // Older browsers. Host is the address that the browser itself used, so the two are the same
  // for a page of ours. That only holds while every proxy in front of us passes Host on.
  const origin = req.get('Origin');
  if (origin !== undefined) {
    return URL.canParse(origin) && new URL(origin).host === req.get('Host');
  }

  // Not a modern browser but a tool such as curl, which carries nobody's cookies by accident.
  return true;
}
```

**Header** سطر معلومات يُرسل مع الطلب، غير البيانات نفسها.

- `Sec-Fetch-Site` يكتبه المتصفح بنفسه، ويقول من أين جاء الطلب. نقبل `same-origin` فقط، أي من موقعنا تمامًا.
- المتصفحات القديمة لا ترسله. عندها نقارن `Origin`، وهو عنوان الصفحة التي أرسلت، مع `Host`، وهو العنوان الذي وصل إليه الطلب.
- إذا غاب الاثنان، فالطلب من أداة مثل curl. الأداة لا تحمل cookies شخص آخر، فلا خطر.

ثم يُستخدم الفحص:

```ts
export const requireSameOrigin: RequestHandler = (req, _res, next) => {
  if (!READ_ONLY_METHODS.has(req.method) && !comesFromOurSite(req)) {
    throw new AppError('FORBIDDEN');
  }
  next();
};
```

- `next()` تعني: مرّر الطلب إلى الخطوة التالية.
- الطلبات التي تقرأ فقط، مثل GET، تمر دون فحص. لذلك عندنا قاعدة: **طلب GET لا يغيّر بيانات أبدًا.**

### 4.2 عنوان التسجيل: `auth-routes.ts`

```ts
  router.post('/sign-up', limitSignUps, async (req, res) => {
    const { token, send } = await signUp.startSignUp(parseBody(signUpRequestSchema, req.body));
    // Before sending: after EMAIL_FAILED the browser needs the cookie to try again.
    cookies.set(res, 'loopline_sign_up', token);
    res.json((await send()) satisfies CodeSentResponse);
  });
```

- `limitSignUps` middleware يعدّ الطلبات. شرحه في القسم 4.9.
- `parseBody` تفحص شكل البيانات، وترمي `VALIDATION` إذا كان فيها خطأ.
- `startSignUp` تحفظ المحاولة، وتعيد شيئين: الـ token، ودالة `send` ترسل الإيميل.
- نكتب الـ cookie **قبل** الإرسال. إذا فشل الإيميل، يبقى المتصفح قادرًا على طلب إعادة المحاولة.
- `satisfies` تجعل TypeScript يتأكد أن الجواب بالشكل المتفق عليه في `shared`.

وشكل البيانات مكتوب بمكتبة **Zod** في `shared/src/accounts.ts`:

```ts
export const signUpRequestSchema = z.object({
  name: personNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
  locale: emailLocaleSchema,
});
```

كل حقل له قواعده. وعند الخطأ يعيد الخادم اسم الحقل والقاعدة، مثل `email` و`invalid_format`، ولا يعيد ما كتبه المستخدم.

### 4.3 هل كلمة المرور مقبولة؟

قاعدة الطول في `shared/src/passwords.ts`. و`newPasswordSchema` هي القاعدة نفسها، مع وصف لتوثيق الـ API:

```ts
export const passwordSchema = z
  .string()
  .normalize('NFKC')
  .min(PASSWORD_MIN_LENGTH)
  .max(PASSWORD_MAX_LENGTH);
```

- الطول من 8 إلى 128، وأي محارف مسموحة.
- `normalize('NFKC')` توحّد شكل النص أولًا. الحرف «أ» قد يصل كمحرف واحد، أو كألف ثم همزة، حسب لوحة المفاتيح. الشكل على الشاشة واحد، لكن البصمة ستختلف. بعد التوحيد يصبحان النص نفسه.

ثم نرفض الكلمات الشائعة في `password-rules.ts`:

```ts
  // The list is in lower case, so 'PassWord' counts as 'password'.
  if (COMMON_PASSWORDS.has(result.data.toLowerCase())) {
    throw new AppError('VALIDATION', { fields: [{ path: 'password', rule: 'too_common' }] });
  }
```

- `COMMON_PASSWORDS` فيها نحو 38 ألف كلمة شائعة، تُقرأ من ملف مرة واحدة عند تشغيل الخادم.
- هي من النوع `Set`، أي مجموعة، والبحث فيها سريع مهما كبرت.
- القائمة في الخادم فقط. لا نرسل 38 ألف كلمة إلى المتصفح.

### 4.4 بصمة كلمة المرور: `password-crypto.ts`

```ts
const OPTIONS: Options = {
  /** In KiB, so 19 MiB. */
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};
```

```ts
/** Slow on purpose, and not on the main thread. The result also holds the salt and the options. */
export function hashPassword(password: string): Promise<string> {
  return hash(oneForm(password), OPTIONS);
}
```

نستخدم طريقة اسمها **Argon2id**. هي بصمة مصممة لكلمات المرور:

- **بطيئة عن قصد.** كل حساب يحتاج 19 ميغابايت من الذاكرة ومرّتين على البيانات. مستخدم واحد لا يلاحظ ذلك. لكن من سرق الجدول ويجرب ملايين الكلمات يحتاج وقتًا طويلًا جدًا.
- **فيها salt.** هو نص عشوائي جديد يدخل في كل بصمة. شخصان لهما كلمة المرور نفسها تظهر لهما بصمتان مختلفتان.
- الـ salt والإعدادات محفوظة داخل البصمة نفسها، فنستطيع التحقق لاحقًا.
- `oneForm` توحّد النص كما في القسم 4.3.

### 4.5 الـ token وبصمته: `token-crypto.ts`

```ts
/** A secret for a cookie: 32 random bytes, written with characters that a cookie allows. */
export function createToken(): string {
  return randomBytes(32).toString('base64url');
}
```

```ts
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
```

- المتصفح يحمل الـ token، وقاعدة البيانات تحفظ بصمته فقط. من يسرق الجدول لا يستطيع أن يدخل بأي جلسة.
- `base64url` طريقة لكتابة الـ bytes بأحرف وأرقام و`-` و`_`، فتصلح داخل cookie.

عندنا الآن ثلاث طرق للبصمة، ولكل واحدة سبب:

| السر | الطريقة | السبب |
|---|---|---|
| رمز من 6 أرقام | HMAC بمفتاح سري | الاحتمالات مليون فقط، فالتجربة سهلة دون المفتاح |
| كلمة مرور | Argon2id | يختارها إنسان، فيمكن تخمينها، ونجعل كل تخمين بطيئًا |
| token من 32 byte | SHA-256 عادية | عشوائي وطويل جدًا، فلا ينفع التخمين أصلًا |

### 4.6 حفظ المحاولة: `startSignUp`

```ts
    startSignUp: async ({ name, email, password, locale }) => {
      checkNewPassword(password);
      const passwordHash = await hashPassword(password);
      const token = createToken();

      const prepared = await db.transaction(async (tx) => {
        const now = clock();
        await deleteOldAttempts(tx, new Date(now.getTime() - DELETE_AFTER_MS));
        const attempt = await insertAttempt(tx, {
          tokenHash: hashToken(token),
          email,
          name,
          passwordHash,
          locale,
          expiresAt: new Date(now.getTime() + ATTEMPT_VALID_MS),
          createdAt: now,
        });
        return verificationCodes.prepareCode(tx, {
          purpose: 'sign_up',
          signUpAttemptId: attempt.id,
        });
      });

      return { token, send: () => verificationCodes.sendPreparedCode(prepared) };
    },
```

- نحسب بصمة كلمة المرور **قبل** فتح الـ transaction، لأنها بطيئة، ولا نريد transaction مفتوحة دون حاجة.
- `deleteOldAttempts` تنظف: تحذف المحاولات التي انتهت قبل أكثر من يوم، مع رموزها وإيميلاتها. هكذا لا نحتفظ بإيميل شخص لم يكمل التسجيل.
- `insertAttempt` تحفظ المحاولة، وفيها بصمتان: للـ token ولكلمة المرور.
- `prepareCode` تجهّز الرمز في الـ transaction نفسها.
- `send` دالة لم تعمل بعد. يشغّلها الـ route بعد كتابة الـ cookie.

### 4.7 الحسابات المخفية

ماذا لو كان الإيميل مسجلًا من قبل؟ لو أجبنا «هذا الإيميل مسجّل»، يستطيع أي شخص أن يكتب إيميلات ويعرف من عنده حساب.

لذلك الجواب واحد دائمًا. الفرق في الرسالة فقط، في الدالة `writeMessage` من `verification-code-service.ts`:

```ts
    const account =
      purpose === 'new_device' ? undefined : await findAccountByEmail(tx, recipient.email);
    // ...
    if (account !== undefined) {
      return {
        to: account.email,
        template: 'account_exists',
        content: renderAccountExistsEmail({ locale: account.locale }),
      };
    }
```

- لا نبحث عن حساب عند الدخول من جهاز جديد، لأن المستخدم معروف. والجزء الناقص مكان `// ...` يخص إعادة تعيين كلمة المرور، وشرحه في [`password-reset.md`](password-reset.md).
- إذا وُجد حساب، تصل إلى صاحبه رسالة «لديك حساب بالفعل»، بلغته هو.
- الرمز يُنشأ وتُحفظ بصمته كالعادة، لكنه **لا يُرسل إلى أحد**.
- المتصفح يرى الجواب نفسه، والـ cookie نفسها، والأخطاء نفسها عند رمز خاطئ.
- وحتى العمل واحد: بصمة كلمة مرور واحدة وإيميل واحد. لو كان أحد الطريقين أسرع بوضوح، لكشف الوقتُ السر.

صاحب البريد وحده يعرف الفرق.

### 4.8 من الرمز الصحيح إلى الجلسة

الدالة `confirmSignUp` تعطي `verifyCode` ما يجب فعله عند النجاح:

```ts
        async (tx) => {
          const user = await insertConfirmedUser(tx, attempt, clock());
          if (user === undefined) return undefined;
          return {
            user,
            sessionToken: await sessions.createSession(tx, user.id, oldSessionToken),
            deviceToken: await sessions.trustDevice(tx, user.id),
          };
        },
```

- ثلاثة صفوف جديدة: المستخدم، والجلسة، والجهاز المعروف. كلها في transaction واحدة مع استخدام الرمز، فتنجح كلها أو تُلغى كلها.
- `oldSessionToken` هو token الجلسة التي كانت في هذا المتصفح، إن وُجدت. الـ cookie الجديدة ستحل محلها، فلا يستطيع أحد الخروج منها بعد ذلك. لذلك تُلغى هنا، ولا تُمس الجلسات في المتصفحات الأخرى.
- **الجهاز المعروف** يفيد عند الدخول: هذا المتصفح لا يحتاج رمزًا. الشرح في [`sign-in.md`](sign-in.md).

وإنشاء المستخدم في `sign-up-repository.ts`:

```ts
  const [user] = await tx
    .insert(users)
    .values({ email, name, passwordHash, locale, emailVerifiedAt: now })
    .onConflictDoNothing()
    .returning({ ...getTableColumns(users), ...signedInUser });
  return user;
```

**ماذا لو أكّد شخصان الإيميل نفسه في اللحظة نفسها؟** في جدول `users` يوجد **unique index** على الإيميل. هو قاعدة في قاعدة البيانات تمنع تكراره، دون اعتبار الأحرف الكبيرة والصغيرة.

- الأول ينجح.
- الثاني ينتظر الأول، ثم لا يضيف شيئًا بسبب `onConflictDoNothing`، فتعود `undefined`.
- الثاني يأخذ `CODE_EXPIRED`، ولا نقول له إن الحساب موجود.

ثم يكتب الـ route الـ cookies:

```ts
    setSignedIn(req, res, tokens);
    cookies.clear(res, 'loopline_sign_up');
    res.json(userResponse(user));
```

والدالة `setSignedIn` في الملف نفسه، ويستخدمها الدخول أيضًا:

```ts
    cookies.set(res, 'loopline_session', tokens.sessionToken);
    const device = deviceCookieValue(tokens.deviceToken, readDeviceTokens(req));
    cookies.set(res, 'loopline_device', device);
```

| الـ cookie | المدة | معناها |
|---|---|---|
| `loopline_sign_up` | ساعة | محاولة تسجيل مفتوحة. تُحذف بعد النجاح |
| `loopline_session` | 30 يومًا | هذا المتصفح داخل الموقع |
| `loopline_device` | سنة | هذا المتصفح معروف |

قد يستخدم أكثر من شخص متصفحًا واحدًا. لذلك تحمل `loopline_device` حتى 5 tokens، واحدًا لكل شخص، وبينها نقطة. `readDeviceTokens` تقرأ الموجود، و`deviceCookieValue` تضع الجديد أولًا، وتُخرج الأقدم إذا زاد العدد عن 5.

وكلها بالإعدادات نفسها، من `auth-cookies.ts`:

```ts
  const options: CookieOptions = { httpOnly: true, sameSite: 'lax', secure, path: '/' };
```

- `httpOnly`: كود JavaScript في الصفحة لا يستطيع قراءتها. إذا دخل كود ضار إلى الصفحة، لا يسرق الـ token.
- `sameSite: 'lax'`: المتصفح لا يرسلها مع طلب POST قادم من موقع آخر. هذه حماية أولى من CSRF، والفحص في القسم 4.1 حماية ثانية أدق.
- `secure`: تُرسل عبر HTTPS فقط. في التطوير هي `false`، لأن جهازك لا يستخدم HTTPS.
- `path: '/'`: تعمل في كل عناوين الموقع.

### من يحمل الجلسة؟ `requireUser`

كل عنوان يحتاج إلى مستخدم داخل نضع قبله هذا الـ middleware:

```ts
  return async (req, _res, next) => {
    const token = readAuthCookie(req, 'loopline_session');
    if (token === undefined) throw new AppError('UNAUTHENTICATED');
    const user = await sessions.requireSessionUser(token);
    const openedFor = req.get(USER_ID_HEADER);
    if (openedFor !== undefined && openedFor !== user.id) throw new AppError('USER_CHANGED');
    req.user = user;
    next();
  };
```

- نقرأ الـ token من الـ cookie. إذا لم يوجد، نرمي `UNAUTHENTICATED`، أي «ادخل أولًا».
- `requireSessionUser` تحسب بصمة الـ token، وتبحث عن جلسة لها هذه البصمة.
- `openedFor` هو الشخص الذي فُتحت له الصفحة، إذا أرسلته الصفحة. وإذا دخل شخص آخر من tab آخر بعدها، نرمي `USER_CHANGED`، فلا يُحفظ نموذج الأول في حساب الثاني (القرار 147). هذا فحص ضد الخطأ فقط: الجلسة وحدها تحدد من المستخدم.
- نضع المستخدم في `req.user`، فيجده الكود التالي جاهزًا.

والبحث يقبل الجلسة بثلاثة شروط:

```ts
      and(
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, now),
        isNull(sessions.revokedAt),
      ),
```

البصمة مطابقة، والجلسة لم تنتهِ، ولم تُلغَ. الإلغاء `revoked_at` يكتبه تسجيل الخروج، وشرحه في [`sign-out.md`](sign-out.md)، وتكتبه أيضًا كل جلسة جديدة في المتصفح نفسه، كما رأينا في القسم 4.8. وإعادة تعيين كلمة المرور تكتبه في كل جلسات المستخدم، كما في [`password-reset.md`](password-reset.md). وتغييرها من داخل الموقع يكتبه في جلسات المتصفحات الأخرى، كما في [`change-password.md`](change-password.md).

**لماذا نحفظ الجلسة في قاعدة البيانات؟** لأننا نستطيع إلغاءها من الخادم في أي لحظة، ولا ننتظر حتى تنتهي.

### 4.9 الحدود: `limits.ts`

```ts
export const LIMITS: Limits = {
  wrongTriesPerCode: 5,
  // sign-up-service.ts and password-reset-service.ts delete old emails. No window here may be
  // longer than they keep them: a day.
  codeEmailsPerAddress: [
    { max: 5, windowMs: HOUR_MS },
    { max: 10, windowMs: 24 * HOUR_MS },
  ],
  signUpsPerIp: { max: 20, windowMs: HOUR_MS },
  passwordResetsPerIp: { max: 20, windowMs: HOUR_MS },
  resendsPerIp: { max: 20, windowMs: HOUR_MS },
  failedCodeChecksPerIp: { max: 30, windowMs: HOUR_MS },
  // Lower than the next one, so one address alone cannot block somebody's account.
  wrongPasswordsPerIp: { max: 20, windowMs: HOUR_MS },
  wrongPasswordsPerEmail: { max: 30, windowMs: 15 * MINUTE_MS },
  wrongPasswordsPerKnownDevice: { max: 30, windowMs: 15 * MINUTE_MS },
  wrongCurrentPasswordsPerUser: { max: 10, windowMs: HOUR_MS },
};
```

الحدود الثلاثة التي تبدأ بـ `wrongPasswords` لصفحة الدخول، وشرحها في [`sign-in.md`](sign-in.md). والحد الأخير لتغيير كلمة المرور من داخل الموقع، وشرحه في [`change-password.md`](change-password.md)، ومعه يُحسب `wrongPasswordsPerIp` أيضًا. و`passwordResetsPerIp` لإعادة تعيين كلمة المرور، كما في [`password-reset.md`](password-reset.md). هنا نشرح حدود التسجيل.

**عنوان IP** هو عنوان الجهاز أو الشبكة على الإنترنت.

| الحد | ماذا يمنع؟ | أين يُحفظ العدد؟ |
|---|---|---|
| 5 إيميلات في الساعة و10 في اليوم لكل عنوان إيميل | إغراق بريد شخص | قاعدة البيانات |
| 20 تسجيلًا في الساعة لكل IP | التسجيل الآلي | ذاكرة الخادم |
| 20 إعادة إرسال في الساعة لكل IP، مع الدخول وإعادة تعيين كلمة المرور | الضغط الآلي على الزر | ذاكرة الخادم |
| 30 رمزًا فاشلًا في الساعة لكل IP، مع الدخول وإعادة تعيين كلمة المرور | تخمين الرموز في محاولات كثيرة | ذاكرة الخادم |

- ما في الذاكرة يبدأ من الصفر إذا أُعيد تشغيل الخادم. حد الإيميل يبقى، لأنه يُحسب من جدول `emails`.
- كل الحدود تعيد الجواب نفسه: `TOO_MANY_ATTEMPTS` بالحالة 429، مع `retryAfterSeconds`. ولا نقول أي حد هو.

وهكذا يُحسب انتظار عنوان الإيميل في `checkAddressLimits`:

```ts
    const waits = rules.map(({ max, windowMs }) => {
      // Newest first, so this is the email that has to leave the window.
      const blocking = times[max - 1];
      return blocking === undefined ? 0 : blocking.getTime() + windowMs - now.getTime();
    });
    const waitMs = Math.max(...waits);
```

- `times` أوقات إيميلات التسجيل السابقة إلى هذا العنوان، الأحدث أولًا. رموز الجهاز الجديد تُعدّ وحدها، ورسائل إعادة تعيين كلمة المرور وحدها.
- لقاعدة «5 في الساعة» ننظر إلى الإيميل الخامس من الأحدث. إذا لم يوجد، فلا انتظار.
- إذا وُجد، ننتظر حتى يمر عليه ساعة. عندها يفرغ مكان واحد.
- نأخذ أطول انتظار من القاعدتين، لأن الاثنتين يجب أن تسمحا.

وإذا وصلت عدة تسجيلات للإيميل نفسه معًا، فلكل منها محاولة مختلفة، وقفل المحاولة لا يكفي. لذلك نقفل العنوان نفسه، في `email-repository.ts`:

```ts
export async function lockAddress(tx: Tx, address: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(lower(${address}), 0))`);
}
```

- `pg_advisory_xact_lock` قفل على **رقم** نختاره، لا على صف. ويُفتح وحده عند نهاية الـ transaction.
- `lower` تجعل الأحرف صغيرة، و`hashtextextended` تحوّل النص إلى رقم. هكذا `Sara@example.com` و`sara@example.com` لهما القفل نفسه.

---

## 5. ماذا يحدث عند الفشل؟

| ماذا حدث | الجواب | ماذا يبقى محفوظًا؟ |
|---|---|---|
| حقل خاطئ أو كلمة مرور شائعة | `VALIDATION` مع اسم الحقل | لا شيء |
| طلب من موقع آخر | `FORBIDDEN` | لا شيء |
| وصل إلى حد | `TOO_MANY_ATTEMPTS` | لا شيء جديد |
| فشل الإيميل | `EMAIL_FAILED` | المحاولة والـ cookie، فتعمل إعادة المحاولة |
| لا cookie للمحاولة، أو مرّت ساعة | `NOT_FOUND` | يبدأ التسجيل من جديد |
| فشلت كتابة الجلسة بعد إنشاء المستخدم | `INTERNAL` | لا مستخدم ولا جلسة، والرمز ما زال صالحًا |
| لا جلسة صالحة | `UNAUTHENTICATED` | لا يتغير شيء |

### مثال: شخص آخر سجّل بإيميلك

| اللحظة | ما حدث |
|---|---|
| 1 | غريب يسجّل بإيميلك وكلمة مروره. رمزه يصل إلى بريدك أنت |
| 2 | أنت تسجّل بإيميلك وكلمة مرورك. رمزك يصل إلى بريدك |
| 3 | تكتب رمزك. يُنشأ الحساب باسمك وكلمة مرورك |
| 4 | رمز الغريب لم يعد ينفع أحدًا. حتى لو كُتب صحيحًا في متصفحه، الجواب `CODE_EXPIRED` |

وإذا كتبتَ رمز الغريب في متصفحك بالخطأ، تأخذ `CODE_INVALID`، لأنه رمز محاولة أخرى.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `sign-up-service.test.ts` | لا مستخدم قبل الرمز، ومحاولتان لإيميل واحد، والتنظيف، والطلبات المتزامنة |
| `auth-routes.test.ts` | الأجوبة والـ cookies، والحسابات المخفية، والجلسة، وأن الأسرار لا تصل إلى السجل |
| `auth-limits.test.ts` | كل رقم من الحدود، وما يبقى بعد إعادة التشغيل |
| `same-origin.test.ts` | من أين نقبل الطلبات |
| `password.test.ts` | طول كلمة المرور، والقائمة، والنص العربي |
| `token-crypto.test.ts` | شكل الـ token وبصمته |

### اختبار واحد بالتفصيل

نريد أن نثبت مثال القسم 5: الحساب يأخذ كلمة مرور المحاولة المؤكدة.

```ts
  it('gives the account the name and password of the confirmed attempt', async () => {
    await inWorld(async ({ service, signUp }) => {
      const mine = await signUp(SARA);
      // Within the 60 seconds: a second sign-up is a new attempt, with its own code.
      const theirs = await signUp(OTHER);

      if (mine.code !== theirs.code) {
        const mixed = service.confirmSignUp({ token: theirs.token, code: mine.code });
        expect(await outcome(mixed)).toEqual({ code: 'CODE_INVALID' });
      }
      const { user } = await service.confirmSignUp(mine);
      expect(user.name).toBe('Sara');
      expect(await passwordMatches(user.passwordHash ?? '', SARA.password)).toBe(true);
      expect(await passwordMatches(user.passwordHash ?? '', OTHER.password)).toBe(false);
    });
  });
```

- `SARA` و`OTHER` نموذجان بالإيميل نفسه، والاسم وكلمة المرور مختلفان.
- `signUp` تسجّل، وتعيد الـ token والرمز من الإيميل المزيف.
- الشرط `if` موجود لأن الرمزين عشوائيان، ومرة كل مليون يكونان متساويين.
- نجرب رمز سارة مع token الآخر: `CODE_INVALID`.
- نؤكد محاولة سارة: الاسم اسمها، وكلمة مرورها تعمل، وكلمة مرور الآخر لا تعمل.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. تحتاج الخدمات، والخادم في terminal منفصل:

```sh
docker compose up -d
npm run dev
```

معنى خيارات `curl`، وطريقة إرسال SQL إلى `psql`، في القسم 7 من [`verification-code.md`](verification-code.md).

هذا الأمر يعدّ صفوف التجربة، وهو يقرأ فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select
  (select count(*) from sign_up_attempts where email = 'learn-user@example.com') as attempts,
  (select count(*) from users where email = 'learn-user@example.com') as users,
  (select count(*) from sessions s join users u on u.id = s.user_id
    where u.email = 'learn-user@example.com') as sessions;
SQL
```

### التجربة 1: الرحلة كاملة

> **هذا الأمر يغيّر البيانات:** يضيف محاولة تسجيل ورمزًا وصف إيميل في قاعدة بيانات التطوير، ورسالة في Mailpit. التراجع في آخر التجربة 3.

```sh
curl -s -c /tmp/loopline-user.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","email":"learn-user@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
```

شغّل أمر العدّ. ترى محاولة واحدة، و**صفر** مستخدمين.

الآن افتح `http://localhost:8025`، وانسخ الرمز من الرسالة، وضعه مكان `123456`:

> **هذا الأمر يغيّر البيانات:** يضيف مستخدمًا وجلسة وجهازًا معروفًا.

```sh
curl -s -b /tmp/loopline-user.txt -c /tmp/loopline-user.txt -H 'Content-Type: application/json' \
  -d '{"code":"123456"}' http://127.0.0.1:3000/api/auth/sign-up/verify
```

ثم اسأل الخادم: من أنا؟

```sh
curl -s -w '\n' -b /tmp/loopline-user.txt http://127.0.0.1:3000/api/auth/me
curl -s -w '\n' http://127.0.0.1:3000/api/auth/me
```

**ماذا ترى؟**

- الأمر الأول، ومعه الـ cookies، يعيد بيانات سارة.
- الأمر الثاني، دون cookies، يعيد `UNAUTHENTICATED`.
- في أمر العدّ: مستخدم واحد، وجلسة واحدة.
- في الملف `/tmp/loopline-user.txt` تجد `loopline_session` و`loopline_device`، ولا تجد `loopline_sign_up`.

### التجربة 2: تظاهر بأنك موقع آخر

هذا الأمر لا يغيّر شيئًا، لأن الخادم يرفضه:

```sh
curl -s -X POST -H 'Sec-Fetch-Site: cross-site' http://127.0.0.1:3000/api/auth/sign-up
```

**ماذا ترى؟** الخطأ `FORBIDDEN`. احذف الـ header من الأمر، فترى `VALIDATION`: مرّ الطلب من الباب الأول، ثم توقف لأن الحقول ناقصة.

### التجربة 3: سجّل بإيميل له حساب

> **هذا الأمر يغيّر البيانات:** يضيف محاولة تسجيل ثانية ورمزًا وصف إيميل، ورسالة في Mailpit.

```sh
curl -s -H 'Content-Type: application/json' \
  -d '{"name":"Omar","email":"learn-user@example.com","password":"another long secret","locale":"en"}' \
  http://127.0.0.1:3000/api/auth/sign-up
```

**ماذا ترى؟**

- الجواب `{"resendInSeconds":60}`، تمامًا كما في التجربة 1.
- في Mailpit رسالة «لديك حساب في Loopline بالفعل»، دون رمز. وهي بالعربية، لغة سارة، مع أن الطلب بالإنجليزية.

**كيف تتراجع عن التجارب؟** هذا الأمر يحذف بيانات `learn-user@example.com` فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
begin;
delete from sessions where user_id in
  (select id from users where email = 'learn-user@example.com');
delete from trusted_devices where user_id in
  (select id from users where email = 'learn-user@example.com');
delete from verification_codes where sign_up_attempt_id in
  (select id from sign_up_attempts where email = 'learn-user@example.com');
delete from emails where to_email = 'learn-user@example.com';
delete from sign_up_attempts where email = 'learn-user@example.com';
delete from users where email = 'learn-user@example.com';
commit;
SQL
rm /tmp/loopline-user.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit. الترتيب مهم: قاعدة البيانات ترفض حذف مستخدم له جلسات (القرار 136).

### التجربة 4: افتح الـ cookies لـ JavaScript وشاهد اختبارًا يكشفك

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/accounts/auth-cookies.ts
```

> **هذا الأمر يغيّر ملف كود:** يجعل `httpOnly` تساوي `false`.

```sh
sed -i 's/httpOnly: true/httpOnly: false/' server/src/modules/accounts/auth-cookies.ts
npx vitest run --project server server/src/modules/accounts/auth-routes.test.ts
```

**ماذا ترى؟** اختباران يفشلان، يبدأ اسماهما بـ `sets and clears them correctly`: مرة مع `secure` ومرة دونها. وفي الفرق ترى أن `HttpOnly` ناقصة.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/accounts/auth-cookies.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. لماذا نحفظ محاولة تسجيل، ولا ننشئ المستخدم مباشرة؟
2. لماذا تكفي بصمة SHA-256 العادية للـ token، ولا تكفي لكلمة المرور؟
3. شخص يسجّل بإيميل له حساب. ماذا يرى المتصفح؟ وماذا يصل إلى صاحب الإيميل؟
4. موقع سيئ جعل متصفحك يرسل POST إلى Loopline. ما الشيئان اللذان يحميانك؟
5. أُعيد تشغيل الخادم. أي الحدود تبدأ من الصفر؟ وأيها يبقى؟

<br>
<br>

---

## الإجابات

1. حتى لا يضع أحد كلمة مروره على حساب بإيميل غيره. الحساب يأخذ كلمة مرور المحاولة التي أُكّدت برمزها فقط. ولا تبقى عندنا حسابات لم تُؤكَّد.
2. الـ token عشوائي من 32 byte، فلا يمكن تخمينه. كلمة المرور يختارها إنسان، فنحتاج طريقة بطيئة تجعل كل تخمين مكلفًا.
3. المتصفح يرى الجواب نفسه كأي تسجيل جديد. وصاحب الإيميل تصله رسالة «لديك حساب بالفعل» بلغته، دون رمز.
4. الإعداد `sameSite: 'lax'` يمنع المتصفح من إرسال الـ cookies مع هذا الطلب، والـ middleware `requireSameOrigin` يرفضه بـ `FORBIDDEN`.
5. حدود الـ IP تبدأ من الصفر، لأنها في ذاكرة الخادم. حد الإيميل لكل عنوان يبقى، لأنه يُحسب من جدول `emails`، وكذلك المحاولات الخاطئة لكل رمز، لأنها في صف الرمز.
