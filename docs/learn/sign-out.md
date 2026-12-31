# كيف يخرج المستخدم من Loopline؟

> شرح تعليمي لتسجيل الخروج، من الزر إلى الخادم (المهمة 15). الكود المعروض هنا منسوخ من المشروع كما كان في 2026-12-30. إذا تغيّر الكود لاحقًا، فالملفات نفسها هي المرجع.

**كيف تقرأ هذا الملف:** اقرأ الأقسام 1 و2 و3 أولًا لتأخذ الصورة العامة. ثم افتح ملفات الكود بجانب القسم 4.

**قبله:** ملفان نعتمد عليهما هنا، ولا نعيد ما فيهما:

- [`sign-up.md`](sign-up.md): الـ cookies، والـ token، والجلسة، وفحص مصدر الطلب.
- [`sign-in.md`](sign-in.md): الجهاز المعروف، و`RequireUser`، ونهاية الجلسة في الواجهة.

أما `useMutation` فشرحها في القسم 4.4 من [`sign-up-pages.md`](sign-up-pages.md).

---

## 1. ماذا تفعل الميزة؟

المستخدم يضغط الدائرة التي فيها أول حرف من اسمه، ثم «تسجيل الخروج». بعدها يحتاج هذا المتصفح إلى كلمة المرور من جديد.

الميزة مسؤولة عن:

- إغلاق جلسة **هذا المتصفح وحده**، في الخادم.
- إبقاء الجهاز معروفًا، فلا يحتاج الدخول التالي رمزًا.
- نسيان كل ما حمّلته الصفحة، حتى لا يراه الشخص التالي.
- إخراج باقي الـ tabs المفتوحة في المتصفح نفسه.
- قول الحقيقة: إذا فشل الخروج، لا تقول الصفحة إنه نجح.

لها عنوان API واحد: `POST /api/auth/sign-out`. لا يأخذ بيانات، وجوابه `{}`.

> **الوضع الآن:** في القائمة عنصران: «الملف الشخصي»، وهو رابط إلى صفحة الملف الشخصي، ثم «تسجيل الخروج». هذا الملف عن الثاني فقط.

---

## 2. الرحلة من الزر إلى صفحة الدخول

```mermaid
sequenceDiagram
    actor U as المستخدم
    participant T as هذا الـ tab
    participant S as الخادم
    participant D as قاعدة البيانات
    participant O as الـ tabs الأخرى
    U->>T: تسجيل الخروج
    T->>S: POST /api/auth/sign-out + cookie الجلسة
    S->>D: كتابة revoked_at في صف الجلسة
    S-->>T: حذف cookie الجلسة + {}
    T->>O: خرج هذا المستخدم
    T->>T: نسيان البيانات وفتح /sign-in
    O->>O: نسيان البيانات وفتح /sign-in
```

الخطوات بالكلمات:

1. يرسل الـ tab الطلب، ويتغير نص الزر إلى «جارٍ تسجيل الخروج…». لا يتغير شيء آخر بعد.
2. يلغي الخادم الجلسة في قاعدة البيانات، ثم يطلب من المتصفح حذف الـ cookie.
3. بعد الجواب الناجح **فقط**، ينسى الـ tab بيانات المستخدم، ويخبر الـ tabs الأخرى.
4. تُفتح صفحة الدخول فارغة، دون رسالة.

---

## 3. الملفات

| الملف | عمله |
|---|---|
| `server/src/modules/accounts/auth-routes.ts` | عنوان الخروج: يغلق الجلسة ويحذف الـ cookies |
| `server/src/modules/accounts/session-service.ts` | الدالة `endSession` التي تلغي الجلسة |
| `web/src/features/accounts/account-menu.tsx` | الدائرة والقائمة والزر |
| `web/src/features/accounts/use-sign-out.ts` | الطلب، وما يحدث بعد نجاحه |
| `web/src/features/accounts/session.ts` | الدالة `leaveSession` التي تنسى المستخدم |
| `web/src/features/accounts/other-tabs.ts` | الرسالة بين الـ tabs |
| `web/src/components/app-frame.tsx` | مكان القائمة، ورسالة الخطأ في أعلى الصفحة |

