# كيف تعمل صفحتا التسجيل والرمز في Loopline؟

> شرح تعليمي لصفحتي التسجيل وإدخال الرمز (المهمة 11). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-30. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

**قبله:** ثلاثة ملفات لا نعيد ما فيها هنا:

- [`email.md`](email.md): `async` و`await` و`Promise`، والـ regex.
- [`verification-code.md`](verification-code.md): كيف ينشئ الخادم الرمز ويفحصه، ومن أين تأتي الستون ثانية.
- [`sign-up.md`](sign-up.md): ما يفعله الخادم بالنموذج، والـ cookies، والجلسة، والحدود.

**ما نفترض أنك تعرفه من React:** الـ components، والـ props، و`useState`، و`useEffect`. كل فكرة أخرى نشرحها هنا.

---

## 1. ماذا تفعل الميزة؟

صفحتان يراهما الشخص الجديد:

| العنوان | الصفحة | ماذا يفعل المستخدم؟ |
|---|---|---|
| `/sign-up` | نموذج التسجيل | يكتب الاسم والإيميل وكلمة المرور |
| `/sign-up/code` | صفحة الرمز | يكتب الرمز الذي وصله، أو يطلب رمزًا جديدًا |

الصفحتان مسؤولتان عن:

- فحص ما كتبه المستخدم قبل إرساله.
- إرسال الطلبات إلى الخادم، وإظهار أن الطلب يعمل الآن.
- تحويل رموز الأخطاء إلى نص بلغة المستخدم.
- عدّ الثواني حتى يُسمح برمز جديد.
- فتح الصفحة الصحيحة في كل حالة.
- العمل بالعربية من اليمين، وبالإنجليزية من اليسار.

**وما ليس من عملهما:** الأمان. فحص الصفحة يساعد المستخدم فقط. أي شخص يستطيع أن يرسل طلبًا دون صفحتنا، لذلك يفحص الخادم كل شيء من جديد.

> **الوضع الآن:** بعد الرمز الصحيح تُفتح صفحة اختيار الشركة `/start`، لأن المستخدم الجديد ليس له شركة بعد. ومن يفتح الموقع دون دخول يصل إلى صفحة الدخول، وفيها رابط «إنشاء حساب».

---

## 2. الرحلة بين الصفحتين

أربعة مصطلحات نحتاجها:

- **Render:** تشغيل React لدالة الـ component ليعرف ماذا يعرض. يحدث من جديد كلما تغيّرت الـ state.
- **Hook:** دالة يبدأ اسمها بـ `use`، مثل `useState`. تعطي الـ component قدرة إضافية.
- **Router:** الجزء الذي ينظر إلى عنوان المتصفح ويختار الصفحة. مكتبتنا اسمها React Router.
- **History:** قائمة الصفحات التي زارها هذا الـ tab. زر الرجوع في المتصفح يمشي فيها إلى الخلف.

```mermaid
sequenceDiagram
    actor U as المستخدم
    participant F as صفحة التسجيل
    participant C as صفحة الرمز
    participant S as الخادم
    U->>F: يملأ النموذج ويضغط الزر
    F->>F: فحص الحقول
    F->>S: POST /api/auth/sign-up
    S-->>F: تم، أو رمز خطأ
    F->>C: فتح /sign-up/code
    C->>S: GET /api/auth/sign-up
    S-->>C: الإيميل، والثواني الباقية، وهل فشل الإرسال
    U->>C: يكتب الرمز
    C->>S: POST /api/auth/sign-up/verify
    S-->>C: المستخدم، أو رمز خطأ
    C->>U: صفحة اختيار الشركة
```

الخطوات بالكلمات:

1. يملأ المستخدم النموذج. إذا كان حقل خاطئًا، يظهر الخطأ تحته ولا يُرسل شيء.
2. يُرسل النموذج، ويتغير نص الزر إلى «جارٍ إنشاء الحساب…».
3. إذا نجح الطلب، تُفتح صفحة الرمز.
4. تسأل صفحة الرمز الخادم عن المحاولة المفتوحة. لهذا تبقى صحيحة بعد تحديث الصفحة.
5. يكتب المستخدم الرمز. إذا كان صحيحًا، يصبح داخل الموقع.

---

## 3. الملفات

ملفات الميزة، في المجلد `web/src/features/accounts/`:

| الملف | عمله |
|---|---|
| `sign-up-page.tsx` | صفحة التسجيل: الحقول والأخطاء والانتقال |
| `use-sign-up.ts` | طلب إرسال النموذج |
| `code-page.tsx` | صفحة الرمز: تقرر ماذا تعرض وإلى أين تنتقل. مشتركة مع الدخول وإعادة تعيين كلمة المرور |
| `sign-up-code-page.tsx` | ما يخص التسجيل في صفحة الرمز: العنوان والنص والرابط الأخير |
| `code-form.tsx` | حقل الرمز وأزراره. يستخدمه الدخول وإعادة تعيين كلمة المرور أيضًا |
| `use-open-code.ts` | طلبات صفحة الرمز الثلاثة |
| `use-countdown.ts` | العدّ التنازلي |
| `normalize-code.ts` | ينظف الرمز المكتوب: أرقام عربية ومسافات |
| `use-current-user.ts` | يسأل الخادم: من أنا؟ |
| `session.ts` | ينسى بيانات المستخدم عندما يخرج أو تنتهي جلسته أو يدخل غيره |
| `first-page.ts` | يختار الصفحة بعد الدخول |
| `form-state.ts` | ما تمرره كل صفحة إلى الأخرى |

وملفات مشتركة، في المجلد `web/src/`:

| الملف | عمله |
|---|---|
| `router.tsx` | أي عنوان يفتح أي صفحة |
| `lib/api.ts` | يرسل أي طلب إلى الخادم |
| `lib/error-text.ts` | يحوّل رمز الخطأ إلى نص |
| `components/auth-layout.tsx` | الإطار حول الصفحتين: الشريط العلوي والبطاقة |
| `components/form-field.tsx` | عنوان الحقل، والحقل، والسطر تحته |
| `components/password-field.tsx` | حقل كلمة المرور مع زر الإظهار |
| `components/submit-button.tsx` | زر الإرسال وحالة الانتظار |
| `components/error-box.tsx` | الصندوق الأحمر |
| `locales/ar/accounts.json` و`locales/en/accounts.json` | نصوص الصفحتين |

---

## 4. الكود بترتيب التشغيل

### 4.1 من العنوان إلى الصفحة: `router.tsx`

```tsx
  {
    Component: AuthLayout,
    children: [
      { path: '/sign-up', Component: SignUpPage },
      { path: '/sign-up/code', Component: SignUpCodePage },
      { path: '/sign-in', Component: SignInPage },
      { path: '/sign-in/code', Component: SignInCodePage },
      { path: '/password-reset', Component: PasswordResetPage },
      { path: '/password-reset/code', Component: PasswordResetCodePage },
    ],
  },
```

- كل سطر فيه `path` يربط عنوانًا بـ component.
- `AuthLayout` ليس له `path`. هو إطار حول هذه الصفحات. هذا اسمه **layout route**.
- السطران التاليان لصفحتي الدخول، وشرحهما في [`sign-in.md`](sign-in.md). وآخر سطرين لصفحتي إعادة تعيين كلمة المرور، وشرحهما في [`password-reset.md`](password-reset.md).

وداخل `AuthLayout` مكان فارغ تدخل فيه الصفحة الحالية:

```tsx
          {/* React Router puts the current page here. */}
          <Outlet />
```

عندما ينتقل المستخدم من النموذج إلى الرمز، يتغير ما في `Outlet` فقط. الشريط العلوي يبقى كما هو.

### 4.2 النموذج: `useForm`

تستطيع أن تكتب نموذجًا بـ `useState` لكل حقل، ثم `useState` لكل خطأ. مع ثلاثة حقول يصبح هذا طويلًا. مكتبة **React Hook Form** تحفظ القيم والأخطاء في مكان واحد، وتعطينا الـ hook المسمى `useForm`:

```tsx
  const { register, handleSubmit, setError, control, formState } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: entered.name ?? '', email: entered.email ?? '', password: '' },
  });
```

ما نعطيه:

- `defaultValues` القيم عند فتح الصفحة. `entered` هو ما عاد من صفحة الرمز، وسنراه في القسم 4.8.
- علامة `??` تعني: إذا كانت القيمة على اليسار غير موجودة، استخدم التي على اليمين.
- `resolver` هو من يفحص القيم. نشرحه بعد قليل.

ما نأخذه:

| الاسم | عمله |
|---|---|
| `register` | يربط حقلًا بالنموذج |
| `handleSubmit` | يفحص الحقول، ثم يستدعي دالتنا إذا كانت كلها صحيحة |
| `setError` | يضع خطأ على حقل من عندنا |
| `control` | يصل النموذج بـ hooks أخرى من المكتبة |
| `formState` | حالة النموذج، ومنها الأخطاء |

**ربط حقل:**

```tsx
        <FormField
          label={t('signUp.name')}
          error={errorOf('name')}
          autoComplete="name"
          {...register('name')}
        />
```

`register('name')` تعيد كائنًا فيه props، مثل `name` و`onChange` و`onBlur`. والنقاط الثلاث `...` تضعها كلها على الحقل، كأنك كتبت كل واحدة بيدك.

**القواعد:** لا نكتبها هنا. هي في `shared/src/accounts.ts`، والخادم يستخدمها نفسها:

```ts
export const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(NAME_MAX_LENGTH)
  // A name is one line of text. PostgreSQL also refuses to store the character with number 0.
  .regex(/^\P{Cc}*$/u);
```

**Zod** مكتبة نصف بها شكل البيانات الصحيحة. وهذا الوصف اسمه **schema**. هنا: نص، تُحذف المسافات حوله، وطوله من 1 إلى 100.

الصفحة تأخذ schema الطلب كله، وتحذف منها اللغة، لأن اللغة ليست حقلًا يملؤه المستخدم:

```tsx
// The language is not a field: it is the language of the page.
const formSchema = signUpRequestSchema.omit({ locale: true });
type FormValues = z.infer<typeof formSchema>;
```

- `z.infer` تستخرج نوع TypeScript من الـ schema، فلا نكتب النوع مرة ثانية.
- `zodResolver` هو الوصلة بين React Hook Form وZod.

**ما الفائدة؟** إذا غيّرنا أقصى طول للاسم في `shared`، يتغير في الصفحة والخادم معًا.

**متى يُفحص النموذج؟** أول مرة عند الضغط على الزر. بعدها يُفحص الحقل مع كل حرف، فيختفي الخطأ فور إصلاحه.

### 4.3 طلب واحد إلى الخادم: `apiRequest`

كل طلبات الصفحتين تمر من دالة واحدة في `lib/api.ts`. أولًا ترسل:

```ts
    const response = await fetch(path, {
      method,
      ...(signal && { signal }),
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(userId !== null && { [USER_ID_HEADER]: userId }),
        ...(companyId !== undefined && { [COMPANY_ID_HEADER]: companyId }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    ok = response.ok;
    json = await response.json();
```

- `fetch` دالة من المتصفح ترسل طلبًا.
- `JSON.stringify` تحوّل الكائن إلى نص، لأن الطلب ينقل نصًا.
- الكتابة `...(شرط && { ... })` تضيف الخصائص إذا تحقق الشرط فقط.
- `userId` هو الشخص الذي فُتحت له الصفحة، ويُرسل في الـ header `X-User-Id` (القرار 147). في التسجيل لا يوجد مستخدم بعد، فهو `null` ولا يُرسل شيء.
- `companyId` هو الشركة التي في عنوان الصفحة (القرار 150). التسجيل لا يخص شركة، فلا يُرسل. وTypeScript تطلبه في كل طلب يخص شركة، كما في القسم 4.9 من [`companies.md`](companies.md).
- `response.ok` صحيحة إذا كانت الحالة من 200 إلى 299.

