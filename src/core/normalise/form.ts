/**
 * Dosage form reading (docs/MERGE_SEMANTICS.md section 2a). The form is read only from the raw `form` text,
 * as an exact match of the whole text after norm(). No partial or fuzzy match, no default, nothing taken
 * from the name, the formulary or another source. Absent or blank gives no form and no issue; any other
 * unmatched text gives no form and UNPARSED_FORM.
 * Validates: route-form-compare 1.2, 1.3, 1.4, 1.8, 1.9, 2.2.
 */

import { norm, vocabularyIndex } from '../text';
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
  const t = norm(text ?? '');
  if (t === '') return {};
  const form = FORM_INDEX.get(t);
  return form === undefined ? { issue: 'UNPARSED_FORM' } : { form };
}

/** Value string: the vocabulary word, or null when not stated. */
export function formatForm(form: DoseForm | undefined): DoseForm | null {
  return form ?? null;
}
