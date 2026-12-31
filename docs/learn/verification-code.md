# كيف يعمل رمز التحقق في Loopline؟

> شرح تعليمي لآلية الرمز (المهمة 9، مع حدود المهمة 10). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-30. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

**قبله:** [`email.md`](email.md). هناك شرح `async` و`await` والـ transaction والـ commit وإرسال الرسالة نفسها، ولا نعيده هنا.
**بعده:** [`sign-up.md`](sign-up.md). هناك رحلة التسجيل كاملة، من النموذج إلى مستخدم داخل الموقع. ثم [`sign-in.md`](sign-in.md)، وفيه الدخول من جهاز جديد، و[`password-reset.md`](password-reset.md)، وفيه نسيان كلمة المرور.

---

## 1. ماذا تفعل الميزة؟

نريد أن نعرف أن الإيميل لصاحبه فعلًا. نرسل إليه رمزًا سريًا، ومن يكتب الرمز الصحيح يثبت أنه يقرأ هذا البريد.

آلية الرمز مسؤولة عن أربعة أشياء:

- **إنشاء** رمز عشوائي من 6 أرقام، صالح 10 دقائق.
- **تخزين** بصمته فقط، لا الرمز نفسه.
- **التحقق** مما يكتبه المستخدم، مع 5 محاولات خاطئة على الأكثر.
- **إعادة الإرسال** بعد 60 ثانية من آخر إرسال.

**ماذا يرى المستخدم؟**

| ما حدث | رمز الخطأ | حالة HTTP |
|---|---|---|
| الرمز صحيح | لا خطأ | 200 |
| الرمز خاطئ | `CODE_INVALID` | 400 |
| الرمز انتهى، أو استُخدم، أو وصل إلى 5 محاولات خاطئة | `CODE_EXPIRED` | 400 |
| طلب رمزًا جديدًا قبل 60 ثانية | `RESEND_TOO_SOON` | 429 |
| فشل إرسال الإيميل | `EMAIL_FAILED` | 503 |

الآلية نفسها تخدم الدخول من جهاز جديد وإعادة تعيين كلمة المرور أيضًا. لذلك هي منفصلة عن التسجيل.

> **الوضع الآن:** الميزة تعمل من المتصفح: صفحة التسجيل `/sign-up`، ثم صفحة الرمز `/sign-up/code`. وتستطيع تجربته من الـ terminal، كما في القسم 7.

---

## 2. رحلة رمز واحد

ثلاثة مصطلحات نحتاجها:

- **Hash:** بصمة لنص. النص نفسه يعطي البصمة نفسها دائمًا، ولا توجد طريقة مباشرة للرجوع من البصمة إلى النص.
- **HMAC:** بصمة يدخل في حسابها مفتاح سري. من لا يملك المفتاح لا يستطيع حسابها.
- **صاحب الرمز (owner):** الصف الذي ينتمي إليه الرمز. عند التسجيل هو محاولة التسجيل، لأن المستخدم غير موجود بعد. وعند الجهاز الجديد هو المستخدم. وعند إعادة تعيين كلمة المرور هو محاولة إعادة التعيين، لأن الإيميل قد لا يكون له حساب.

```mermaid
sequenceDiagram
    participant U as المستخدم
    participant S as verification-code-service
    participant D as قاعدة البيانات
    participant E as email-service
    U->>S: أريد رمزًا
    S->>D: قفل صف صاحب الرمز
    S->>D: إنهاء الرموز القديمة
    S->>D: حفظ بصمة الرمز الجديد وصف الإيميل
    Note over S,D: commit
    S->>E: إرسال الرسالة وفيها الرمز
    U->>S: كتابة الرمز
    S->>D: قفل صف صاحب الرمز
    S->>D: قراءة أحدث رمز
    alt البصمتان متطابقتان
        S->>D: حفظ وقت الاستخدام وتنفيذ ما بعد النجاح
    else مختلفتان
        S->>D: زيادة عدد المحاولات الخاطئة
    end
```

الخطوات بالكلمات:

1. يقفل الخادم صف صاحب الرمز، فلا يعمل طلبان له في اللحظة نفسها.
2. يتأكد أن 60 ثانية مرّت على آخر إرسال.
3. ينهي الرموز القديمة، وينشئ رمزًا جديدًا، ويحفظ بصمته.
4. بعد الـ commit يرسل الرسالة.
5. عندما يكتب المستخدم الرمز، يحسب الخادم بصمته ويقارنها بالمحفوظة.