ثم تفحص الجواب:

```ts
  if (ok) {
    const answer = schema.safeParse(json);
    if (answer.success) return answer.data;
  }
  const failure = errorResponseSchema.safeParse(json);
  if (failure.success) {
    throw new ApiError(failure.data.error.code, { ...failure.data.error, companyId });
  }
  throw new ApiError('INTERNAL', { companyId });
```

- `safeParse` تقارن البيانات بالـ schema، وتقول هل نجحت، دون أن ترمي خطأ.
- إذا نجح الطلب وكان الجواب بالشكل المتوقع، نعيده.
- إذا كان الجواب خطأً من خادمنا، نرمي `ApiError` ومعه الرمز، مثل `CODE_INVALID`.
- أي شيء آخر يصبح `INTERNAL`. وكذلك انقطاع الاتصال.

هكذا لا تحتاج أي صفحة أن تعرف `fetch`. تعرف شيئين فقط: جواب صحيح، أو `ApiError` فيه رمز.

### 4.4 إرسال النموذج: `useMutation`

عند إرسال طلب نحتاج أن نعرف: هل يعمل الآن؟ هل فشل؟ مكتبة **TanStack Query** تتابع ذلك عنا. وفيها نوعان:

| الـ hook | لماذا؟ | مثال عندنا |
|---|---|---|
| `useQuery` | قراءة بيانات. يعمل وحده عند فتح الصفحة | من أنا؟ |
| `useMutation` | تغيير بيانات. يعمل عندما نطلب منه | إرسال النموذج |

هذا كل ملف `use-sign-up.ts` تقريبًا:

```ts
export function useSignUp() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: SIGN_UP_KEY,
    mutationFn: (body: SignUpRequest) =>
      apiRequest(codeSentResponseSchema, '/api/auth/sign-up', {
        method: 'POST',
        body,
        userId: null,
      }),
    // React Query remembers what was sent, and here that is a password. Forget it when the page
    // closes, and not five minutes later.
    gcTime: 0,
    // Fail at once without a connection. The default would wait and send the form later.
    networkMode: 'always',
  });
```

`useSignUp` هو **custom hook**: دالة نكتبها نحن، يبدأ اسمها بـ `use`، وتستخدم hooks أخرى داخلها. تجمع منطقًا واحدًا في مكان واحد، فتبقى الصفحة قصيرة.

- `mutationFn` هي الدالة التي ترسل فعلًا.
- `mutationKey` اسم للطلب، لنسأل عنه لاحقًا.
- `gcTime: 0` تعني: انسَ البيانات فور إغلاق الصفحة. دونها تبقى كلمة المرور في الذاكرة 5 دقائق.
- `networkMode: 'always'` تعني: أرسل حتى لو قال المتصفح إنه دون اتصال. فيفشل الطلب فورًا، ويعرف المستخدم.
- `queryClient` هو المخزن الذي تحفظ فيه المكتبة كل الطلبات وأجوبتها.

**منع الضغط مرتين:**

```ts
  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isSending = () => queryClient.isMutating({ mutationKey: SIGN_UP_KEY }) > 0;
```

لماذا لا نكتفي بـ `isPending`؟ لأن قيمتها تتغير في الـ render التالي. إذا جاءت ضغطتان قبله، ترى الثانية القيمة القديمة. أما `isSending` فتسأل المخزن مباشرة، فتعرف الحقيقة الآن.

**في الصفحة:**

```tsx
  function send(values: FormValues) {
    if (signUp.isSending()) return;
    const locale = isLocale(i18n.language) ? i18n.language : 'en';

    signUp.mutate(
      { ...values, locale },
      {
        onSuccess: () => void openCodePage(values),
        onError: (error) => {
          // The sign-up is saved and only the email is missing. The code page offers to try again.
          if (error instanceof ApiError && error.code === 'EMAIL_FAILED') {
            void openCodePage(values);
            return;
          }
          for (const [index, { field, rule }] of fieldErrorsOf(error).entries()) {
            setError(field, { type: rule }, { shouldFocus: index === 0 });
          }
        },
      },
    );
  }
```

- `mutate` تبدأ الإرسال. نعطيها البيانات، ودالتين: واحدة للنجاح وواحدة للفشل.
- نضيف لغة الصفحة، ليصل الإيميل بها.
- `EMAIL_FAILED` يفتح صفحة الرمز أيضًا، لأن المحاولة محفوظة. هناك زر «إعادة المحاولة».
- إذا رفض الخادم حقلًا، نضع الخطأ تحته بـ `setError`. وينتقل المؤشر إلى أول حقل خاطئ فقط.
- كلمة `void` تقول: هذه الدالة تعيد `Promise`، ونحن لا ننتظره عن قصد.

وهذا الربط مع النموذج:

```tsx
        onSubmit={(event) => void handleSubmit(send)(event)}
```

`handleSubmit(send)` تعيد دالة جديدة. هذه الدالة تمنع المتصفح من إعادة تحميل الصفحة، وتفحص الحقول، ثم تستدعي `send` إذا كانت كلها صحيحة.

### 4.5 زر ينتظر: `submit-button.tsx`

```tsx
      <Button
        type="submit"
        size="lg"
        aria-disabled={pending}
        onClick={(event) => {
          // Enter in a field also arrives here, as a click on this button.
          if (pending) event.preventDefault();
        }}
        className={cn('aria-disabled:bg-link w-full aria-disabled:cursor-progress', className)}
      >
        {pending ? pendingText : children}
      </Button>
```