**انتبه:** يوجد `endSession` في الخادم و`endSession` في الواجهة. الأولى تلغي الجلسة. والثانية تعمل عندما **نكتشف** أن الجلسة انتهت، وشرحها في [`sign-in.md`](sign-in.md).

---

## 4. الكود بترتيب التشغيل

### 4.1 الزر: `account-menu.tsx`

```tsx
          <DropdownMenu.Item
            // Not `disabled`: that would lose the keyboard focus.
            aria-disabled={signOut.isPending}
            onSelect={(event) => {
              // Stay open and say "Signing out…" until the answer is here.
              event.preventDefault();
              send();
            }}
```

- `DropdownMenu` قائمة جاهزة من مكتبة **Radix UI**. تعطينا ما يصعب كتابته: الفتح والإغلاق، والتنقل بلوحة المفاتيح، والزر Escape.
- `onSelect` تعمل عند الضغط بالفأرة أو بالزر Enter.
- القائمة تُغلق وحدها عادةً بعد الاختيار. `preventDefault` تمنع ذلك، فيرى المستخدم أن الطلب يعمل الآن.

والدالة `send` تمنع الطلب الثاني عند الضغط مرتين، كما في نموذج التسجيل.

### 4.2 الطلب: `use-sign-out.ts`

```ts
    mutationFn: () =>
      apiRequest(signOutResponseSchema, '/api/auth/sign-out', { method: 'POST', userId: null }),
    onSuccess: async (_answer, user) => {
      tellOtherTabs(user.id);
      // The next person in this tab must not get it.
      if (!toAnswerInvitation) forgetInvitation();
      await leaveSession(queryClient, user.id);
      if (toAnswerInvitation) return;
      // Most pages leave by themselves (RequireUser). The not-found page does not.
      await navigate('/sign-in', { replace: true });
    },
```

- لا نرسل من هو المستخدم. الخادم يعرفه من الـ cookie. لذلك `userId` هنا `null`.
- كل شيء مهم داخل `onSuccess`، أي بعد جواب الخادم.
- `forgetInvitation` تنسى رابط الدعوة المفتوحة، حتى لا يراها الشخص التالي. و`toAnswerInvitation` حالة واحدة فقط: من يخرج ليدخل بالإيميل المدعو، فتبقى دعوته.
- `tellOtherTabs` و`leaveSession` نشرحهما في القسمين 4.4 و4.5.

**لماذا لا نخرج في الواجهة فورًا، ثم نرسل الطلب؟** لأن الـ cookie فيها `httpOnly`، فكود الصفحة لا يستطيع حذفها. الخادم وحده يستطيع. لو فتحنا صفحة الدخول ثم فشل الطلب، لظن المستخدم أنه خرج، وتحديث واحد للصفحة يعيده إلى حسابه. وهذا خطر على جهاز مشترك.

### 4.3 الخادم: إغلاق جلسة واحدة

```ts
  // No requireUser: whoever has no session any more wanted exactly that (D146).
  router.post('/sign-out', async (req, res) => {
    const token = readAuthCookie(req, 'loopline_session');
    if (token !== undefined) await sessions.endSession(token);
    // After saving: without the cookie, nobody could try again to close the session. The device
    // cookie stays, so signing in here needs no code.
    cookies.clear(res, 'loopline_session');
    // An unfinished attempt would show its email to the next person.
    cookies.clear(res, 'loopline_sign_up');
    cookies.clear(res, 'loopline_sign_in');
    cookies.clear(res, 'loopline_password_reset');
    res.json({} satisfies SignOutResponse);
  });
```

و`endSession` تستدعي `revokeSession` من `session-repository.ts`:

```ts
  await tx
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)));
```

**لماذا هذا المتصفح وحده؟** لكل متصفح جلسته، ولكل جلسة token مختلف. الشرط هو بصمة token **هذا** المتصفح، فلا يتغير إلا صف واحد. هاتفك يبقى داخل الموقع.

