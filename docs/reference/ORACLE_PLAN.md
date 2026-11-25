# Oracle plan: dosage form and route

Plan for extending `docs/reference/reference.py` so it stays an independent oracle once dosage form and route are compared. The rules come from `docs/MERGE_SEMANTICS.md` sections 2a, 3 and 8a (marked **[route-form-compare]**). This file is a plan: the oracle has not been changed yet. Task 1 of `.kiro/specs/route-form-compare/tasks.md` carries it out.

## Why the oracle changes first
The golden fixture `data/scenarios/route-form.json` must be written by hand from section 8a, then checked by a second, independent program before the TypeScript code exists. If the oracle and the hand-written `expected` block disagree, a person decides which one is wrong. Neither is edited to match the other without that decision.

## Independence rules
- Write the new code from `docs/MERGE_SEMANTICS.md`, not from the TypeScript implementation. Do not open `src/core/normalise/form.ts` or `route.ts` while writing it.
- Keep the vocabularies as literal Python sets typed from the tables in section 2a. Do not import them from JSON shared with the app; a shared table would make a typo agree with itself.
- Keep the file standard-library only, one file, runnable with `python3`.

## Changes, in order
1. **Vocabularies.** Add `FORMS` and `ROUTES`: dicts from vocabulary word to the set of accepted texts after `norm()`, exactly as in section 2a.
2. **Readers.** Add `parse_form(text)` and `parse_route(text)`. `None` returns `(None, None)`. Then, on the raw text before any case change, if any character has `unicodedata.category(c)[0]` in `"LMN"` and is not ASCII a-z, A-Z or 0-9 (a foreign character), return `(None, "UNPARSED_FORM")` or `(None, "UNPARSED_ROUTE")`; never read around it. Python and Node follow their own Unicode versions and may differ on very recent characters. Otherwise blank after `norm()` (no letter, mark or number at all) returns `(None, None)`. A match returns `(word, None)`. Anything else returns `(None, "UNPARSED_FORM")` or `(None, "UNPARSED_ROUTE")`. Whole-text match only.
3. **Formulary check.** In `normalise_item`, after mapping: if the drug is mapped and a form was read and it differs from `BYID[id]["form"]`, add `FORM_NOT_IN_FORMULARY`; the same for route with `ROUTE_NOT_IN_FORMULARY`. Keep the value read.
4. **Entry shape.** Add `form` and `route` to the entry dict, `None` when absent. Read them only from `raw.get("form")` and `raw.get("route")`. Do not change `map_drug`.
5. **Value strings.** Keep `summary(e)` as three parts so every existing `expected.normalised` string is unchanged. Add `fr_summary(e)` returning `"<form>|<route>"` with `null` for `None`.
6. **Merge.** Extend the field loop with `("FORM", "form", fmt_word)` and `("ROUTE", "route", fmt_word)` where `fmt_word(None) == "null"`. Extend `KIND_ORDER` with `FORM: 4, ROUTE: 5`. Extend the `changeVsBase` comparison to `summary(e) + "|" + fr_summary(e)`.
7. **Build and check.** `build(sc)` also returns `formRoute = {source: {drugKey: fr_summary}}` and `--check` compares it with `expected.formRoute` **only when the scenario has that key**. Hero, clean and messy have no `formRoute` key and must keep passing unchanged.
8. **Probe.** `--item` accepts optional `--form "<text>"` and `--route "<text>"` and prints `formRoute` next to `summary`.

## Acceptance for the oracle change
- `python3 docs/reference/reference.py --check` prints `ok` for hero, clean and messy with no other change to their output, before and after the edit. Record both outputs in the task notes.
- With the fixture written by hand from section 8a, `--check` prints `ok  route-form clean 3 conflicts 5`.
- Two scratch edits must each make `--check` fail on `route-form`, then be reverted: (a) treat an absent form as equal to any form; (b) fill an absent form from the formulary. If either edit still passes, the fixture is too weak; add a row, by hand, and repeat.

## Out of scope for the oracle
Resolution, draft, commit, blame, case file and FHIR. They stay covered by golden tests and fast-check properties in TypeScript, as today.