---

## 3. الملفات

كلها في المجلد `server/src/modules/accounts/`:

| الملف | عمله | لماذا هو منفصل؟ |
|---|---|---|
| `verification-code-crypto.ts` | ينشئ الرمز، ويحسب بصمته، ويقارن بصمتين | حساب فقط، دون قاعدة بيانات، فيسهل اختباره |
| `verification-code-repository.ts` | يقرأ ويكتب في جدول `verification_codes`، ويقفل صف صاحب الرمز | كل كود قاعدة البيانات في مكان واحد |
| `verification-code-service.ts` | القواعد: متى نرسل، ومتى نقبل، ومتى نرفض | القواعد بعيدة عن SQL وعن HTTP |
| `limits.ts` | الأرقام، مثل 5 محاولات للرمز | كل الحدود أمامك في ملف واحد |

ومعها ملفا اختبار: `verification-code-crypto.test.ts` و`verification-code-service.test.ts`.

أهم أعمدة الجدول `verification_codes`:

| العمود | معناه |
|---|---|
| `sign_up_attempt_id` أو `user_id` أو `password_reset_attempt_id` | صاحب الرمز. واحد منها فقط ممتلئ، حسب `purpose` |
| `email_id` | الإيميل الذي حمل الرمز |
| `code_hash` | البصمة، لا الرمز |
| `failed_attempts` | عدد المحاولات الخاطئة |
| `expires_at` | متى تنتهي صلاحيته |
| `used_at` | متى استُخدم. فارغ إذا لم يُستخدم |

---

## 4. الكود بترتيب التشغيل

### 4.1 إنشاء الرمز: `generateCode`

```ts
/** `random` is a parameter only so a test can choose the number. */
export function generateCode(random: (min: number, max: number) => number = randomInt): string {
  // The upper limit itself is never drawn, so the largest code is 999999.
  return String(random(0, 1_000_000)).padStart(6, '0');
}
```

- `randomInt` دالة من Node.js تعطي رقمًا عشوائيًا **لا يمكن توقعه**. وهي من المكتبة `node:crypto` المخصصة للأسرار.
- علامة `=` بعد نوع `random` تعني قيمة افتراضية: إذا لم نعطِ الدالة شيئًا، تستخدم `randomInt`.
- الرقم من 0 إلى 999999، أي مليون احتمال.
- `padStart(6, '0')` تضيف أصفارًا في البداية حتى يصبح الطول 6. الرقم `4217` يصبح `004217`.

**لماذا الرمز نص وليس رقمًا؟** لأن الرقم `004217` يساوي `4217`، فتضيع الأصفار. وهذا يحدث كثيرًا: رمز من كل عشرة يبدأ بصفر.

### 4.2 البصمة: `hashCode`

```ts
export function hashCode({ secret, codeId, purpose, code }: HashInput): string {
  return createHmac('sha256', secret).update(`${codeId}:${purpose}:${code}`).digest('hex');
}
```

- `createHmac` تبدأ حساب HMAC. و`sha256` اسم طريقة الحساب.
- `secret` هو المفتاح السري `VERIFICATION_CODE_SECRET` من ملف `.env`. ليس في قاعدة البيانات.
- `update` تعطي النص الذي نريد بصمته.
- `digest('hex')` تعيد النتيجة: 64 حرفًا من 0 إلى 9 ومن a إلى f.

**لماذا نحتاج مفتاحًا سريًا؟** الرموز مليون فقط. إذا سُرقت قاعدة البيانات وفيها بصمات عادية، يحسب السارق بصمة كل رمز من المليون ويقارن، وينتهي سريعًا. مع HMAC يحتاج المفتاح أيضًا، وهو ليس في قاعدة البيانات (القرار 138).

**ولماذا يدخل `codeId` و`purpose` في النص؟**

- الرمز نفسه في صفين يعطي بصمتين مختلفتين.
- البصمة المنسوخة من صف إلى صف آخر لا تعمل.
- رمز التسجيل لا يعمل كرمز جهاز جديد.

### 4.3 المقارنة: `codeMatches`