**لماذا لا يكفي حذف الـ cookie؟** لأن الـ token قد يكون منسوخًا في مكان آخر. حذف الـ cookie ينظف هذا المتصفح فقط. أما `revoked_at` فتجعل الـ token نفسه لا يفتح شيئًا، أينما كان. ونحن لا نحذف الصف، بل نكتب فيه متى أُغلق.

**لماذا نحفظ أولًا، ثم نحذف الـ cookie؟** إذا فشلت قاعدة البيانات، ترمي `endSession` خطأ، فلا نصل إلى سطور الحذف. يبقى الـ token في المتصفح، وتنجح إعادة المحاولة. لو حذفنا أولًا، لبقيت جلسة مفتوحة لا يستطيع أحد إغلاقها.

**ومن لا جلسة له؟** يأخذ النجاح نفسه. هو أراد أن يكون خارج الموقع، وهو كذلك. وهذا يفيد في حالة مهمة: نجح الخروج، لكن الجواب ضاع في الطريق. يضغط المستخدم مرة ثانية، فيرى النجاح لا خطأ.

**ولماذا يبقى الجهاز معروفًا؟** لاحظ الـ cookie التي **لا** نحذفها: `loopline_device`.

- هي تقول إن هذا المتصفح أكّده صاحبه برمز. والخروج لا يغيّر ذلك.
- لا تُدخل أحدًا وحدها. الشخص التالي على الجهاز يحتاج كلمة مرورك.
- لو حذفناها، لاحتجت رمزًا من بريدك بعد كل خروج. ولخسر الأشخاص الآخرون على هذا المتصفح جهازهم المعروف أيضًا، لأنها cookie واحدة للجميع.

### 4.4 نسيان المستخدم: `leaveSession`

```ts
export async function leaveSession(queryClient: QueryClient, userId: string): Promise<void> {
  if (signedInUser(queryClient)?.id !== userId) return;
  // A "who am I?" that was sent before would answer with the user again.
  await queryClient.cancelQueries({ queryKey: CURRENT_USER_KEY });
  if (signedInUser(queryClient)?.id !== userId) return;
  forgetLoadedData(queryClient);
  queryClient.setQueryData(HAD_USER_KEY, true);
  queryClient.setQueryData(CURRENT_USER_KEY, null);
}
```

1. إذا كان الـ tab لشخص آخر، لا نفعل شيئًا.
2. نلغي أي سؤال «من أنا؟» ما زال ينتظر. لو وصل جوابه متأخرًا، لأعاد المستخدم إلى الصفحة.
3. نفحص مرة ثانية، لأن المستخدم قد يتغير أثناء `await`.
4. ننسى كل البيانات، ثم نجعل المستخدم `null`، فيفتح `RequireUser` صفحة الدخول.

الفرق عن نهاية الجلسة في [`sign-in.md`](sign-in.md): لا نكتب علامة «انتهت جلستك». المستخدم هو من طلب الخروج، فلا نخبره بما يعرفه.

و`HAD_USER_KEY` علامة تقول: كان هنا شخص وخرج. بسببها لا تتذكر صفحة الدخول أي صفحة كانت مفتوحة، فلا يصل الشخص التالي إلى صفحة من خرج، ولو ضغط زر الرجوع. الشرح في القسم 4.10 من [`sign-in.md`](sign-in.md).

### 4.5 الـ tabs الأخرى: `other-tabs.ts`

الـ cookie واحدة للمتصفح كله، فالخروج في tab يُخرج الجميع من ناحية الخادم. لكن الـ tab الآخر لا يعرف ذلك، وتبقى بيانات المستخدم ظاهرة فيه. لذلك نخبره:

```ts
export function tellOtherTabs(userId: string): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(userId);
  channel.close();
}
```

**BroadcastChannel** قناة داخل المتصفح. كل صفحات موقعنا التي تستمع إلى الاسم نفسه تصل إليها الرسالة فورًا، دون خادم. ولا تصل إلى متصفح آخر، ولا إلى نافذة خاصة.

والاستماع يبدأ في `app.tsx`، فيعمل في كل الصفحات:

