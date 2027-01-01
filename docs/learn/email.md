# كيف يرسل Loopline الإيميل؟

> شرح تعليمي لميزة الإيميل (المهمة 8). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-30. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

---

## 1. ماذا تفعل الميزة؟

عندما يسجّل شخص جديد، يجب أن نتأكد أن الإيميل له فعلًا. لذلك نرسل إليه رمزًا من 6 أرقام، فيكتبه في الموقع.

ميزة الإيميل مسؤولة عن **الإرسال فقط**:

- تجهّز نص الرسالة بالعربية أو بالإنجليزية.
- إذا سجّل شخص بإيميل له حساب من قبل، تجهّز رسالة «لديك حساب بالفعل» بدل الرمز (القرار 139).
- عند إعادة تعيين كلمة المرور، تجهّز أيضًا رسالتي «لا يوجد حساب» و«كلمة مرور جديدة» (القرار 153). والثانية تُرسل أيضًا عند تغيير كلمة المرور من داخل الموقع (القرار 154).
- عند دعوة شخص إلى شركة، تجهّز رسالة الدعوة، وفيها رابط بدل الرمز.
- ترسلها، وتحاول حتى 3 مرات إذا حدث خطأ.
- تحفظ في قاعدة البيانات هل وصلت الرسالة إلى خادم الإيميل أم لا.

**ماذا يرى المستخدم؟**

- إذا نجح الإرسال: شاشة «أدخل الرمز»، ورسالة في بريده.
- إذا فشلت المحاولات الثلاث: رسالة تقول إننا لم نستطع إرسال الإيميل، وزر للمحاولة من جديد.

> **الوضع الآن:** يرسل الخادم الإيميل عند التسجيل، من العنوان `/api/auth/sign-up`، وعند طلب رمز جديد، من العنوان `/api/auth/sign-up/resend`. العنوان الأول تستخدمه صفحة التسجيل `/sign-up`، والثاني تستخدمه صفحة الرمز `/sign-up/code`. ويرسل رمزًا أيضًا عند الدخول من جهاز جديد، كما في [`sign-in.md`](sign-in.md)، وعند إعادة تعيين كلمة المرور، كما في [`password-reset.md`](password-reset.md). وبعد تغييرها يرسل رسالة دون رمز، كما في [`change-password.md`](change-password.md). ويرسل رسالة الدعوة، كما في [`invitations.md`](invitations.md). وتستطيع تجربة الإرسال وحده بأمر من الـ terminal، كما في القسم 7.

---

## 2. رحلة إيميل واحد

ثلاثة مصطلحات نحتاجها في الرسم:

- **SMTP:** اللغة التي تتحدث بها البرامج مع خوادم الإيميل لتسليمها رسالة.
- **Mailpit:** خادم إيميل للتجربة يعمل على جهازك. يستقبل كل رسالة ويعرضها في صفحة، ولا يرسل شيئًا إلى الإنترنت.
- **Transaction:** مجموعة كتابات في قاعدة البيانات تنجح كلها أو تُلغى كلها. ولحظة تثبيتها نهائيًا اسمها **commit**.

```mermaid
sequenceDiagram
    participant C as الكود الذي يطلب الإرسال
    participant S as email-service
    participant D as قاعدة البيانات
    participant N as smtp-sender
    participant M as Mailpit
    C->>S: queue
    S->>D: حفظ صف جديد بحالة pending
    Note over C,D: commit
    C->>S: deliver
    loop حتى 3 محاولات
        S->>N: send
        N->>M: الرسالة عبر SMTP
        M-->>N: تم الاستلام أو خطأ
        N-->>S: نجاح أو سبب قصير
        S->>D: تحديث الصف
    end
    S-->>C: انتهى بنجاح أو EMAIL_FAILED
```

الخطوات بالكلمات:

1. يصل طلب، مثل طلب التسجيل. ينشئ الخادم الرمز.
2. يحفظ الخادم صفًا في جدول `emails` بحالة `pending`، أي «لم يُرسل بعد».
3. يحدث الـ commit. الآن البيانات محفوظة نهائيًا.
4. يجهّز الخادم نص الرسالة، ثم يحاول إرسالها إلى Mailpit.
5. إذا نجحت المحاولة، تصبح الحالة `sent`.
6. إذا فشلت، يحفظ السبب، وينتظر قليلًا، ثم يحاول من جديد.
7. إذا فشلت المحاولة الثالثة، تصبح الحالة `failed`، ويعود الخطأ `EMAIL_FAILED`.

---

## 3. الملفات

كلها في المجلد `server/src/email/`:

| الملف | عمله | لماذا هو منفصل؟ |
|---|---|---|
| `code-email.ts` | يكتب رسالة الرمز: العنوان، وHTML، والنص العادي | تغيير الكلمات لا يلمس كود الإرسال |
| `account-exists-email.ts` | يكتب رسالة «لديك حساب بالفعل»، دون رمز | لكل رسالة ملفها |
| `no-account-email.ts` | يكتب رسالة «لا يوجد حساب»، عند إعادة تعيين كلمة المرور | لكل رسالة ملفها |
| `password-changed-email.ts` | يكتب رسالة «كلمة مرور جديدة»، بعد إعادة التعيين أو التغيير | لكل رسالة ملفها |
| `invitation-email.ts` | يكتب رسالة الدعوة، بشكلين: لمن له حساب ولمن ليس له | لكل رسالة ملفها |
| `email-text.ts` | ينظّف النص الذي كتبه مستخدم قبل أن يدخل الرسالة | القاعدة نفسها لكل رسالة |
| `email-layout.ts` | يكتب إطار HTML حول أي رسالة: الاتجاه، والخط، واسم الموقع | الشكل في مكان واحد لكل الرسائل |
| `email-sender.ts` | يحدد **شكل** أي مرسل إيميل، دون أن يرسل شيئًا | باقي الكود يعتمد على الشكل، لا على Mailpit |
| `smtp-sender.ts` | يرسل فعلًا، محاولة واحدة فقط | الملف الوحيد الذي يعرف مكتبة Nodemailer |
| `email-repository.ts` | يكتب في جدول `emails` | كل كود قاعدة البيانات في مكان واحد |
| `email-service.ts` | يدير العملية: الحفظ، والمحاولات، والانتظار، والسجل | القواعد هنا، بعيدًا عن تفاصيل SMTP وقاعدة البيانات |
| `send-test-email.ts` | أمر صغير يرسل رسالة تجريبية | للتجربة فقط، لا يستخدمه الموقع |

وستة ملفات اختبار تنتهي أسماؤها بـ `.test.ts`.

**Nodemailer** مكتبة جاهزة لـ Node.js تعرف كيف تتحدث SMTP، فلا نكتب ذلك بأنفسنا.

---

## 4. الكود بترتيب التشغيل

### قبل أن نبدأ: async و await و Promise

إرسال الإيميل والكتابة في قاعدة البيانات يأخذان وقتًا. الدالة التي تأخذ وقتًا لا تعيد النتيجة مباشرة، بل تعيد **Promise**، أي وعدًا بنتيجة ستصل لاحقًا.

- `await` تعني: انتظر هنا حتى تصل النتيجة، ثم أكمل السطر التالي.
- `async` تُكتب قبل الدالة التي نستخدم `await` داخلها.

أثناء الانتظار لا يتوقف الخادم كله. يستطيع أن يخدم مستخدمين آخرين.

وإذا فشل الوعد، يرمي `await` خطأً، فنمسكه بـ `try` و`catch`.

وملاحظة عن **TypeScript**: الكود هو JavaScript، ومعه أنواع تُكتب بعد النقطتين. مثلًا:

```text
to: string
```

معناها أن `to` نص. الأنواع تكشف الأخطاء قبل التشغيل.

### 4.1 نقطة البداية: `send-test-email.ts`

نبدأ من الأمر التجريبي لأنه أقصر طريق يمر بكل الأجزاء.

```ts
try {
  const service = createEmailService({
    db: database.db,
    sender: createSmtpSender({ host: email.smtpHost, port: email.smtpPort, from: email.emailFrom }),
    logger,
  });
  // ...
  for (const [template, content] of examples) {
    const queued = await service.queue(database.db, { to: 'test@example.com', template });
    await service.deliver(queued, content);
  }
```

- الجزء الناقص مكان `// ...` يجهّز ثلاث رسائل للتجربة في `examples`: رمز التسجيل، ورسالتي الدعوة. ثم ترسلها الحلقة واحدة بعد الأخرى.

- `createEmailService` تصنع الخدمة. نعطيها ثلاثة أشياء تحتاجها: قاعدة البيانات، والمرسل، والـ logger.
- **logger** هو الأداة التي تكتب سجل الخادم، أي أسطرًا تصف ما حدث.
- `queue` تحفظ الصف وتعيد رقمه.
- `deliver` ترسل، وننتظرها بـ `await` حتى نعرف النتيجة.
- الرمز `123456` ثابت لأنه للتجربة فقط.
- هنا نعطي `queue` قاعدة البيانات مباشرة، دون transaction، لأن لكل رسالة كتابة واحدة فقط. وهي تُحفظ فورًا.

**لماذا نعطي الخدمة ما تحتاجه من الخارج؟** لأننا في الاختبارات نستطيع أن نعطيها مرسلًا مزيفًا. هذا الأسلوب اسمه **dependency injection**.

في الموقع الحقيقي الطالب ملف آخر، هو `server/src/modules/accounts/verification-code-service.ts`. وفيه الترتيب نفسه، مع transaction حقيقية:

```ts
      const prepared = await db.transaction((tx) => prepareCode(tx, owner));
      if (prepared.status === 'recently_sent') {
        throw new AppError('RESEND_TOO_SOON', { retryAfterSeconds: prepared.resendInSeconds });
      }
      return sendPreparedCode(prepared);
```

- السطر الأول يحفظ الرمز وصف الإيميل داخل transaction واحدة.
- عندما ينتهي السطر الأول، يكون الـ commit قد حدث.
- الشرط في الوسط يمنع إرسال رمز جديد قبل مرور 60 ثانية. هذا من المهمة 9.
- السطر الأخير يرسل، بعد الـ commit.

### 4.2 كتابة الرسالة: `code-email.ts`

```ts
export function renderCodeEmail(options: {
  purpose: CodeEmailPurpose;
  locale: EmailLocale;
  code: string;
}): EmailContent {
  const { purpose, locale, code } = options;
  // Everything else in the email is our own text, so this check is all the escaping it needs.
  if (!/^[0-9]{6}$/.test(code)) throw new Error('a verification code must be 6 digits');
```

- الدالة تأخذ الغرض `purpose` واللغة `locale` والرمز `code`.
- `EmailContent` هو نوع النتيجة: عنوان، وHTML، ونص عادي.
- السطر الذي يبدأ بـ `const {` يأخذ ثلاث خصائص من `options` ويضعها في ثلاثة متغيرات بالأسماء نفسها.
- السطر الأخير يتأكد أن الرمز 6 أرقام بالضبط.

الجزء بين الشرطتين المائلتين اسمه **regex**، وهو وصف لشكل نص:

```text
/^[0-9]{6}$/
```

| الجزء | المعنى |
|---|---|
| `^` | بداية النص |
| `[0-9]` | رقم من 0 إلى 9 |
| `{6}` | ست مرات |
| `$` | نهاية النص |

**لماذا هذا الفحص؟** لأن الرمز يدخل في HTML. إذا كان 6 أرقام فقط، فلا يمكن أن يحمل كود HTML ضارًا. ولاحظ أن رسالة الخطأ لا تذكر الرمز نفسه.

ثم تختار الدالة النص حسب اللغة:

```ts
  const { validity } = TEXTS[locale];
  const { subject, intro, footer } = TEXTS[locale][purpose];
```

هذان السطران يأخذان النصوص من الكائن `TEXTS` الموجود في أعلى الملف.

أما الاتجاه فتختاره الدالة `renderLayout` في `email-layout.ts`. هي تكتب إطار HTML حول النص، وتستخدمها كل الرسائل:

```ts
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  // Some email apps do not know `text-align: start`, so here the side is named.
  const align = locale === 'ar' ? 'right' : 'left';
```

- `dir` هو اتجاه الصفحة: `rtl` للعربية، و`ltr` للإنجليزية.
- `align` هي الجهة التي يبدأ منها النص.

والرمز نفسه يبقى من اليسار إلى اليمين دائمًا، حتى في الرسالة العربية، بسبب `dir="ltr"` حوله:

```html
<p style="margin:0 0 16px;padding:16px;text-align:center;background-color:#e7f1ff;border-radius:8px;"><span dir="ltr" style="direction:ltr;unicode-bidi:isolate;font-size:32px;font-weight:bold;letter-spacing:8px;">${code}</span></p>
```

وفي النهاية تعيد الدالة الأجزاء الثلاثة:

```ts
  return { subject, html, text: `${intro}\n\n${code}\n\n${validity}\n\n${footer}\n` };
```

- النص العادي `text` للبرامج التي لا تعرض HTML.
- `\n` تعني سطرًا جديدًا، فيبقى الرمز وحده على سطره.

### 4.3 الحفظ قبل الإرسال: `queue`

هذا من `email-service.ts`:

```ts
    queue: async (tx, email) => ({
      ...email,
      id: await insertPendingEmail(tx, { ...email, createdAt: now() }),
    }),
```

- `tx` هي الـ transaction المفتوحة. نكتب من خلالها، فيُحفظ صف الإيميل مع باقي بيانات الطلب أو يُلغى معها.
- `...email` تنسخ خصائص `email`، أي `to` و`template`، إلى كائن جديد.
- ثم نضيف إليه `id`، وهو رقم الصف الجديد.
- `createdAt` هو وقت الحفظ. منه يعرف الخادم كم إيميلًا أُرسل إلى العنوان نفسه، فلا يزيد على الحد (القرار 141).

والكتابة نفسها في `email-repository.ts`:

```ts
export async function insertPendingEmail(
  db: EmailDb,
  values: { to: string; template: EmailTemplate; createdAt: Date },
): Promise<string> {
  const [row] = await db
    .insert(emails)
    .values({ toEmail: values.to, template: values.template, createdAt: values.createdAt })
    .returning({ id: emails.id });
  if (row === undefined) throw new Error('the email row was not returned');
  return row.id;
}
```