```ts
export function codeMatches(storedHash: string, input: HashInput): boolean {
  const stored = Buffer.from(storedHash, 'hex');
  const given = Buffer.from(hashCode(input), 'hex');
  // Takes the same time wherever the first difference is, unlike ===. It throws when the lengths
  // differ, so that is checked first.
  return stored.length === given.length && timingSafeEqual(stored, given);
}
```

- لا نفك البصمة المحفوظة، لأن هذا غير ممكن. نحسب بصمة ما كتبه المستخدم، ثم نقارن البصمتين.
- `Buffer.from` تحوّل النص إلى bytes، لأن `timingSafeEqual` تقبل bytes.
- `===` قد تتوقف عند أول اختلاف. فرق الوقت الصغير قد يكشف كم حرفًا كان صحيحًا.
- `timingSafeEqual` تأخذ الوقت نفسه دائمًا، فلا تكشف شيئًا.

### 4.4 القفل أولًا: `lockOwner`

كل عملية على الرمز تبدأ بهذه الدالة. وهذا جزء التسجيل منها، في `verification-code-repository.ts`:

```ts
    case 'sign_up': {
      const [row] = await tx
        .select({ email: signUpAttempts.email, locale: signUpAttempts.locale })
        .from(signUpAttempts)
        .where(eq(signUpAttempts.id, owner.signUpAttemptId))
        .for('update');
      return row;
    }
```

- `select` تقرأ الإيميل واللغة من صف محاولة التسجيل.
- `.for('update')` تصبح `FOR UPDATE` في SQL. معناها: اقرأ الصف و**اقفله** حتى تنتهي الـ transaction.
- إذا طلب غيرنا القفل نفسه، ينتظر حتى ننتهي.

سنرى فائدة القفل في القسم 4.8.

**لماذا نقفل صف صاحب الرمز، لا صف الرمز؟** لأن الرمز الأول غير موجود بعد. لا يمكن قفل صف غير موجود.

### 4.5 هل يجب الانتظار؟ `resendWaitSeconds`

```ts
/** Whole seconds until a new code may be sent, rounded up. 0 when it is allowed now. */
function resendWaitSeconds(newest: NewestCode | undefined, now: Date): number {
  if (newest === undefined) return 0;
  // A used code is finished, and a failed email never arrived: neither makes the user wait.
  if (newest.usedAt !== null || newest.emailStatus === 'failed') return 0;
  // Not sent yet: another request is sending it now, or the server stopped in the middle.
  const sentAt = newest.emailSentAt ?? newest.createdAt;
  const waitMs = sentAt.getTime() + RESEND_AFTER_SECONDS * 1_000 - now.getTime();
  return Math.max(0, Math.ceil(waitMs / 1_000));
}
```

الدالة تعيد عدد الثواني الباقية، أو صفرًا إذا كان الإرسال مسموحًا الآن:

- لا يوجد رمز سابق: لا انتظار.
- الرمز السابق استُخدم، أو فشل إيميله: لا انتظار. المستخدم لا يُعاقَب على عطل ليس منه.
- غير ذلك: 60 ثانية من وقت الإرسال. وإذا لم يكن وقت الإرسال معروفًا بعد، فمن وقت إنشاء الرمز.
- `Math.ceil` تقرّب إلى الأعلى. إذا بقي جزء من ثانية، نقول ثانية واحدة، فلا يضغط المستخدم الزر مبكرًا.
- `Math.max(0, ...)` تمنع رقمًا سالبًا إذا مرّ الوقت.

### 4.6 تجهيز الرمز: `prepareCode`

هذه الدالة تعمل داخل transaction. الجزء الأول يقرر:

```ts
    const resendInSeconds = resendWaitSeconds(await findNewestCode(tx, owner), now);
    if (resendInSeconds > 0) return { status: 'recently_sent', resendInSeconds };

    await checkAddressLimits(tx, owner.purpose, recipient.email, now);

    await expireOpenCodes(tx, owner, now);
```

- إذا أُرسل رمز منذ أقل من 60 ثانية، نتوقف ولا نحفظ شيئًا. الرمز السابق ما زال يعمل.
- `checkAddressLimits` تمنع إرسال رسائل كثيرة إلى عنوان واحد. لرسائل التسجيل عدد، ولرموز الجهاز الجديد عدد، ولرسائل إعادة تعيين كلمة المرور عدد. شرحها في [`sign-up.md`](sign-up.md).
- `expireOpenCodes` تنهي الرموز القديمة.