```tsx
  useEffect(
    () => listenToOtherTabs((userId) => void leaveSession(queryClient, userId)),
    [queryClient],
  );
```

`listenToOtherTabs` تعيد دالة تغلق القناة، فتصبح هي الـ cleanup.

وفي الملف نفسه قناة ثانية، لإعادة تعيين كلمة المرور. الفرق بينهما في القسم 4.10 من [`password-reset.md`](password-reset.md).

**لماذا نرسل معرّف المستخدم؟** تخيل أن سارة خرجت من tab، ودخل عمر بسرعة. إذا وصلت الرسالة إلى tab صار لعمر، يجب ألا تُخرجه. الشرط الأول في `leaveSession` يقارن المعرّف، ويتجاهلها.

**وإذا لم تصل الرسالة؟** قد يوقف المتصفح tab قديمًا مثلًا. عندما تعود إليه، يسأل الخادم «من أنا؟»، ويكتشف أن الجلسة انتهت. فيخرج أيضًا، لكن مع رسالة «انتهت جلستك».

---

## 5. ماذا يحدث عند الفشل؟

| ماذا حدث | ماذا يرى المستخدم؟ | هل الجلسة مفتوحة؟ |
|---|---|---|
| لا اتصال بالإنترنت | يبقى في صفحته، مع رسالة خطأ | نعم |
| عطل في قاعدة البيانات، `INTERNAL` | الشيء نفسه | نعم، والـ cookie باقية |
| نجح الخروج، وضاع الجواب | الشيء نفسه، وإعادة المحاولة تنجح | لا |
| الجلسة منتهية من قبل | صفحة الدخول، كأي خروج | لا |
| موقع آخر أرسل الطلب | لا شيء، فالجواب `FORBIDDEN` | نعم |

### مثال: انقطع الإنترنت

| اللحظة | ما حدث |
|---|---|
| 1 | تضغط «تسجيل الخروج»، والاتصال مقطوع |
| 2 | يفشل الطلب فورًا بسبب `networkMode: 'always'`. دونها ينتظر الطلب، ثم يُخرجك فجأة عندما يعود الاتصال |
| 3 | تُغلق القائمة، وتظهر في أعلى الصفحة: «تعذّر تسجيل الخروج. قد تكون ما زلت داخل الموقع. حاول مرة أخرى.» |
| 4 | الـ tabs الأخرى لا تعرف شيئًا، لأننا لا نخبرها قبل النجاح |
| 5 | يعود الاتصال، فتضغط مرة ثانية وتخرج |

**لماذا «قد تكون»؟** لأن الصفحة لا تعرف. ربما لم يصل الطلب، وربما وصل وضاع الجواب. فلا نقول أكثر مما نعرف.

---

## 6. كيف تثبت الاختبارات أن الكود يعمل؟

| الملف | ماذا يثبت |
|---|---|
| `sign-in.test.ts`، الجزء `sign-out` | جلسة واحدة تُغلق، والجهاز يبقى، والنجاح المتكرر، وعطل قاعدة البيانات |
| `account-menu.test.tsx` | القائمة باللغتين وبلوحة المفاتيح، وكل خطأ، والـ tabs الأخرى |
| `e2e/sign-out.spec.ts` | اثنان من الـ tabs في متصفح حقيقي: الخروج من واحد يُخرج الاثنين، ثم دخول دون رمز |

### اختبار واحد بالتفصيل

نريد أن نثبت أن الـ token المنسوخ لا ينفع بعد الخروج:

```ts
      expectSignedOut(await browser.post(SIGN_OUT));
      expect(browser.cookies.has('loopline_session')).toBe(false);
      expect(await revokedAt(token)).toEqual(new Date('2030-01-01T00:00:00.000Z'));
      browser.cookies.set('loopline_session', token);
      expect(errorOf(await browser.get(ME))).toEqual({ status: 401, code: 'UNAUTHENTICATED' });
      expect(await meStatus(elsewhere)).toBe(200);
      expect(await meStatus(somebody)).toBe(200);
```