- `insert(emails)` تضيف صفًا إلى جدول `emails`.
- `values` فيها العنوان ونوع الرسالة ووقت الحفظ فقط.
- لا نكتب `status` هنا، لأن قاعدة البيانات تضع `pending` تلقائيًا، وتضع `attempts` صفرًا.
- `EmailTemplate` نوع يسمح بثمانية أسماء فقط للرسالة: `sign_up_code` و`new_device_code` و`password_reset_code` و`account_exists` و`no_account` و`password_changed` و`invitation_new` و`invitation_account`.
- `returning` تطلب من قاعدة البيانات أن تعيد رقم الصف.
- النتيجة قائمة، فنأخذ أول عنصر منها بكتابة `[row]`.

**لماذا نحفظ أولًا ثم نرسل؟** لسببين:

1. إذا أرسلنا أولًا ثم فشل الحفظ، يصل إلى المستخدم رمز لا يعرفه الخادم.
2. الـ transaction المفتوحة قد تقفل صفوفًا، فينتظرها غيرها. إذا أرسلنا داخلها وكان خادم الإيميل بطيئًا، يتعطل مستخدمون آخرون.

### 4.4 الحدود الزمنية

```ts
// 3 attempts (decision 84), and 9 seconds at worst: 3 x 2.5 + 0.5 + 1. The user is waiting for
// the answer, and it must stay under the server's 10 second shutdown limit (decision 137).
export const EMAIL_TIMING: EmailTiming = { attemptMs: 2_500, waitsMs: [500, 1_000] };
```

- `attemptMs` أطول وقت لمحاولة واحدة: 2500 ميلي ثانية، أي ثانيتان ونصف.
- `waitsMs` وقت الانتظار بعد كل فشل: نصف ثانية، ثم ثانية.
- الشرطة السفلية داخل الرقم للقراءة فقط. لا تغيّر القيمة.

أسوأ حالة:

```text
2.5 + 0.5 + 2.5 + 1 + 2.5 = 9 seconds
```

**لماذا 9 ثوانٍ؟** لأن المستخدم ينتظر أمام الشاشة. ولأن الخادم عند إيقافه يعطي الطلبات المفتوحة 10 ثوانٍ لتنتهي.

### 4.5 محاولة واحدة: `attemptOnce`

```ts
  /** Returns null when the email was sent, or else a short reason that is safe to store. */
  async function attemptOnce(to: string, content: EmailContent): Promise<string | null> {
    const signal = AbortSignal.timeout(timing.attemptMs);
    try {
      await sender.send({ ...content, to }, signal);
      return null;
    } catch (error) {
      if (signal.aborted) return 'ETIMEDOUT';
      return error instanceof EmailSendError ? error.reason : 'UNKNOWN';
    }
  }
```

**AbortSignal** إشارة معناها «توقف الآن». ننشئها هنا ونعطيها للمرسل، والمرسل هو من يستمع إليها.

سطرًا سطرًا:

- النوع `string | null` يعني: نص أو `null`.
- `AbortSignal.timeout` تنشئ إشارة تعمل وحدها بعد 2500 ميلي ثانية.
- `send` ترسل الرسالة، ومعها الإشارة.
- إذا نجح الإرسال، نعيد `null`، أي «لا يوجد سبب فشل».
- إذا حدث خطأ، ننتقل إلى `catch`.
- إذا كانت `signal.aborted` صحيحة، فالوقت انتهى، ونعيد السبب `ETIMEDOUT`.
- وإلا نعيد السبب القصير من الخطأ، أو `UNKNOWN` إذا كان الخطأ غير متوقع.

**لماذا نعيد السبب ولا نرمي الخطأ؟** لأن فشل محاولة واحدة أمر عادي هنا. من يقرر ماذا نفعل بعدها هو `deliver`.

### 4.6 الشكل المتفق عليه: `email-sender.ts`

```ts
export type EmailSender = {
  /**
   * Makes one attempt. Must stop when `signal` aborts, and must fail with an EmailSendError.
   * Retries and the `emails` table are the email service's job, not this one's.
   */
  send: (message: EmailMessage, signal: AbortSignal) => Promise<void>;
};
```

هذا هو الـ **interface**: اتفاق يقول ما الذي يستطيع الجزء أن يفعله، ولا يقول كيف. هنا الاتفاق بسيط. أي مرسل يجب أن تكون عنده دالة `send` تأخذ رسالة وإشارة.

- `Promise<void>` معناها: ستنتهي لاحقًا، ولا تعيد قيمة. إما أن تنجح، وإما أن ترمي خطأ.
- الخدمة تعرف هذا الشكل فقط. لا تعرف Mailpit ولا Nodemailer.

**ما الفائدة؟** عند نشر الموقع سنستخدم خدمة إيميل حقيقية. سنكتب ملفًا جديدًا بالشكل نفسه، ولن نغيّر `email-service.ts`.

وفي الملف نفسه نوع خاص من الأخطاء:

```ts
const SAFE_REASON = /^[A-Z][A-Z0-9_]*( \d{3})?$/;
```

```ts
export class EmailSendError extends Error {
  override name = 'EmailSendError';
  readonly reason: string;

  constructor(reason: string) {
    const safe = SAFE_REASON.test(reason) ? reason : 'UNKNOWN';
    super(safe);
    this.reason = safe;
  }
}
```

- `extends Error` تعني أنه خطأ عادي، مع إضافة: الخاصية `reason`.
- `constructor` هي الدالة التي تعمل عند إنشاء الخطأ، و`super` تعطي النص للخطأ العادي.
- `readonly` تمنع تغيير الخاصية بعد ذلك، و`override` تقول إننا نستبدل خاصية موجودة في `Error`.
- `SAFE_REASON` تقبل فقط سببًا قصيرًا بأحرف كبيرة، مثل `ECONNREFUSED`، وقد يتبعه رقم من ثلاث خانات.
- أي نص آخر يتحول إلى `UNKNOWN`.

سنعرف السبب في القسم 4.9.

### 4.7 الإرسال الحقيقي: `smtp-sender.ts`

أولًا نجهّز الاتصال:

```ts
  // EMAIL_FROM is a bare address, or a name with the address in angle brackets.
  const fromAddress = /<([^<>]+)>$/.exec(options.from)?.[1] ?? options.from;

  // Nodemailer's `logger` and `debug` stay off: debug prints the whole message.
  const transport = createTransport({
    host: options.host,
    port: options.port,
    // We only send text we wrote. Nothing may make Nodemailer read a file or fetch a URL.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
```

- `fromAddress` هو عنواننا وحده دون الاسم، ونحتاجه حين يظهر اسم آخر مع العنوان نفسه.
- `host` و`port` عنوان خادم الإيميل ومنفذه.
- آخر سطرين يمنعان Nodemailer من قراءة ملفات من الجهاز أو فتح روابط. نحن نرسل نصًا كتبناه فقط، فلا نحتاج ذلك.

ثم الإرسال:

```ts
    send: async (message, signal) => {
      try {
        await transport.sendMail({
          // Objects, not strings: a string is parsed as a list and could name two people.
          from:
            message.fromName === undefined
              ? options.from
              : { name: message.fromName, address: fromAddress },
          ...(message.replyTo !== undefined && {
            replyTo: { name: '', address: message.replyTo },
          }),
          to: { name: '', address: message.to },
          subject: message.subject,
          html: message.html,
          text: message.text,
          signal,
        });
      } catch (error) {
        throw new EmailSendError(reasonOf(error));
      }
    },
```

- `sendMail` دالة من Nodemailer.
- `fromName` اسم المرسل الذي يراه الناس، وتستخدمه رسالة الدعوة: «سارة عبر Loopline». العنوان يبقى عنواننا. وإذا لم يوجد، نستخدم `EMAIL_FROM` كما هو.
- `replyTo` من يصله الرد. في الدعوة هو إيميل الداعي.
- `signal` تصل إليها، فتغلق الاتصال إذا انتهى الوقت.
- `to` كائن وليس نصًا. النص قد يُقرأ كقائمة عناوين، فتصل الرسالة إلى شخصين.
- في `catch` لا نمرر الخطأ الأصلي. نأخذ منه سببًا قصيرًا فقط.

وهذه الدالة تستخرج السبب:

```ts
function reasonOf(error: unknown): string {
  const { code, originalCode, responseCode } = (error ?? {}) as Record<string, unknown>;
  const name = typeof originalCode === 'string' ? originalCode : code;
  if (typeof name !== 'string') return 'UNKNOWN';
  return typeof responseCode === 'number' ? `${name} ${String(responseCode)}` : name;
}
```

- `code` و`originalCode` و`responseCode` خصائص يضعها Nodemailer على الخطأ.
- `unknown` تعني أننا لا نعرف نوع الخطأ، فنفحص كل خاصية بـ `typeof` قبل استخدامها.
- علامتا الاستفهام `??` تعنيان: إذا لم يوجد خطأ أصلًا، فاستخدم كائنًا فارغًا.
- نفضّل `originalCode` لأنه أوضح.
- `responseCode` رقم من خادم الإيميل، مثل 550 الذي يعني أن الرسالة مرفوضة.

### 4.8 المحاولات الثلاث: `deliver`

هذا قلب الميزة:

```ts
  const deliver: EmailService['deliver'] = async ({ id, to, template }, content) => {
    const lastAttempt = timing.waitsMs.length + 1;

    for (let attempt = 1; attempt <= lastAttempt; attempt += 1) {
      const reason = await attemptOnce(to, content);
      // No address in the log, and never the content.
      const details = { emailId: id, template, attempt };

      if (reason === null) {
        await markEmailSent(db, id, { attempts: attempt, sentAt: now() });
        logger.info(details, 'email sent');
        return;
      }

      const final = attempt === lastAttempt;
      await recordFailedAttempt(db, id, { attempts: attempt, reason, final });
      if (final) {
        logger.error({ ...details, reason }, 'email failed');
        throw new AppError('EMAIL_FAILED');
      }
      logger.warn({ ...details, reason }, 'email attempt failed');
      await sleep(timing.waitsMs[attempt - 1]);
    }
  };
```