وهكذا تنتهي الرموز القديمة:

```ts
/** `used_at` stays empty: it means that somebody really used the code. */
export async function expireOpenCodes(tx: Tx, owner: CodeOwner, now: Date): Promise<void> {
  await tx
    .update(verificationCodes)
    .set({ expiresAt: now })
    .where(
      and(ownedBy(owner), isNull(verificationCodes.usedAt), gt(verificationCodes.expiresAt, now)),
    );
}
```

- نجعل وقت الانتهاء «الآن»، ولا نحذف الصف.
- الشروط الثلاثة: الرمز لهذا الصاحب، ولم يُستخدم، ولم ينتهِ بعد. `gt` اختصار لـ «أكبر من».
- لا نلمس `used_at`، لأن معناه أن شخصًا استخدم الرمز فعلًا.

الجزء الثاني ينشئ ويحفظ:

```ts
    const code = generateCode();
    // Made here and not by the table's default, because the hash needs it.
    const id = randomUUIDv7();
    const { to, template, content } = await writeMessage(tx, owner, recipient, code);
    const email = await emailService.queue(tx, { to, template });
    await insertCode(tx, {
      ...owner,
      id,
      emailId: email.id,
      codeHash: hashCode({ secret, codeId: id, purpose: owner.purpose, code }),
      createdAt: now,
      expiresAt: new Date(now.getTime() + CODE_VALID_MINUTES * 60_000),
    });

    return { status: 'ready', email, content };
```

- `randomUUIDv7` تنشئ معرّف الصف. نحتاجه قبل الحفظ لأنه يدخل في البصمة.
- `writeMessage` تكتب نص الرسالة. الرمز موجود داخل `content` فقط.
- `queue` تحفظ صف الإيميل. شرحها في [`email.md`](email.md).
- `insertCode` تحفظ البصمة ووقت الانتهاء. لاحظ أن المتغير `code` نفسه لا يُحفظ.
- 60000 ميلي ثانية هي دقيقة، و`CODE_VALID_MINUTES` تساوي 10.

### 4.7 إعادة الإرسال: `resendCode`

الزر «إعادة إرسال الرمز» يصل إلى هنا:

```ts
    resendCode: async (owner) => {
      const prepared = await db.transaction((tx) => prepareCode(tx, owner));
      if (prepared.status === 'recently_sent') {
        throw new AppError('RESEND_TOO_SOON', { retryAfterSeconds: prepared.resendInSeconds });
      }
      return sendPreparedCode(prepared);
    },
```

- السطر الأول يجهّز الرمز ويحفظه. عندما ينتهي، يكون الـ commit قد حدث.
- إذا كان الوقت مبكرًا، نرمي `RESEND_TOO_SOON` ومعه عدد الثواني الباقية.
- وإلا نرسل. وبعد النجاح يأخذ المتصفح `resendInSeconds: 60`، فيبدأ العدّ.

**لماذا نرسل الثواني لا الساعة؟** لأن ساعة جهاز المستخدم قد تكون خاطئة. «بقي 42 ثانية» صحيحة على أي جهاز.

### 4.8 طلبات في اللحظة نفسها

ضغط المستخدم الزر مرتين بسرعة، فوصل طلبان معًا. دون قفل قد يحدث هذا:

1. الطلب الأول يقرأ: مرّت 60 ثانية، الإرسال مسموح.
2. الطلب الثاني يقرأ الشيء نفسه.
3. الاثنان يرسلان. تصل رسالتان، والرمز في إحداهما لا يعمل.

هذا اسمه **race condition**: النتيجة تتغير حسب من يصل أولًا. والقفل يحل المشكلة:

```mermaid
sequenceDiagram
    participant A as الطلب الأول
    participant D as صف محاولة التسجيل
    participant B as الطلب الثاني
    A->>D: قفل
    B->>D: قفل
    Note over B,D: ينتظر
    A->>D: حفظ رمز جديد ثم commit
    D-->>B: القفل لك الآن
    B->>D: قراءة أحدث رمز
    Note over B: أُرسل قبل لحظة، إذن RESEND_TOO_SOON
```

وهناك تفصيل صغير ومهم في بداية `prepareCode`:

```ts
    const recipient = await lockOwner(tx, owner);
    if (recipient === undefined) throw new Error('the owner of the code does not exist');
    // Always after the owner's lock, never before it, so two requests cannot block each other.
    if (owner.purpose !== 'new_device') await lockAddress(tx, recipient.email);
    const now = clock();
```

- نقرأ الساعة **بعد** القفل. الطلب الذي انتظر يقرر بالوقت الحالي، لا بوقت قديم.
- يوجد قفل ثانٍ على عنوان الإيميل، ويأتي دائمًا بعد الأول. إذا أخذ طلبان قفلين بترتيب مختلف، فقد ينتظر كل منهما الآخر إلى أن توقف قاعدة البيانات أحدهما. هذا اسمه **deadlock**. الترتيب الثابت يمنعه.

### 4.9 التحقق: `verifyCode`

الدالة تأخذ الرمز، وتأخذ أيضًا دالة اسمها `onSuccess`، وفيها ما يجب فعله عند النجاح. في التسجيل هي إنشاء المستخدم.

أولًا نرفض الرمز الذي لم يعد صالحًا:

```ts
        const newest = await findNewestCode(tx, owner);
        if (
          newest === undefined ||
          newest.usedAt !== null ||
          now >= newest.expiresAt ||
          newest.failedAttempts >= limits.wrongTriesPerCode
        ) {
          return { ok: false, error: 'CODE_EXPIRED' } as const;
        }
```

- نقرأ **أحدث** رمز فقط. الرمز القديم المستبدل يُعامل كرمز خاطئ.
- علامتا `||` تعنيان «أو». يكفي سبب واحد للرفض: لا رمز، أو استُخدم، أو انتهى وقته، أو وصل إلى 5 محاولات.
- `as const` تخبر TypeScript أن القيمة ثابتة كما هي، لا أي نص.

ثم نقارن:

```ts
        if (
          !codeMatches(newest.codeHash, { secret, codeId: newest.id, purpose: owner.purpose, code })
        ) {
          const failedAttempts = newest.failedAttempts + 1;
          await saveFailedAttempts(tx, newest.id, failedAttempts);
          // After the last attempt "try again" would be false: only a new code helps.
          const dead = failedAttempts >= limits.wrongTriesPerCode;
          return { ok: false, error: dead ? 'CODE_EXPIRED' : 'CODE_INVALID' } as const;
        }
```

- إذا كان الرمز خاطئًا، نزيد العدد ونحفظه.
- المحاولة الخامسة تعيد `CODE_EXPIRED` مباشرة. لو قلنا «حاول مرة أخرى» لكان هذا غير صحيح، لأن الرمز انتهى.

وأخيرًا النجاح:

```ts
        await markCodeUsed(tx, newest.id, now);
        return { ok: true, value: await onSuccess(tx) } as const;
      });

      if (!result.ok) throw new AppError(result.error);
      return result.value;
```

- `markCodeUsed` تحفظ وقت الاستخدام، فلا يعمل الرمز مرة ثانية.
- `onSuccess` تعمل في **الـ transaction نفسها**. إذا فشل إنشاء المستخدم، يُلغى الاستخدام أيضًا، ويبقى الرمز صالحًا.
- السطر `});` هو نهاية الـ transaction. ما بعده يحدث بعد الـ commit.

**لماذا نعيد الخطأ من داخل الـ transaction، ثم نرميه خارجها؟** لأن رمي خطأ داخلها يلغي كل ما كُتب فيها، ومنه عدد المحاولات الخاطئة. عندها يبقى العدد صفرًا دائمًا، ويستطيع أحد أن يجرب بلا نهاية.

---

## 5. ماذا يحدث عند الفشل؟

### الحالة الأولى: خمس محاولات خاطئة

| المحاولة | `failed_attempts` بعدها | الجواب |
|---|---|---|
| 1 | 1 | `CODE_INVALID` |
| 2 | 2 | `CODE_INVALID` |
| 3 | 3 | `CODE_INVALID` |
| 4 | 4 | `CODE_INVALID` |
| 5 | 5 | `CODE_EXPIRED` |
| 6، ولو بالرمز الصحيح | 5 | `CODE_EXPIRED` |

من يخمّن له 5 فرص من مليون. ثم يحتاج رمزًا جديدًا، والرموز الجديدة محدودة أيضًا.