- بعد الخروج اختفت الـ cookie من المتصفح، وكُتب وقت الإغلاق في الصف. الساعة في الاختبار مزيفة، فالوقت معروف.
- ثم نعيد الـ token القديم إلى المتصفح بيدنا، كأن أحدًا نسخه. الخادم يرفضه.
- `elsewhere` متصفح آخر للشخص نفسه، و`somebody` شخص آخر. الاثنان ما زالا داخل الموقع.

---

## 7. جرّب بنفسك

نفّذ الأوامر من مجلد المشروع. تحتاج الخدمات، والموقع في terminal منفصل:

```sh
docker compose up -d
npm run dev
```

معنى خيارات `curl`، وطريقة إرسال SQL إلى `psql`، في القسم 7 من [`verification-code.md`](verification-code.md).

**التجهيز: حساب للتجربة.**

> **هذا الأمر يغيّر البيانات:** ينشئ حسابًا في قاعدة بيانات التطوير، ورسالة في Mailpit. التراجع في آخر التجربة 2.

```sh
curl -s -w '\n' -c /tmp/loopline-out.txt -H 'Content-Type: application/json' \
  -d '{"name":"Sara","email":"learn-sign-out@example.com","password":"camel under the moon","locale":"ar"}' \
  http://127.0.0.1:3000/api/auth/sign-up
```

خذ الرمز من `http://localhost:8025`، وضعه مكان `123456`:

```sh
curl -s -w '\n' -b /tmp/loopline-out.txt -c /tmp/loopline-out.txt \
  -H 'Content-Type: application/json' \
  -d '{"code":"123456"}' http://127.0.0.1:3000/api/auth/sign-up/verify
```

### التجربة 1: الـ token المنسوخ

> **هذا الأمر يغيّر البيانات:** يكتب `revoked_at` في صف الجلسة.

ننسخ الـ cookies قبل الخروج، ثم نخرج، ثم نسأل «من أنا؟» بالنسخة القديمة:

```sh
cp /tmp/loopline-out.txt /tmp/loopline-copy.txt
curl -s -w '\n' -X POST -b /tmp/loopline-out.txt -c /tmp/loopline-out.txt \
  http://127.0.0.1:3000/api/auth/sign-out
curl -s -w '\n' -b /tmp/loopline-copy.txt http://127.0.0.1:3000/api/auth/me
grep -o 'loopline_[a-z_]*' /tmp/loopline-out.txt
```

**ماذا ترى؟**

- الخروج يعيد `{}`.
- النسخة القديمة تأخذ `UNAUTHENTICATED`، مع أن الـ token فيها كامل.
- بقيت cookie واحدة: `loopline_device`.

كرّر أمر الخروج: الجواب `{}` من جديد. ثم ادخل بكلمة المرور:

> **هذا الأمر يغيّر البيانات:** يضيف جلسة.

```sh
curl -s -w '\n' -b /tmp/loopline-out.txt -c /tmp/loopline-out.txt \
  -H 'Content-Type: application/json' \
  -d '{"email":"learn-sign-out@example.com","password":"camel under the moon"}' \
  http://127.0.0.1:3000/api/auth/sign-in
```

الجواب فيه `"status":"signed_in"`، دون رمز، لأن الجهاز بقي معروفًا.

### التجربة 2: اثنان من الـ tabs، ثم دون اتصال

> **هذه التجربة تغيّر البيانات:** تضيف جلسات وجهازًا، ورسالة في Mailpit.

1. افتح `http://localhost:5173`، وادخل بحساب التجربة. إذا كنت داخل الموقع بحساب آخر، فاستخدم نافذة خاصة. تحتاج رمزًا من Mailpit، لأن هذا المتصفح جديد.
2. افتح العنوان نفسه في tab ثانٍ، وضع الاثنين في نافذتين متجاورتين.
3. اخرج من الأول، وانظر إلى الثاني.
4. ادخل من جديد. ثم افتح أدوات المطور بالزر F12، واختر Offline في تبويب Network.
5. اضغط «تسجيل الخروج».
6. أعد القائمة إلى No throttling، واضغط «تسجيل الخروج» مرة أخرى.

**ماذا ترى؟**