- `pending` تأتي من `signUp.isPending`. ما دامت صحيحة، يتغير نص الزر ولونه.
- `cn` تجمع كلاسات الزر مع كلاسات إضافية تعطيها الصفحة إذا أرادت.
- `preventDefault` تمنع ما يفعله المتصفح عادة، وهو هنا إرسال النموذج.
- الخصائص التي تبدأ بـ `aria-` معلومات لـ **قارئ الشاشة**، وهو برنامج يقرأ الصفحة لمن لا يراها.

**لماذا `aria-disabled` وليس `disabled`؟** الزر المعطل بـ `disabled` يفقد مكان لوحة المفاتيح، فيضيع من لا يستخدم الفأرة. مع `aria-disabled` يبقى المكان محفوظًا، ونحن نمنع الضغط بأنفسنا.

### 4.6 من رمز الخطأ إلى نص

القاعدة في المشروع: الخادم يرسل رمزًا، والصفحة تترجمه. وعندنا مكانان للخطأ.

**المكان الأول: تحت الحقل.** النموذج يحفظ **اسم القاعدة** المكسورة، مثل `too_small`، ولا يحفظ نصًا:

```tsx
    name: (rule: string) => t(rule === 'too_big' ? 'errors.nameTooLong' : 'errors.nameRequired'),
    email: () => t('errors.emailInvalid'),
    password: useNewPasswordText(),
```

ونص كلمة المرور في ملف وحده، `use-new-password-text.ts`، لأن إعادة التعيين وتغيير كلمة المرور يستخدمانه أيضًا:

```tsx
    if (rule === 'too_common') return t('errors.passwordCommon');
    if (rule === 'same_as_current') return t('errors.passwordSame');
    return t(rule === 'too_big' ? 'errors.passwordTooLong' : 'errors.passwordTooShort');
```

`t` دالة من مكتبة **i18next**. نعطيها مفتاحًا، فتعيد النص بلغة الصفحة. المفتاح `errors.nameRequired` موجود في الملفين `ar/accounts.json` و`en/accounts.json`.

لاحظ `too_common`. هذه القاعدة لا يعرفها إلا الخادم، لأن قائمة الكلمات الشائعة عنده. ومع ذلك تظهر بالطريقة نفسها.

ثم تُقرأ أثناء الـ render:

```tsx
  const errorOf = (field: keyof FormValues) => {
    const rule = formState.errors[field]?.type;
    return rule === undefined ? undefined : texts[field](rule);
  };
```

**لماذا نحفظ الرمز لا النص؟** تخيل أن الخطأ ظهر بالعربية، ثم ضغط المستخدم «English». إذا حفظنا النص، يبقى عربيًا في صفحة إنجليزية. مع الرمز، يحدث render جديد، فتُترجم الرسالة من جديد.

**المكان الثاني: الصندوق الأحمر**، لخطأ لا يخص حقلًا:

```ts
export function errorText(t: TFunction, error: Error): string {
  if (error instanceof ApiError && error.code === 'TOO_MANY_ATTEMPTS') {
    return waitText(t, error.retryAfterSeconds ?? 60);
  }
  return t('errors.generic');
}
```

- `instanceof` تسأل: هل هذا الخطأ من النوع `ApiError`؟
- عند `TOO_MANY_ATTEMPTS` نقول كم ينتظر. أي خطأ آخر له نص عام واحد.

ووقت الانتظار:

```ts
function waitText(t: TFunction, seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return t('errors.waitMinutes', { count: minutes });
  return t('errors.waitHours', { count: Math.ceil(seconds / 3_600) });
}
```

`count` اسم خاص في i18next. به تختار المكتبة صيغة العدد الصحيحة. في العربية عدة صيغ:

```json
    "waitMinutes_two": "محاولات كثيرة. حاول مرة أخرى بعد دقيقتين.",
    "waitMinutes_few": "محاولات كثيرة. حاول مرة أخرى بعد {{count}} دقائق.",
    "waitMinutes_many": "محاولات كثيرة. حاول مرة أخرى بعد {{count}} دقيقة.",
```

مع العدد 2 تختار `_two`، ومع 3 إلى 10 تختار `_few`، ومع 12 تختار `_many`. و`{{count}}` يحل مكانها الرقم.

**وصل الخطأ بالحقل**، في `form-field.tsx`:

```tsx
  // useId makes an id that no other field on the page has.
  const id = useId();
  const noteId = `${id}-note`;
```

- **`useId`** hook من React يعطي نصًا فريدًا. نستخدمه كـ `id` في HTML.
- `label` يشير إلى `id` الحقل بـ `htmlFor`، فالضغط على العنوان يفتح الحقل.
- الحقل يشير إلى `noteId` بـ `aria-describedby`، فيقرأ قارئ الشاشة الخطأ مع الحقل.

### 4.7 قراءة البيانات: `useQuery`

صفحة الرمز تبدأ بسؤال الخادم عن المحاولة المفتوحة. هذا في `use-open-code.ts`. والمتغير `flow` قيمته هنا `'sign-up'`:

```ts
  const openCode = useQuery({
    queryKey: openCodeKey,
    queryFn: ({ signal }) => apiRequest(openCodeResponseSchema, `/api/auth/${flow}`, { signal }),
    retry: false,
    networkMode: 'always',
    // Forget it when the page closes: the next attempt must not show this email.
    gcTime: 0,
    // An answer that arrives while a code is being sent would show the wrong screen.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
```

- `queryFn` الدالة التي تقرأ. تعمل وحدها عند فتح الصفحة، فلا نكتب `useEffect`.
- `signal` إشارة توقف، شرحناها في [`email.md`](email.md). تُلغي الطلب إذا أُغلقت الصفحة قبل الجواب.
- `queryKey` اسم الجواب في المخزن. كل component يطلب الاسم نفسه يأخذ الجواب نفسه.
- `retry: false` تعني: لا تعد المحاولة وحدك عند الفشل.
- آخر سطرين يمنعان المكتبة من السؤال من جديد عندما يعود المستخدم إلى الـ tab أو يعود الاتصال.