### الحالة الثانية: فشل إرسال الإيميل

- يأخذ المستخدم `EMAIL_FAILED`، ويستطيع أن يعيد المحاولة فورًا دون انتظار 60 ثانية.
- الرمز الأول يبقى صالحًا إلى أن يُطلب غيره، لأن الإيميل قد يصل متأخرًا.

### الحالة الثالثة: توقف الخادم بين الحفظ والإرسال

- الصف محفوظ، والإيميل `pending`، ولم تصل رسالة.
- ينتظر المستخدم 60 ثانية من وقت إنشاء الرمز، ثم يطلب رمزًا جديدًا.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

معنى الاختبار و`expect` و`withCommits` مشروح في القسم 6 من [`email.md`](email.md).

| الملف | ماذا يثبت |
|---|---|
| `verification-code-crypto.test.ts` | الأصفار تبقى، والبصمة تتغير مع أي جزء من المدخلات |
| `verification-code-service.test.ts` | كل خطأ، والأوقات بالميلي ثانية، والطلبات المتزامنة، وسرية الرمز |

الاختبارات لا تنتظر 10 دقائق حقيقية. الخدمة تأخذ الساعة `now` من الخارج، فيعطيها الاختبار ساعة يحركها بيده بالدالة `advance`.

### اختبار واحد بالتفصيل

نريد أن نثبت القسم 4.8: طلبان معًا يرسلان رمزًا واحدًا.

```ts
  it('sends one new code for two resends', async () => {
    await inWorld(async ({ service, owner, sent, firstCode, advance }) => {
      await firstCode();
      advance(MINUTE);
      const resend = () => service.resendCode(owner);
      const results = await together(owner, [resend, resend]);

      expect(summary(results)).toEqual(['RESEND_TOO_SOON', 'ok']);
      expect(sent).toHaveLength(2);
```

- `inWorld` تجهّز كل شيء: قاعدة بيانات اختبار فارغة، ومحاولة تسجيل، ومرسل إيميل مزيف.
- `firstCode` ترسل الرمز الأول، ثم نحرك الساعة دقيقة، فيصبح الإرسال مسموحًا.
- `together` تشغّل الطلبين معًا.
- النتيجة: طلب نجح، وطلب أخذ `RESEND_TOO_SOON`.
- في `sent` رسالتان: الأولى من `firstCode`، وواحدة فقط من الطلبين.

**كيف نضمن أن الطلبين التقيا فعلًا؟** لا نعتمد على الحظ. `together` تقفل الصف أولًا، ثم تشغّل الطلبين، ثم تسأل PostgreSQL حتى يقول إن الاثنين ينتظران. عندها فقط تفتح القفل.

إذا حذف أحد القفل بالخطأ، لا ينتظر أي طلب، ويفشل الاختبار.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. تحتاج الخدمات والخادم. شغّل الخادم في terminal منفصل واتركه يعمل:

```sh
docker compose up -d
npm run dev
```

`curl` برنامج يرسل طلب HTTP من الـ terminal. في الأوامر التالية:

- `-c` تحفظ الـ cookies في ملف، و`-b` ترسلها منه.
- `-d` هي البيانات التي نرسلها.

هذا الأمر يعرض رموز التجربة، وهو يقرأ فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select left(c.code_hash, 12) as code_hash, c.failed_attempts, c.expires_at, c.used_at
from verification_codes c
join sign_up_attempts a on a.id = c.sign_up_attempt_id
where a.email = 'learn-code@example.com'
order by c.created_at;
SQL
```

الأسطر بين `<<'SQL'` و`SQL` هي ما نرسله إلى `psql`، برنامج PostgreSQL للأوامر.

### التجربة 1: أنشئ رمزًا وانظر إلى بصمته

> **هذا الأمر يغيّر البيانات:** يضيف محاولة تسجيل ورمزًا وصف إيميل في قاعدة بيانات التطوير، ورسالة في Mailpit. التراجع في آخر التجربة 3.

```sh
curl -s -c /tmp/loopline-code.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","email":"learn-code@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
```

**ماذا ترى؟**

- الجواب `{"resendInSeconds":60}`.
- في المتصفح على العنوان `http://localhost:8025` رسالة فيها الرمز.
- في أمر العرض صف واحد: أول 12 حرفًا من البصمة، ولا أثر للرمز نفسه.

