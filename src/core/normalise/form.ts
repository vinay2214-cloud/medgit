/**
 * Dosage form reading (docs/MERGE_SEMANTICS.md section 2a). The form is read only from the raw `form` text,
 * A raw text with a foreign character (Unicode letter, mark or number other than ASCII a-z, A-Z, 0-9) is
 * unreadable and never read around. Otherwise the whole text after norm() must exactly equal an accepted
 * text. No partial or fuzzy match, no default, nothing taken from the name, the formulary or another
 * source. Absent, or no letter, mark or number at all, gives no form and no issue; anything else that does
 * not match gives no form and UNPARSED_FORM.
 * Validates: route-form-compare 1.2, 1.3, 1.4, 1.8, 1.9, 2.2.
 */

import { hasForeignChar, norm, vocabularyIndex } from '../text';
import type { DoseForm } from '../types';

/** Accepted texts after norm(), typed from section 2a. Two different forms are never grouped. */
export const FORM_TEXTS: Readonly<Record<DoseForm, readonly string[]>> = {
  tablet: ['tablet', 'tablets', 'tab', 'tabs'],
  capsule: ['capsule', 'capsules', 'cap', 'caps'],
  inhaler: ['inhaler', 'inhalers', 'puffer', 'mdi', 'metered dose inhaler'],
  injection: ['injection', 'inj'],
  syrup: ['syrup'],
  'oral-solution': ['oral solution', 'solution'],
  'oral-suspension': ['oral suspension', 'suspension'],
  cream: ['cream'],
  ointment: ['ointment', 'oint'],
  'eye-drops': ['eye drops', 'eye drop'],
  patch: ['patch', 'patches'],
};

const FORM_INDEX = vocabularyIndex('FORM_TEXTS', FORM_TEXTS);

export function parseForm(text: string | undefined): { form?: DoseForm; issue?: 'UNPARSED_FORM' } {
  if (text === undefined) return {};
  // Raw text, before norm() changes case. A text with a foreign character is not blank, so this check can
  // come before the blank check and the result still follows the first row of section 2a that fits.
  if (hasForeignChar(text)) return { issue: 'UNPARSED_FORM' };
  // No foreign character, so norm() is empty exactly when the text has no letter, mark or number: blank.
  const t = norm(text);
  if (t === '') return {};
  const form = FORM_INDEX.get(t);
  return form === undefined ? { issue: 'UNPARSED_FORM' } : { form };
}

/** Value string: the vocabulary word, or null when not stated. */
export function formatForm(form: DoseForm | undefined): DoseForm | null {
  return form ?? null;
}