والنتيجة `openCode` فيها ما نحتاجه للعرض:

| الخاصية | معناها |
|---|---|
| `data` | الجواب، أو `undefined` إذا لم يصل بعد |
| `error` | الخطأ، أو `null` |
| `dataUpdatedAt` | متى وصل الجواب. نحتاجه للعدّ |

**تغيير ما في المخزن:** بعد إرسال رمز جديد نعرف الثواني الجديدة من الجواب. فلا نسأل الخادم مرة ثانية، بل نكتب في المخزن:

```ts
    // This also sets dataUpdatedAt, the time from which the countdown counts.
    queryClient.setQueryData<OpenCodeResponse>(openCodeKey, (old) =>
      old === undefined ? undefined : { ...old, ...state },
    );
```

- نأخذ القيمة القديمة `old`، ونعيد نسخة منها عليها التغييرات.
- كل component يستخدم هذا الاسم يحدث له render جديد وحده.

### 4.8 الانتقال بين الصفحات

عندنا ثلاث طرق للانتقال:

| الطريقة | متى؟ | مثال عندنا |
|---|---|---|
| `<Link>` | المستخدم يضغط رابطًا | «العودة وتعديله»، و«تسجيل الدخول» تحت النموذج |
| `navigate(...)` | الكود يقرر، بعد حدث | نجح إرسال النموذج |
| `<Navigate>` | الصفحة لا تناسب هذا المستخدم أصلًا | هو داخل الموقع بالفعل |

**من الكود:** الـ hook المسمى `useNavigate` يعطينا الدالة `navigate`:

```tsx
  async function openCodePage({ name, email }: FormValues) {
    const state: FormState = { name, email, returnTo: entered.returnTo, invited: entered.invited };
    // Also into this page's own place in the history, for the Back button of the browser.
    await navigate('/sign-up', { replace: true, state });
    await navigate('/sign-up/code', { state });
  }
```

- **`state` هنا ليست `useState`.** هي بيانات صغيرة يحفظها المتصفح مع الصفحة في الـ history. لا تظهر في العنوان، وتبقى بعد تحديث الصفحة.
- `replace: true` تعني: ضع هذه الصفحة **مكان** الحالية في الـ history، ولا تضف صفحة جديدة.
- السطر الأول يحفظ الاسم والإيميل في مكان النموذج نفسه. فإذا ضغط المستخدم زر الرجوع، يجدهما.
- السطر الثاني يفتح صفحة الرمز.
- كلمة المرور لا تدخل في `state` أبدًا، لأن المتصفح قد يحفظها.
- `returnTo` هي الصفحة التي أرادها المستخدم قبل الدخول، إن وُجدت. شرحها في القسم 4.10 من [`sign-in.md`](sign-in.md).
- `invited` تعني أن المستخدم جاء من رابط دعوة. الرابط نفسه ليس هنا، بل في `kept-invitation.ts`.

والصفحة الأخرى تقرأ ما وصلها:

```tsx
  const entered = readFormState(useLocation().state);
```

`useLocation` يعطي معلومات العنوان الحالي، ومنها `state`. و`readFormState` تفحصها بـ Zod، لأنها قد تكون فارغة أو من نسخة قديمة من الموقع.

**عند الـ render:** صفحة الرمز لا تناسب من هو داخل الموقع:

```tsx
  if (user) return <AfterSignIn user={user} entered={entered} />;
```

و`AfterSignIn` تختار الصفحة التالية: الدعوة أولًا إن وُجدت، وإلا فالصفحة التي تختارها `firstPageFor`. ثم تنتقل إليها بـ `Navigate`:

```tsx
    <Navigate
      to={hasInvitation ? '/invitations' : firstPageFor(user, entered.returnTo)}
      // In the place of this page in the history, so Back does not return here.
      replace
    />
```

`Navigate` component لا يعرض شيئًا. عندما يظهر، ينتقل فورًا. وبسبب `replace` لا يعيدك زر الرجوع إلى صفحة رمز انتهى عملها.

وهذا السطر هو أيضًا **طريق الخروج بعد الرمز الصحيح**. لا يوجد `navigate` بعد التحقق. بدلًا منه نحفظ المستخدم في المخزن، بدالة من `use-current-user.ts`:

```ts
export async function saveCurrentUser(queryClient: QueryClient, user: User): Promise<void> {
  // A "who am I?" that was sent before would answer "nobody" and overwrite the user.
  await queryClient.cancelQueries({ queryKey: CURRENT_USER_KEY });
  forgetPreviousUser(queryClient, user);
  queryClient.setQueryData(CURRENT_USER_KEY, user);
}
```

1. `cancelQueries` تلغي أي سؤال «من أنا؟» ما زال ينتظر جوابًا، حتى لا يصل متأخرًا ويقول «لا أحد».
2. `forgetPreviousUser` تحذف من المخزن بيانات شخص آخر كان داخل الموقع قبله، إن وُجد. في التسجيل لا يوجد أحد عادةً، فلا تفعل شيئًا.
3. `setQueryData` تكتب المستخدم في المخزن.
4. صفحة الرمز تقرأ الاسم نفسه من المخزن، فيحدث لها render جديد.
5. الآن `user` موجود، فيعمل سطر `Navigate`.

**وإذا انتهت المحاولة؟** الخادم يعيد `NOT_FOUND`، فنعود إلى النموذج ومعنا الاسم والإيميل، وعلامة `ended` ليقول النموذج لماذا عاد المستخدم:

```tsx
      <Navigate to={`/${flow}`} replace state={{ ...back, ended: true } satisfies FormState} />
```

### 4.9 حقل الرمز: `code-form.tsx`

