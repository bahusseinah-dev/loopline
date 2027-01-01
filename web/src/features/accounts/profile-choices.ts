import { SPECIALTIES, type ProfileResponse, type Specialty } from '@loopline/shared';
import { z } from 'zod';

/** "I don't code". Only the page knows it: the server gets an empty list (D134). */
export const NO_CODE = 'noCode';

const choiceSchema = z.enum([...SPECIALTIES, NO_CODE]);

export type Choice = z.infer<typeof choiceSchema>;

/** Empty means that nothing is chosen yet, so the page does not send it. */
export const choicesSchema = z.array(choiceSchema).min(1);

/** The two that make "Full-stack". It is always worked out from them, and never stored (D35). */
const FULL_STACK: Choice[] = ['frontend', 'backend'];

/** What is ticked when the page opens. */
export function choicesOf({ user, specialties }: ProfileResponse): Choice[] {
  if (specialties.length > 0) return specialties;
  return user.profileCompleted ? [NO_CODE] : [];
}

export function specialtiesOf(choices: Choice[]): Specialty[] {
  return choices.filter((choice) => choice !== NO_CODE);
}

export function toggleChoice(choices: Choice[], choice: Choice): Choice[] {
  if (choices.includes(choice)) return choices.filter((one) => one !== choice);
  return choice === NO_CODE ? [NO_CODE] : [...specialtiesOf(choices), choice];
}

export function fullStackState(choices: Choice[]): 'all' | 'some' | 'none' {
  const count = FULL_STACK.filter((one) => choices.includes(one)).length;
  if (count === FULL_STACK.length) return 'all';
  return count > 0 ? 'some' : 'none';
}

/** Clears both when both are ticked. Otherwise adds what is missing. */
export function toggleFullStack(choices: Choice[]): Choice[] {
  const others = specialtiesOf(choices).filter((one) => !FULL_STACK.includes(one));
  return fullStackState(choices) === 'all' ? others : [...FULL_STACK, ...others];
}

/** The names to show about somebody: "Full-stack" in the place of its two, then the others. */
export function shownSpecialties(specialties: Specialty[]): (Specialty | 'fullStack')[] {
  if (fullStackState(specialties) !== 'all') return specialties;
  return ['fullStack', ...specialties.filter((one) => !FULL_STACK.includes(one))];
}