### التجربة 2: اكتب رمزًا خاطئًا خمس مرات

> **هذا الأمر يغيّر البيانات:** يزيد `failed_attempts` ويُنهي رمز التجربة 1.

```sh
for n in 1 2 3 4 5; do
  curl -s -b /tmp/loopline-code.txt -H 'Content-Type: application/json' \
    -d '{"code":"000000"}' http://127.0.0.1:3000/api/auth/sign-up/verify
  echo
done
```

**ماذا ترى؟**

- أربعة أجوبة فيها `CODE_INVALID`، ثم جواب فيه `CODE_EXPIRED`.
- في أمر العرض: `failed_attempts` يساوي 5.
- الرمز الصحيح من الرسالة لا يعمل الآن أيضًا.

### التجربة 3: طلبان في اللحظة نفسها

انتظر حتى تمر 60 ثانية على التجربة 1.

> **هذا الأمر يغيّر البيانات:** يضيف رمزًا جديدًا وصف إيميل، ورسالة في Mailpit.

```sh
for n in 1 2; do
  curl -s -b /tmp/loopline-code.txt -X POST -w '\n' \
    http://127.0.0.1:3000/api/auth/sign-up/resend &
done
wait
```

علامة `&` تشغّل الأمر دون انتظار نهايته، فيخرج الطلبان معًا. و`wait` تنتظر الاثنين.

**ماذا ترى؟**

- جواب فيه `{"resendInSeconds":60}`، وجواب فيه `RESEND_TOO_SOON`. الترتيب قد يختلف.
- في Mailpit رسالة جديدة واحدة، لا اثنتان.
- في أمر العرض صفان، ولكل منهما بصمة مختلفة.

**كيف تتراجع عن التجارب الثلاث؟** هذا الأمر يحذف بيانات `learn-code@example.com` فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
begin;
delete from verification_codes where sign_up_attempt_id in
  (select id from sign_up_attempts where email = 'learn-code@example.com');
delete from emails where to_email = 'learn-code@example.com';
delete from sign_up_attempts where email = 'learn-code@example.com';
commit;
SQL
rm /tmp/loopline-code.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit.

### التجربة 4: احذف الأصفار وشاهد اختبارًا يكشفك

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/accounts/verification-code-crypto.ts
```

> **هذا الأمر يغيّر ملف كود:** يحذف `padStart`.

```sh
sed -i "s/\.padStart(6, '0')//" server/src/modules/accounts/verification-code-crypto.ts
npx vitest run --project server server/src/modules/accounts/verification-code-crypto.test.ts
```

**ماذا ترى؟** اختباران يفشلان: `keeps the zeros at the start` و`always has 6 digits, and is not always the same`. والأول يكتب لك الفرق:

```text
expected '4217' to be '004217'
```

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/accounts/verification-code-crypto.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. سُرقت قاعدة البيانات وحدها. لماذا لا يستطيع السارق معرفة الرموز بتجربة المليون احتمال؟
2. كتب المستخدم رمزًا خاطئًا 5 مرات، ثم وجد الرمز الصحيح وكتبه. ماذا يحدث؟
3. لماذا لا نرمي `CODE_INVALID` من داخل الـ transaction؟
4. لماذا نقرأ الساعة بعد القفل، لا قبله؟
5. فشل إرسال الإيميل. كم ثانية ينتظر المستخدم قبل المحاولة التالية؟ ولماذا؟

<br>
<br>

---

## الإجابات

1. لأن البصمة HMAC، ويدخل في حسابها المفتاح `VERIFICATION_CODE_SECRET`، وهو في `.env` لا في قاعدة البيانات. دونه لا يستطيع حساب أي بصمة ليقارن.
2. يأخذ `CODE_EXPIRED`. الرمز انتهى مع المحاولة الخامسة، ويحتاج رمزًا جديدًا.
3. لأن الخطأ داخل الـ transaction يلغي كل كتاباتها، ومنها زيادة `failed_attempts`. فيصبح التخمين بلا حد.
4. لأن الطلب قد ينتظر القفل مدة. إذا قرأ الساعة قبله، يقرر بوقت قديم.
5. صفر. الرسالة لم تصل، والعطل ليس من المستخدم.
