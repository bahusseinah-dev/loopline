# Glossary — Ubiquitous language

كل مفهوم في النظام له **اسم واحد وتعريف واحد**، يُستخدم نفسه في النقاش والوثائق والكود وقاعدة البيانات.

**القاعدة:** لا يُستخدم في الكود أي اسم لمفهوم من مفاهيم المجال إلا إذا كان موجودًا في هذا الجدول. المفهوم الجديد يُقترح ويُضاف هنا أولًا.

> الحالة: معتمد · 2026-12-26. الأسماء مطابقة لجداول `diagrams/erd.md`.

| Term (code) | Definition | بالعربي | Not to be confused with |
|---|---|---|---|
| user | A person's account on the platform | مستخدم | membership |
| sign-up attempt | A filled-in sign-up form that waits for its code; becomes a user after the correct code | محاولة تسجيل | user |
| sign-in attempt | A correct password on a new device that waits for its code; becomes a session after the correct code | محاولة دخول | session |
| password reset attempt | A request to reset a forgotten password that waits for its code and the new password; exists for any email, with or without an account | محاولة إعادة تعيين كلمة المرور | sign-in attempt |
| company | A software company; the unit of data isolation (`tenant_id`) | شركة | team |
| current company | The company that a page works in, named by every request about a company | الشركة الحالية | last company (`last_company_id`), which is only opened first |
| membership | One period of a user belonging to a company, with a role | عضوية | user, team member |
| CEO (`ceo`) | Company-level role that manages members, teams and projects | المدير التنفيذي | system admin |
| employee | Any company member who is not a CEO | موظف | developer |
| team | A cross-functional group inside a company, with one Scrum Master | فريق | company |
| team member | A membership's place in one team, as `scrum_master` or `developer` | عضو الفريق | membership |
| Scrum Master (`scrum_master`) | Runs the team's sprints and decides on task requests | السكرام ماستر | project lead |
| developer | A team member who requests and does tasks | المطوّر | employee |
| project lead (`lead`) | The product owner of one project; owns the backlog order and acceptance | قائد المشروع | Scrum Master |
| system admin | Owner of the platform; sees guide usage and errors only | مدير النظام | CEO |
| profile | A user's own name and specialties; completed after the first save | الملف الشخصي | user, membership |
| specialty | Frontend, backend, database or mobile; a trait of people and tasks | تخصص | role |
| permission grant | A revocable extra right given to a member | منح صلاحية | role |
| invitation | An offer to join a company, tied to one email | دعوة | task request |
| project | A product being built, linked to at most one team | مشروع | backlog |
| project key | Short code of a project, used in numbers like `SHOP-12` | رمز المشروع | id |
| backlog | All items of a project in the lead's order | الـ Backlog | sprint |
| item (`backlog_item`) | A story or a bug; the unit that is estimated and accepted | عنصر | task |
| story | An item that describes a user need | Story | task |
| bug | An item that describes a defect | Bug | task |
| acceptance criterion | A condition an item must meet to be accepted | معيار قبول | Definition of Done |
| points | Relative size of an item; never on tasks | نقاط | hours |
| rank | An item's position in the backlog | الترتيب | priority field |
| task | A piece of work inside an item, for one specialty and one assignee | مهمة | item |
| assignee | The member responsible for a task | المسؤول | requester |
| task request | A developer asking to take a task, decided by the Scrum Master | طلب مهمة | invitation |
| split | Breaking an item into tasks | تقسيم | scope change |
| sprint | A fixed period of 1 to 4 weeks with a goal and chosen items | سبرنت | project |
| scope change | Adding or removing an item while the sprint is active | تغيير النطاق | planning |
| review | A colleague checking a finished task | مراجعة | acceptance |
| acceptance | The lead confirming a finished item; only then its points count | قبول | review |
| drop | A developer giving up their task | ترك المهمة | withdraw |
| withdraw | A developer cancelling their own pending request | سحب الطلب | drop |
| velocity | Accepted points per closed sprint | Velocity | completion rate |
| burndown | Remaining points per day in a sprint | Burndown | velocity |
| change log | History of items and tasks | سجل التغييرات | activity log |
| activity log | History of sensitive company actions | سجل النشاط | change log |
