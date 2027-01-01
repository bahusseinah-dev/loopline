import type { FormerMember, Member } from '@loopline/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { shownSpecialties } from '@/features/accounts/profile-choices.ts';
import { firstLetter } from '@/lib/first-letter.ts';
import { cn } from '@/lib/utils.ts';
import { dayText } from './day-text.ts';
import { hasActions, MemberMenu, type MemberActions } from './member-menu.tsx';

// Tables on a wide screen and cards on a narrow one. Both are in the page and CSS hides one, also
// from a screen reader (D185).

const CELL = 'px-4 py-3 text-start align-middle';

function Table(props: {
  /** The heading above it. */
  titleId: string;
  columns: string[];
  /** One more column, for the buttons. */
  hasActions?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation('companies');
  const { titleId, columns, hasActions = false, children } = props;
  return (
    <div className="hidden rounded-lg border lg:block">
      <table aria-labelledby={titleId} className="w-full table-fixed text-[15px]/6">
        <thead className="bg-secondary">
          <tr>
            {columns.map((column, index) => (
              <th
                key={column}
                scope="col"
                className={cn(
                  CELL,
                  'text-muted-foreground py-2.5 text-sm/5.5 font-medium',
                  index === 0 && 'w-[42%] rounded-ss-lg',
                  index === 1 && 'w-[24%]',
                  index === columns.length - 1 && !hasActions && 'rounded-se-lg',
                )}
              >
                {column}
              </th>
            ))}
            {hasActions && (
              <th scope="col" className="w-20 rounded-se-lg">
                <span className="sr-only">{t('members.columns.actions')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Cards({ titleId, children }: { titleId: string; children: ReactNode }) {
  return (
    <ul aria-labelledby={titleId} className="rounded-lg border lg:hidden">
      {children}
    </ul>
  );
}

const CARD = 'p-3.5 not-first:border-t';

export function MemberTable(props: {
  members: Member[];
  titleId: string;
  /** Only for a CEO. */
  actions?: MemberActions | undefined;
}) {
  const { members, titleId, actions } = props;
  const { t } = useTranslation('companies');
  const columns = [
    t('members.columns.name'),
    t('members.columns.role'),
    t('members.columns.specialties'),
  ];
  return (
    <>
      <Table titleId={titleId} columns={columns} hasActions={actions !== undefined}>
        {members.map((member) => (
          <tr key={member.id} className="border-t">
            <th scope="row" className={cn(CELL, 'font-normal')}>
              <Person person={member} isYou={member.isYou} />
            </th>
            <td className={CELL}>
              {t(`invitation.roles.${member.role}`)}
              {member.hasInvitePermission && (
                <span className="mt-1 block">
                  <InviteBadge />
                </span>
              )}
            </td>
            <td className={CELL}>
              <span className="flex flex-wrap gap-1.5">
                <Specialties member={member} />
              </span>
            </td>
            {actions && (
              <td className="px-4.5">
                {hasActions(member) && <MemberMenu member={member} actions={actions} />}
              </td>
            )}
          </tr>
        ))}
      </Table>
      <Cards titleId={titleId}>
        {members.map((member) => (
          <li key={member.id} className={CARD}>
            <div className="flex items-start justify-between gap-2">
              <Person person={member} isYou={member.isYou} />
              {actions && hasActions(member) && <MemberMenu member={member} actions={actions} />}
            </div>
            <p className="mt-2.5 flex flex-wrap gap-2">
              <RoleChip role={member.role} />
              <Specialties member={member} />
              {member.hasInvitePermission && <InviteBadge />}
            </p>
          </li>
        ))}
      </Cards>
    </>
  );
}

export function FormerMemberTable(props: { members: FormerMember[]; titleId: string }) {
  const { members, titleId } = props;
  const { t, i18n } = useTranslation('companies');
  const columns = [
    t('members.columns.name'),
    t('members.columns.lastRole'),
    t('members.columns.endedOn'),
  ];
  const ended = ({ endedAt }: FormerMember) => dayText(endedAt, i18n.language);
  return (
    <>
      <Table titleId={titleId} columns={columns}>
        {members.map((member) => (
          <tr key={member.id} className="border-t">
            <th scope="row" className={cn(CELL, 'font-normal')}>
              <Person person={member} />
            </th>
            <td className={CELL}>{t(`invitation.roles.${member.role}`)}</td>
            <td className={CELL}>{ended(member)}</td>
          </tr>
        ))}
      </Table>
      <Cards titleId={titleId}>
        {members.map((member) => (
          <li key={member.id} className={CARD}>
            <Person person={member} />
            <p className="text-muted-foreground mt-2.5 text-sm/5.5">
              {t('members.columns.lastRole')}: {t(`invitation.roles.${member.role}`)}
              <br />
              {t('members.endedOn', { day: ended(member) })}
            </p>
          </li>
        ))}
      </Cards>
    </>
  );
}

function Person(props: { person: { name: string; email: string }; isYou?: boolean }) {
  const { person, isYou = false } = props;
  const { t } = useTranslation('companies');
  return (
    <span className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="bg-accent text-accent-strong flex size-10 shrink-0 items-center justify-center rounded-full font-semibold"
      >
        {firstLetter(person.name)}
      </span>
      <span className="min-w-0 wrap-anywhere">
        <bdi className="font-semibold">{person.name}</bdi>
        {isYou && <span className="text-muted-foreground"> {t('members.you')}</span>}
        <span className="text-muted-foreground block text-sm/5.5">
          <bdi dir="ltr">{person.email}</bdi>
        </span>
      </span>
    </span>
  );
}

const CHIP = 'inline-block rounded-md px-2.5 text-sm/6.5 font-medium';
const GREY_CHIP = cn(CHIP, 'bg-chip text-badge-grey-foreground');

/** Only on the cards. In the table the role has a column of its own. */
function RoleChip({ role }: { role: Member['role'] }) {
  const { t } = useTranslation('companies');
  return (
    <span className={role === 'ceo' ? cn(CHIP, 'bg-accent text-accent-strong') : GREY_CHIP}>
      {t(`invitation.roles.${role}`)}
    </span>
  );
}

function InviteBadge() {
  const { t } = useTranslation('companies');
  return (
    <span className="border-accent-border text-accent-strong inline-block rounded-md border px-2.5 text-sm/6 font-medium">
      {t('members.canInvite')}
    </span>
  );
}

function Specialties({ member }: { member: Member }) {
  const { t } = useTranslation(['companies', 'accounts']);
  // Nobody asked them yet, so it is no answer and no chip.
  if (!member.profileCompleted) {
    return <span className="text-muted-foreground text-sm/6.5">{t('members.noProfile')}</span>;
  }
  if (member.specialties.length === 0) {
    return <span className={GREY_CHIP}>{t('members.notCoding')}</span>;
  }
  return shownSpecialties(member.specialties).map((one) => (
    <span key={one} className={GREY_CHIP}>
      {t(`profile.choices.${one}.title`, { ns: 'accounts' })}
    </span>
  ));
}