المستخدم قد يكتب `٤٨٢ ٩١٥`، والخادم يقبل `482915` فقط. لذلك نغيّر النص أثناء الكتابة. `register` تترك القيمة للمتصفح، ونحن نريد أن نتحكم بها، فنستخدم `useController`:

```tsx
  const { field, fieldState } = useController({ name: 'code', control });
```

- `field` فيه قيمة الحقل ودالة تغييرها.
- `fieldState` فيه خطأ هذا الحقل.

ثم نضع خطوتنا في الوسط:

```tsx
            {...field}
            onChange={(event) => {
              field.onChange(normalizeCode(event.target.value));
              clearErrors('code');
              setNewCodeSent(false);
            }}
```

كل حرف يمر من `normalizeCode` قبل أن يُحفظ. ولأن `onChange` مكتوبة بعد `{...field}`، فهي التي تعمل، لا التي داخل `field`.

والتنظيف نفسه:

```ts
      // In Unicode the ten digits of a script follow each other, so the distance is the value.
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
      .replace(/[^0-9]/g, '')
      .slice(0, CODE_LENGTH)
```

- كل حرف له رقم في نظام **Unicode**. رقم `٠` هو `0x0660`، وبعده `١` ثم `٢` بالترتيب.
- إذا طرحنا رقم `٠` من رقم `٤`، تبقى 4.
- السطر الثاني للأرقام الفارسية. شكلها قريب، وأرقامها في Unicode مختلفة.
- ثم نحذف كل ما ليس رقمًا، ونأخذ أول 6.

**كل خطأ له مكانه.** هذه القائمة فيها الأخطاء التي **لا** تظهر في الصندوق الأحمر:

```tsx
const SHOWN_ELSEWHERE = [
  'CODE_INVALID',
  'CODE_EXPIRED',
  'RESEND_TOO_SOON',
  'EMAIL_FAILED',
  'NOT_FOUND',
];
```

| الرمز | ماذا يرى المستخدم؟ |
|---|---|
| `CODE_INVALID` | خطأ تحت الحقل، والأرقام تبقى |
| `CODE_EXPIRED` | خطأ تحت الحقل، وزر «إرسال رمز جديد» مكان «تأكيد» |
| `RESEND_TOO_SOON` | لا خطأ. العدّ يبدأ من رقم الخادم |
| `EMAIL_FAILED` | صندوق أحمر بنص خاص، وزر «إعادة المحاولة»، دون حقل |
| `NOT_FOUND` | العودة إلى النموذج |

### 4.10 العدّ التنازلي: `use-countdown.ts`

أول فكرة تخطر لنا: `state` فيها 60، وننقص واحدًا كل ثانية. المشكلة أن المتصفح يبطئ المؤقتات في tab مخفي، ويوقفها عندما ينام الجهاز. فيتأخر العدّ عن الحقيقة.

لذلك لا نعدّ. نحفظ **متى بدأ الانتظار**، ونحسب الباقي من الساعة:

```ts
function secondsLeft(startedAt: number, seconds: number, now: number): number {
  const left = Math.ceil((startedAt + seconds * 1_000 - now) / 1_000);
  // Never more than the start: `now` can be a little older than a countdown that just began.
  return Math.min(seconds, Math.max(0, left));
}
```

الأوقات بالميلي ثانية، لذلك نضرب في 1000 ثم نقسم عليها. و`Math.max(0, left)` تمنع رقمًا سالبًا.

والـ hook:

```ts
export function useCountdown(startedAt: number, seconds: number): number {
  const [now, setNow] = useState(Date.now);
  const left = secondsLeft(startedAt, seconds, now);
  const running = left > 0;

  useEffect(() => {
    if (!running) return;
    const update = () => {
      setNow(Date.now());
    };
    const timer = setInterval(update, 1_000);
    // Right at once when the user comes back, and not at the next tick.
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [running, startedAt]);

  return left;
}
```

- الـ state الوحيدة هي `now`، أي الوقت الآن. أما `left` فتُحسب منها في كل render.
- `useState(Date.now)` دون قوسين بعد `now`: نعطي React الدالة، فيستدعيها مرة واحدة عند البداية.
- `setInterval` تستدعي `update` كل ثانية. كل مرة تغيّر `now`، فيحدث render، فيظهر رقم جديد.
- `visibilitychange` حدث من المتصفح عندما يخفي المستخدم الـ tab أو يعود إليه. عندها نصحح الرقم فورًا.

**الدالة التي يعيدها `useEffect`** اسمها **cleanup**. يستدعيها React في حالتين: قبل أن يشغّل الـ effect من جديد، وعندما تُغلق الصفحة. هنا توقف المؤقت. دونها يبقى المؤقت يعمل بعد أن يصل العدّ إلى الصفر أو تُغلق الصفحة.

**والمصفوفة `[running, startedAt]`** تقول متى يعمل الـ effect من جديد:

- عندما يصل العدّ إلى صفر، تتغير `running`، فيتوقف المؤقت.
- عندما يُرسل رمز جديد، تتغير `startedAt`، فيبدأ مؤقت جديد.

وفي `code-form.tsx` يتحول الرقم إلى شكل الساعة:

```tsx
/** 42 becomes 0:42. */
const clockText = (seconds: number) =>
  `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
```

`%` تعطي باقي القسمة. و`padStart` شرحناها في [`verification-code.md`](verification-code.md).

> العدّ في الصفحة للمستخدم فقط. من يمنع الإرسال المبكر فعلًا هو الخادم، بالخطأ `RESEND_TOO_SOON`.

### 4.11 العربية والإنجليزية: الاتجاه

سطران يقلبان الصفحة كلها، في `web/src/i18n/index.ts`:

```ts
  instance.on('languageChanged', (language) => {
    document.documentElement.lang = language;
    document.documentElement.dir = instance.dir(language);
  });