- بعد الخطوة 3: الـ tab الثاني انتقل إلى صفحة الدخول وحده، دون رسالة.
- في الخطوة 4: دخلت دون رمز.
- بعد الخطوة 5: رسالة الخطأ في أعلى الصفحة، وأنت ما زلت في مكانك.
- بعد الخطوة 6: صفحة الدخول.

**كيف تتراجع عن التجربتين؟** هذا الأمر يحذف بيانات `learn-sign-out@example.com` فقط:

```sh
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
begin;
delete from sessions where user_id in
  (select id from users where email = 'learn-sign-out@example.com');
delete from trusted_devices where user_id in
  (select id from users where email = 'learn-sign-out@example.com');
delete from sign_in_attempts where user_id in
  (select id from users where email = 'learn-sign-out@example.com');
delete from verification_codes where user_id in
  (select id from users where email = 'learn-sign-out@example.com')
  or sign_up_attempt_id in
  (select id from sign_up_attempts where email = 'learn-sign-out@example.com');
delete from emails where to_email = 'learn-sign-out@example.com';
delete from sign_up_attempts where email = 'learn-sign-out@example.com';
delete from users where email = 'learn-sign-out@example.com';
commit;
SQL
rm -f /tmp/loopline-out.txt /tmp/loopline-copy.txt
```

ثم احذف رسائل التجربة من صفحة Mailpit.

### التجربة 3: احذف الـ cookie فقط وشاهد الاختبارات تكشفك

تأكد أولًا أن الملف ليس فيه تعديل لك. يجب ألا يطبع هذا الأمر شيئًا:

```sh
git status --short server/src/modules/accounts/auth-routes.ts
```

> **هذا الأمر يغيّر ملف كود:** يحذف السطر الذي يغلق الجلسة في قاعدة البيانات.

```sh
sed -i '/await sessions.endSession(token);/d' server/src/modules/accounts/auth-routes.ts
npx vitest run --project server server/src/modules/accounts/sign-in.test.ts -t sign-out
```

**ماذا ترى؟** اختباران يفشلان:

- `closes the session of this browser only, also when the token was copied`: الـ cookie حُذفت، لكن `revoked_at` ما زالت `null`. فالـ token المنسوخ ما زال يفتح الحساب.
- `INTERNAL: keeps the cookies when the database fails, so trying again works`: لم نعد نكتب في قاعدة البيانات، فلا نلاحظ أنها معطلة، ونقول «نجح».

**كيف تتراجع؟** هذا الأمر يعيد الملف كما كان في آخر commit، ويحذف أي تعديل فيه:

```sh
git restore server/src/modules/accounts/auth-routes.ts
```

شغّل الاختبارات مرة أخرى، وستنجح كلها.

---

## 8. اختبر نفسك

حاول أن تجيب قبل أن تنظر إلى الإجابات في آخر الملف.

1. لماذا لا يكفي أن نحذف cookie الجلسة من المتصفح؟
2. خرجتَ من حاسوبك. هل يخرج هاتفك؟ ولماذا؟
3. شخص آخر يجلس على الجهاز بعد خروجك، والجهاز ما زال معروفًا. لماذا لا يستطيع الدخول إلى حسابك؟
4. انقطع الاتصال عند الضغط على الزر. لماذا لا تفتح الصفحة صفحة الدخول مع ذلك؟
5. لماذا تحمل الرسالة بين الـ tabs معرّف المستخدم؟

<br>
<br>

---

## الإجابات

1. الـ token قد يكون منسوخًا. `revoked_at` في قاعدة البيانات تجعله لا يعمل في أي مكان.
2. لا. لكل متصفح جلسة لها token مختلف، والخادم يلغي الجلسة التي وصل token الخاص بها فقط.
3. لأن الجهاز المعروف يعفي من الرمز فقط. كلمة المرور مطلوبة دائمًا.
4. لأن الـ cookie ما زالت موجودة، والخادم وحده يستطيع حذفها. لو قلنا إنه خرج، لترك جهازًا مشتركًا وحسابه مفتوح.
5. حتى يتجاهلها tab صار لشخص آخر، فلا يخرج من لم يطلب الخروج.