الجزء الأول:

- `lastAttempt` تساوي 3: فترتا انتظار، وبعد كل فترة محاولة، إضافة إلى المحاولة الأولى.
- الحلقة `for` تبدأ من 1 وتنتهي عند 3.
- `reason` هي نتيجة المحاولة: `null` عند النجاح، أو سبب الفشل.
- `details` هي المعلومات التي نكتبها في السجل.

عند النجاح:

- `markEmailSent` تجعل الحالة `sent`، وتحفظ عدد المحاولات ووقت الإرسال. الدالة `now` تعيد الوقت الحالي.
- `return` تنهي الدالة كلها، فلا محاولات أخرى.

عند الفشل:

- `final` صحيحة إذا كانت هذه آخر محاولة.
- `recordFailedAttempt` تحفظ عدد المحاولات والسبب **فورًا**. إذا توقف الخادم فجأة، يبقى ما حدث محفوظًا.
- إذا كانت آخر محاولة، نرمي `AppError` بالرمز `EMAIL_FAILED`. ويحوّله الخادم إلى جواب بالحالة 503، أي «الخدمة غير متاحة مؤقتًا».
- وإلا ننتظر بـ `sleep`، ثم تعود الحلقة إلى محاولة جديدة.

**وإذا لم يكن الإيميل ضروريًا لإكمال العمل؟** رسالة «كلمة مرور جديدة» تُرسل بعد أن حُفظ كل شيء. لذلك تستخدم `notify`، وهي `deliver` نفسها لكنها لا ترمي خطأ. شرحها في القسم 4.9 من [`password-reset.md`](password-reset.md).

**لماذا المحاولة الأولى رقمها 1 وليس 0؟** لأننا نحفظ الرقم في قاعدة البيانات ونقرؤه في السجل. لكن القائمة `waitsMs` تبدأ من 0، ولذلك نكتب `attempt - 1`.

وهذه كتابة الفشل في `email-repository.ts`:

```ts
  await db
    .update(emails)
    .set({
      status: result.final ? 'failed' : 'pending',
      attempts: result.attempts,
      lastError: result.reason,
    })
    .where(eq(emails.id, id));
```

- `set` فيها القيم الجديدة.
- علامة الاستفهام مع النقطتين شرط قصير: إذا كانت `final` صحيحة فالحالة `failed`، وإلا تبقى `pending`.
- `where` مهمة جدًا: تغيّر هذا الصف وحده. دونها تتغير كل الصفوف.

### 4.9 كيف يبقى الرمز سريًا؟

الرمز مثل مفتاح مؤقت. من يعرفه يستطيع تأكيد الحساب، أو تعيين كلمة مرور جديدة له. لذلك لا يظهر إلا في الرسالة نفسها:

| المكان | كيف نحميه |
|---|---|
| جدول `emails` | الدالة `queue` لا تأخذ محتوى الرسالة أصلًا |
| العمود `last_error` | نحفظ سببًا قصيرًا يقبله `SAFE_REASON`، لا كلام خادم الإيميل |
| سجل الخادم | نكتب رقم الصف ونوع الرسالة ورقم المحاولة والسبب فقط |
| عنوان الرسالة | الرمز ليس فيه، لأن العناوين تظهر في إشعارات الهاتف |

**لماذا لا نحفظ رسالة الخطأ كاملة؟** لأن خادم الإيميل قد يعيد في رده جزءًا من رسالتنا، وفيها الرمز.

وهذا كل ما يدخل في السجل من `deliver` عند النجاح:

```ts
        // No address in the log, and never the content.
        const details = { emailId: id, template, attempt };
```

---

## 5. ماذا يحدث عند الفشل؟

### الحالة الأولى: فشل ثم نجاح

خادم الإيميل كان متوقفًا لحظة، ثم عاد.

| اللحظة | `status` | `attempts` | `last_error` | `sent_at` |
|---|---|---|---|---|
| بعد `queue` | `pending` | 0 | فارغ | فارغ |
| بعد فشل المحاولة 1 | `pending` | 1 | `ECONNREFUSED` | فارغ |
| بعد نجاح المحاولة 2 | `sent` | 2 | `ECONNREFUSED` | وقت الإرسال |

- `ECONNREFUSED` معناها أن الخادم رفض الاتصال، وغالبًا لأنه لا يعمل.
- بين المحاولتين ننتظر نصف ثانية.
- `last_error` يبقى بعد النجاح عن قصد، لنعرف لاحقًا لماذا احتجنا محاولتين.
- المستخدم لا يلاحظ شيئًا، إلا تأخيرًا قصيرًا.