```

- `document.documentElement` هو العنصر `<html>`.
- `dir` تصبح `rtl` للعربية و`ltr` للإنجليزية. والمتصفح يقلب الترتيب وحده.

ولكي ينجح هذا، لا نكتب «يمين» أو «يسار» في الـ CSS. نكتب **البداية** (`start`) و**النهاية** (`end`). مثلًا `text-start` تعني اليمين في العربية، واليسار في الإنجليزية. هذه اسمها **logical classes**.

**لكن بعض الأشياء لا تنقلب.** الإيميل يُكتب من اليسار دائمًا:

```tsx
          type="email"
          dir="ltr"
          className="rtl:text-end"
```

- `dir="ltr"` تجعل الكتابة داخل الحقل من اليسار إلى اليمين.
- الحقل الآن له اتجاهه الخاص، فنهايته هي اليمين. و`rtl:text-end` تعني: إذا كانت الصفحة عربية، ضع النص عند النهاية، فيقف تحت باقي الحقول.

وكلمة المرور الظاهرة تأخذ اتجاهها من نصها، بـ `dir="auto"`:

```tsx
      type={shown ? 'text' : 'password'}
      // The text decides the direction. Otherwise 'abc!' would look like '!abc' on an Arabic page.
      dir={shown ? 'auto' : undefined}
```

وفي صفحة الرمز، الإيميل موجود في **وسط** جملة عربية. الجملة في ملف النصوص فيها علامة:

```json
    "intro": "أرسلنا رمزًا من 6 أرقام إلى <email/>. صلاحيته 10 دقائق.",
```

و`Trans` component من react-i18next يضع عنصر React مكان العلامة:

```tsx
              <Trans
                t={t}
                i18nKey={data.emailFailed ? introKeys.failed : introKeys.sent}
                components={{
                  email: (
                    <strong dir="ltr" className="text-foreground font-semibold">
                      {data.email}
                    </strong>
                  ),
                }}
              />
```

هكذا يختار كل مترجم مكان الإيميل في جملته، ويبقى الإيميل نفسه من اليسار إلى اليمين.

---

## 5. ماذا يحدث عند الفشل؟

### الحالة الأولى: كلمة مرور شائعة

| اللحظة | ما حدث |
|---|---|
| 1 | المستخدم يكتب `password`. طولها 8، فتقبلها الصفحة |
| 2 | الخادم يرفضها: `VALIDATION`، والحقل `password`، والقاعدة `too_common` |
| 3 | `apiRequest` ترمي `ApiError` |
| 4 | `onError` تضع القاعدة على الحقل، وتنقل المؤشر إليه |
| 5 | الـ render يترجم القاعدة إلى نص. الاسم والإيميل باقيان |

### الحالة الثانية: لا اتصال

`fetch` ترمي خطأ، فتحوّله `apiRequest` إلى `INTERNAL`. يظهر الصندوق الأحمر: «حدث خطأ. حاول مرة أخرى.». الحقول كلها باقية، ومنها كلمة المرور، لأن الصفحة لم تُغلق. والزر يعمل من جديد.

### الحالة الثالثة: تحديث صفحة الرمز

كل ما في `useState` يضيع عند التحديث، ومنه الأرقام المكتوبة. لكن:

- المحاولة محفوظة في cookie وفي الخادم، فتسأل الصفحة عنها من جديد.
- الخادم يعيد الثواني الباقية، فيكمل العدّ من مكانه ولا يبدأ من 60.
- الاسم والإيميل باقيان في الـ history، فيعمل رابط «العودة وتعديله».

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `sign-up-page.test.tsx` | الحقول وأخطاؤها، والإرسال باللغتين، ومنع الضغط مرتين، ونسيان كلمة المرور |
| `sign-up-code-page.test.tsx` | كل رمز خطأ، والرمز الجديد، والعودة إلى النموذج |
| `use-countdown.test.ts` | العدّ، والعودة بعد غياب، وإيقاف المؤقت |
| `normalize-code.test.ts` | الأرقام العربية والفارسية والمسافات |
| `form-parts.test.tsx` | الحقل، والزر، وإظهار كلمة المرور |
| `api.test.ts` و`error-text.test.ts` | تحويل الأجوبة إلى أخطاء، والأخطاء إلى نص |

اختبارات الجدول تعمل في **jsdom**، وهو متصفح مقلَّد داخل Node.js، والخادم فيها مزيف. وهناك ثلاثة اختبارات أخرى في `e2e/sign-up.spec.ts` تجرّب الصفحتين في متصفح حقيقي، مع خادم حقيقي وإيميل حقيقي في Mailpit:

| الاختبار | ماذا يثبت |
|---|---|
| التسجيل كاملًا بالعربية | الصفحة مقلوبة فعلًا، والأرقام العربية تعمل، والجلسة تبقى بعد فتح الموقع من جديد |
| التسجيل كاملًا بالإنجليزية | الرحلة نفسها من اليسار إلى اليمين |
| أخطاء ثم نجاح | كلمة مرور شائعة، ثم رمز خاطئ، ثم تبديل اللغة، ثم الرمز الصحيح |

تشغّلها بهذا الأمر. لها قاعدة بيانات خاصة، فلا تلمس بياناتك، وتترك مع باقي اختبارات المتصفح 30 رسالة في Mailpit:

```sh
npx playwright install --only-shell chromium   # مرة واحدة فقط
npm run test:e2e
```

### اختبار واحد بالتفصيل

نريد أن نثبت أن العدّ صحيح بعد غياب المستخدم، حتى لو لم يعمل أي مؤقت:

```ts
  it('is right as soon as the user comes back, although no timer ran', () => {
    const start = Date.now();
    const { result } = renderHook(() => useCountdown(start, 60));
    // The clock goes on, but the timers do not: a tab in the background, or a sleeping computer.
    vi.setSystemTime(start + 45_000);
    expect(result.current).toBe(60);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current).toBe(15);
  });