### الحالة الثانية: ثلاث مرات فشل

خادم الإيميل متوقف تمامًا.

| اللحظة | `status` | `attempts` | `last_error` | `sent_at` |
|---|---|---|---|---|
| بعد `queue` | `pending` | 0 | فارغ | فارغ |
| بعد فشل المحاولة 1 | `pending` | 1 | `ECONNREFUSED` | فارغ |
| بعد فشل المحاولة 2 | `pending` | 2 | `ECONNREFUSED` | فارغ |
| بعد فشل المحاولة 3 | `failed` | 3 | `ECONNREFUSED` | فارغ |

بعدها ترمي `deliver` الخطأ `EMAIL_FAILED`، ويستطيع المستخدم أن يحاول من جديد مباشرة.

**وماذا لو توقف خادمنا نفسه أثناء الإرسال؟** يبقى الصف `pending`، ولا يكمله أحد. يطلب المستخدم رمزًا جديدًا. اخترنا هذا لأنه أبسط (القرار 137).

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

**الاختبار** كود يشغّل الكود الحقيقي، ثم يقارن النتيجة بما نتوقعه.

| الملف | ماذا يثبت |
|---|---|
| `code-email.test.ts` | النصوص والاتجاه صحيحان في اللغتين، والرمز ليس في العنوان |
| `account-exists-email.test.ts` | نص رسالة «لديك حساب بالفعل» واتجاهها في اللغتين |
| `password-reset-emails.test.ts` | نص رسالتي «لا يوجد حساب» و«كلمة مرور جديدة» واتجاههما في اللغتين |
| `invitation-email.test.ts` | نص رسالتي الدعوة في اللغتين، وHTML في نص كتبه مستخدم |
| `email-service.test.ts` | المحاولات، وتغيّر الصف، وسرية الرمز |
| `smtp-sender.test.ts` | رسالة حقيقية تصل إلى Mailpit، والوقت يُحترم |

### اختبار واحد بالتفصيل

نريد أن نثبت الحالة الأولى من القسم 5: فشل ثم نجاح. لا نستطيع أن نطلب من Mailpit أن يفشل مرة واحدة بالضبط، فنستخدم **مرسلًا مزيفًا** له الشكل نفسه:

```ts
function fakeSender(steps: (Error | null)[]): { sender: EmailSender; sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  let attempt = 0;
  return {
    sent,
    sender: {
      send: (message) => {
        const step = steps[attempt];
        attempt += 1;
        if (step === undefined) throw new Error('more attempts than expected');
        if (step !== null) return Promise.reject(step);
        sent.push(message);
        return Promise.resolve();
      },
    },
  };
}
```

- نعطيه قائمة خطوات، خطوة لكل محاولة.
- إذا كانت الخطوة خطأً، يفشل بها. هذا عمل `Promise.reject`.
- إذا كانت `null`، يحفظ الرسالة في القائمة `sent` وينجح. هذا عمل `Promise.resolve`.
- إذا حدثت محاولة زائدة لم نتوقعها، يرمي خطأ.

وهذا ممكن فقط لأن الخدمة تعتمد على الشكل `EmailSender`، لا على Nodemailer.

والآن الاختبار:

```ts
  it('tries again after a failure, and keeps the reason', async () => {
    await withCommits(database.pool, async () => {
      const { sender, sent } = fakeSender([new EmailSendError('ECONNREFUSED'), null]);
      const { error, row } = await run(sender);

      expect(error).toBeUndefined();
      expect(sent).toHaveLength(1);
      expect(row).toMatchObject({ status: 'sent', attempts: 2, lastError: 'ECONNREFUSED' });
      expect(row?.sentAt).toBeInstanceOf(Date);
    });
  });
```

- `it` تعرّف اختبارًا، والنص الأول اسمه.
- `withCommits` تعطينا قاعدة بيانات **الاختبار** فارغة، وتنظفها بعد الانتهاء. لا تلمس بياناتك.
- `fakeSender` نعطيها خطوتين: فشل، ثم نجاح.
- `run` دالة مساعدة في الملف نفسه. تستدعي `queue` ثم `deliver`، وتعيد الخطأ إن وُجد، والصف كما هو في قاعدة البيانات.

ثم أربعة توقعات تبدأ بـ `expect`:

1. لم يحدث خطأ في النهاية.
2. أُرسلت رسالة واحدة فقط، لا اثنتان.
3. الصف فيه `sent`، ومحاولتان، والسبب محفوظ.
4. وقت الإرسال مسجّل.

إذا حذف أحد حلقة المحاولات بالخطأ، يفشل هذا الاختبار فورًا.

**لماذا لا ينتظر الاختبار نصف ثانية؟** لأنه يستخدم أوقاتًا قصيرة:

```ts
const FAST: EmailTiming = { attemptMs: 1_000, waitsMs: [1, 1] };
```

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. قبل أن تبدأ، شغّل الخدمات:

```sh
docker compose up -d
```

هذا الأمر يعرض آخر 3 صفوف من جدول `emails`. سنستخدمه في التجارب، وهو يقرأ فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select template, status, attempts, last_error, sent_at from emails order by created_at desc limit 3"'
```

### التجربة 1: أرسل رسالة وشاهد الصف

```sh
npm run email:test -- ar
```

**ماذا ترى؟**

- في الـ terminal ثلاثة أسطر، في كل منها `"attempt":1` و`"msg":"email sent"`.
- في المتصفح على العنوان `http://localhost:8025` ثلاث رسائل عربية: واحدة فيها الرمز `123456`، ودعوتان. رابط الدعوة فيهما للعرض فقط، ولا يفتح شيئًا.
- في أمر عرض الصفوف: ثلاثة صفوف، في كل منها الحالة `sent`، و`attempts` يساوي 1.

**كيف تتراجع؟** احذف الرسائل من صفحة Mailpit. والصفوف التجريبية لا تضر إذا بقيت. وإذا أردت حذف كل الصفوف التجريبية:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "delete from emails where to_email = '\''test@example.com'\''"'
```

### التجربة 2: أوقف Mailpit وشاهد المحاولات الثلاث

> **انتبه:** إيقاف Mailpit يحذف كل الرسائل التي فيه، لأنه يحفظها مؤقتًا فقط.

```sh
docker compose stop mail
npm run email:test -- ar
```

**ماذا ترى؟**

- سطران فيهما `"msg":"email attempt failed"`، ثم سطر فيه `"msg":"email failed"`.
- في كل سطر `"reason":"ECONNREFUSED"`.
- بعدها يكتب npm أن الأمر فشل. هذا متوقع.
- في أمر عرض الصفوف: الحالة `failed`، و`attempts` يساوي 3.

لاحظ أن الأمر انتهى خلال ثوانٍ قليلة، لا 9. رفض الاتصال يحدث فورًا، فلا ننتظر إلا الفترتين القصيرتين.

**كيف تتراجع؟**

```sh
docker compose start mail
```

ثم أعد التجربة 1 لتتأكد أن الإرسال عاد يعمل.

### التجربة 3: غيّر رقمًا وشاهد اختبارًا يكشفه

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/email/email-service.ts
```

غيّر فترتي الانتظار إلى عُشر ثانية، ثم شغّل اختبارات الملف:

```sh
sed -i 's/waitsMs: \[500, 1_000\]/waitsMs: [100, 100]/' server/src/email/email-service.ts
npx vitest run --project server server/src/email/email-service.test.ts
```

**ماذا ترى؟** اختبار واحد يفشل، اسمه `makes 3 attempts and takes 9 seconds at worst`. ويكتب لك الفرق:

```text
expected 7700 to be 9000
```

الرقم 7700 هو ثلاث محاولات، كل منها 2500، مع فترتين من 100. الاختبار يحمي القرار 137 من تغيير غير مقصود.

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/email/email-service.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. لماذا نحفظ صف الإيميل ونعمل commit قبل الإرسال، ولا نرسل داخل الـ transaction؟
2. نجحت المحاولة الثانية. ما قيم `status` و`attempts` و`last_error`؟
3. ما عمل `AbortSignal`؟ وماذا قد يحدث دونه إذا كان خادم الإيميل لا يجيب؟
4. نريد خدمة إيميل حقيقية بدل Mailpit. ما الملف الجديد الذي نكتبه؟ وما الملف الذي لا يتغير؟
5. لماذا نحفظ `EENVELOPE 550` ولا نحفظ رسالة الخطأ كاملة؟

<br>
<br>

---

## الإجابات

1. إذا أرسلنا أولًا ثم أُلغيت الـ transaction، يصل رمز لا يعرفه الخادم. وإذا كان خادم الإيميل بطيئًا، تبقى الصفوف المقفلة مقفلة، وينتظر مستخدمون آخرون.
2. القيم هي `sent`، و2، وسبب فشل المحاولة الأولى. السبب يبقى عن قصد.
3. إشارة توقف المحاولة بعد ثانيتين ونصف. دونها ننتظر حدود Nodemailer نفسها، وهي أطول بكثير: 30 ثانية لأول رد من الخادم مثلًا.
4. نكتب ملفًا جديدًا بشكل `EmailSender`، مثل `smtp-sender.ts`. أما `email-service.ts` فلا يتغير، لأنه يعرف الشكل فقط. ويبقى أن نختار المرسل الجديد في المكان الذي نصنع فيه الخدمة.
5. رسالة الخطأ من خادم الإيميل قد تحتوي على جزء من رسالتنا، وفيها الرمز. السبب القصير يكفي لنفهم المشكلة، ولا يكشف شيئًا.