```

- الـ hook يعمل داخل component فقط. `renderHook` تصنع component صغيرًا له، و`result.current` آخر ما أعاده.
- الساعة في هذا الملف مزيفة. `vi.setSystemTime` تقدمها 45 ثانية، دون انتظار ودون تشغيل المؤقتات.
- قبل عودة المستخدم ما زال الرقم 60، لأن شيئًا لم يطلب render جديدًا.
- `dispatchEvent` ترسل الحدث الذي يرسله المتصفح عند العودة.
- `act` تنتظر حتى ينهي React كل render.
- الآن الرقم 15، أي 60 ناقص 45.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. تحتاج الخدمات، والموقع في terminal منفصل:

```sh
docker compose up -d
npm run dev
```

ثم افتح `http://localhost:5173/sign-up` في المتصفح.

### التجربة 1: أخطاء تتبع اللغة

هذه التجربة لا ترسل شيئًا إلى الخادم.

1. اضغط «إنشاء الحساب» والحقول فارغة.
2. اضغط زر اللغة في أعلى الصفحة.
3. اكتب حرفًا واحدًا في الاسم.

**ماذا ترى؟**

- ثلاثة أخطاء، والمؤشر في حقل الاسم.
- بعد تبديل اللغة: الأخطاء نفسها باللغة الأخرى، والصفحة انقلبت.
- بعد الحرف الأول: خطأ الاسم اختفى، والآخران باقيان.

### التجربة 2: الرحلة كاملة، مع تحديث في الوسط

> **هذه التجربة تغيّر البيانات:** تضيف مستخدمًا وجلسة في قاعدة بيانات التطوير، ورسالة في Mailpit.

1. سجّل بالإيميل `learn-user@example.com`، وأي اسم، وكلمة المرور `camel under the moon`.
2. في صفحة الرمز انتظر حتى ينقص العدّ بضع ثوانٍ، ثم حدّث الصفحة.
3. خذ الرمز من `http://localhost:8025`، واكتبه بأرقام عربية، مثل `٤٨٢٩١٥`.
4. اضغط «تأكيد»، ثم زر الرجوع في المتصفح.

**ماذا ترى؟**

- بعد التحديث: الإيميل موجود، والعدّ يكمل ولا يبدأ من جديد.
- الأرقام العربية تتحول إلى `482915` أثناء الكتابة.
- بعد التأكيد: صفحة اختيار الشركة. وزر الرجوع لا يعيدك إلى صفحة الرمز.

**كيف تتراجع؟** نفّذ أمر الحذف في آخر التجربة 3 من [`sign-up.md`](sign-up.md)، دون سطر `rm` الأخير. هو يحذف بيانات `learn-user@example.com` فقط. ثم احذف الرسالة من صفحة Mailpit.

بعد الحذف لا تبقى الجلسة في قاعدة البيانات، فتستطيع فتح `/sign-up` من جديد.

### التجربة 3: دون اتصال

1. افتح `/sign-up`، واملأ الحقول الثلاثة.
2. افتح أدوات المطور بالزر F12، ثم تبويب Network، واختر Offline من قائمة السرعة.
3. اضغط «إنشاء الحساب».

**ماذا ترى؟** الصندوق الأحمر يظهر فورًا: «حدث خطأ. حاول مرة أخرى.». والحقول باقية كما كتبتها.

**كيف تتراجع؟** أعد القائمة إلى No throttling. لم يصل شيء إلى الخادم.

### التجربة 4: احذف التنظيف وشاهد اختبارًا يكشفك

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short web/src/features/accounts/use-countdown.ts
```

> **هذا الأمر يغيّر ملف كود:** يحذف السطر الذي يوقف المؤقت.

```sh
sed -i '/clearInterval(timer);/d' web/src/features/accounts/use-countdown.ts
npx vitest run --project web web/src/features/accounts/use-countdown.test.ts
```

**ماذا ترى؟** اختبار واحد يفشل، اسمه `counts every second down to 0, and then stops its timer`. ويكتب لك الفرق:

```text
expected 1 to be +0
```

الرقم 1 هو المؤقت الذي بقي يعمل بعد أن وصل العدّ إلى الصفر.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore web/src/features/accounts/use-countdown.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. الصفحة تفحص الحقول قبل الإرسال. لماذا يفحصها الخادم مرة ثانية؟
2. لماذا يحفظ النموذج `too_small` ولا يحفظ «اكتب اسمك.»؟
3. ما الفرق بين `useQuery` و`useMutation`؟ وأيهما يعمل وحده عند فتح الصفحة؟
4. لا يوجد `navigate` بعد الرمز الصحيح. كيف يخرج المستخدم من صفحة الرمز؟
5. لماذا يحسب `useCountdown` الباقي من الساعة، ولا ينقص واحدًا كل ثانية؟

<br>
<br>

---

## الإجابات

1. فحص الصفحة يساعد المستخدم فقط. يستطيع أي شخص أن يرسل طلبًا دون صفحتنا. والخادم وحده يعرف قائمة كلمات المرور الشائعة.
2. النص يبقى بلغة واحدة. الرمز يُترجم في كل render، فتتغير الرسالة الظاهرة عندما يبدّل المستخدم اللغة.
3. `useQuery` لقراءة البيانات، ويعمل وحده عند فتح الصفحة. `useMutation` لتغيير البيانات، ولا يعمل إلا عندما نستدعي `mutate`.
4. نكتب المستخدم في المخزن بـ `setQueryData`. فيحدث render جديد لصفحة الرمز، وتجد أن `user` موجود، فتعرض `<Navigate>` الذي ينتقل إلى أول صفحة.
5. المتصفح يبطئ المؤقتات في tab مخفي، وتتوقف عندما ينام الجهاز. الساعة لا تتأخر، فيكون الرقم صحيحًا فور عودة المستخدم.
