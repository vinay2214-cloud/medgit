# MedGit merge semantics

Source of truth for how lists are normalised, compared, resolved, committed and blamed. The specs in `.kiro/specs/` cite this file. If code and this file disagree, this file wins unless the human changes it.

> **Pending change: dosage form and route.** Text marked **[route-form-compare]** adds dosage form and route to the comparison. It is the contract for `.kiro/specs/route-form-compare/` and is **not implemented yet**. Until that spec's checkpoint passes, the code compares strength, frequency and status only, and the app's limits note says so. The oracle changes are planned in `docs/reference/ORACLE_PLAN.md`.

## 1. Vocabulary

| Git idea | MedGit meaning | Label in the UI |
|---|---|---|
| branch | one source's medicine list (hospital, GP, pharmacy, patient) | Source list |
| merge | compare all source lists | Reconcile |
| conflict | the sources disagree about one medicine | Discrepancy (microcopy: "conflict") |
| conflict marker | text view of the claims | Marker view |
| resolution | a person's decision with a reason | Decision |
| commit | a signed-off reconciled list | Sign-off (microcopy: "commit") |
| log, diff, blame | history, changes, who last changed a line | History, Changes, Last changed |
| base | the previous reconciled list (parent commit) | Last reconciliation |

## 2. Types

```ts
type SourceId = string;                 // 'hospital' | 'gp' | 'pharmacy' | 'patient' in the demo
type DrugKey = string;                  // formulary id, or 'unmapped:<slug>'
type Role = 'clinician' | 'pharmacist';
type Status = 'active' | 'stopped' | 'on-hold';
type Unit = 'mg' | 'mcg' | 'ml' | 'iu';          // grams are converted to mg
interface Strength { values: number[]; unit: Unit }   // [800,160] for combinations
type Frequency = { kind: 'scheduled'; perDay: 1 | 2 | 3 | 4 } | { kind: 'prn' };
// [route-form-compare] closed vocabularies, see section 2a
type DoseForm = 'tablet' | 'capsule' | 'inhaler' | 'injection' | 'syrup' | 'oral-solution'
              | 'oral-suspension' | 'cream' | 'ointment' | 'eye-drops' | 'patch';
type Route = 'oral' | 'sublingual' | 'inhaled' | 'topical' | 'transdermal' | 'eye'
           | 'rectal' | 'intravenous' | 'intramuscular' | 'subcutaneous';
type IssueCode = 'UNMAPPED_DRUG' | 'UNPARSED_STRENGTH' | 'STRENGTH_NOT_IN_FORMULARY'
               | 'UNPARSED_FREQUENCY' | 'UNPARSED_STATUS' | 'DUPLICATE_DRUG'    // DUPLICATE_DRUG is blocking
               | 'UNPARSED_FORM' | 'UNPARSED_ROUTE'                             // [route-form-compare]
               | 'FORM_NOT_IN_FORMULARY' | 'ROUTE_NOT_IN_FORMULARY';            // [route-form-compare]
type EntryFlag = Exclude<IssueCode, 'DUPLICATE_DRUG'>;

interface MedEntry {
  drugKey: DrugKey; displayName: string;
  strength: Strength | null; frequency: Frequency | null; status: Status;
  form?: DoseForm;                       // [route-form-compare] absent = not stated. Never null, never filled in.
  route?: Route;                         // [route-form-compare] absent = not stated. Never null, never filled in.
  flags: EntryFlag[];                    // sorted; derived, never compared
}

interface RawItem { name: string; form?: string; route?: string;    // route: [route-form-compare]
                    strength?: string; frequency?: string; status?: string; note?: string }
interface RawSourceList { id: SourceId; label: string; kind: 'prescriber' | 'dispenser' | 'patient'; asOf: string; items: RawItem[] }
interface SourceList { id: SourceId; label: string; kind: RawSourceList['kind']; asOf: string;
                       entries: MedEntry[];   // sorted by drugKey, drugKeys unique
                       valid: boolean }       // false if a blocking issue exists

type ConflictKind = 'OMISSION' | 'DOSE' | 'FREQUENCY' | 'STATUS'
                  | 'FORM' | 'ROUTE';                                          // [route-form-compare]
type ConflictId = `${DrugKey}::${ConflictKind}`;
interface Claim { source: SourceId; entry: MedEntry | null }   // null only for OMISSION: "not listed"
interface Conflict { id: ConflictId; drugKey: DrugKey; kind: ConflictKind; claims: Claim[] }
interface CleanEntry { entry: MedEntry; agreedBy: SourceId[]; changeVsBase: 'added' | 'changed' | 'unchanged' | null }
interface MergeResult {
  baseCommitId: string | null;
  sources: { id: SourceId; label: string; kind: string; asOf: string }[];  // sorted by id
  clean: CleanEntry[];                  // sorted by drugKey
  conflicts: Conflict[];                // sorted by drugKey, then kind order
  removedVsBase: DrugKey[];             // in base, listed by no source
}

type ReasonCode = 'VERIFIED_WITH_PRESCRIBER' | 'CONFIRMED_WITH_PATIENT' | 'PER_DISPENSING_RECORD'
                | 'PER_DISCHARGE_SUMMARY' | 'CLINICAL_JUDGEMENT' | 'NEEDS_PHARMACIST_REVIEW';
type Decision = { type: 'include' } | { type: 'exclude' }                  // OMISSION only
              | { type: 'choose'; source: SourceId }                         // field conflicts only
              | { type: 'custom'; value: Strength | Frequency | Status
                                       | DoseForm | Route }                 // field conflicts only; DoseForm, Route: [route-form-compare]
              | { type: 'escalate' };                                        // any conflict
interface Resolution { seq: number; conflictId: ConflictId; decision: Decision; reasonCode: ReasonCode;
                       note?: string; by: { role: Role; name?: string }; at: string }
type ConflictState = 'open' | 'escalated' | 'resolved' | 'superseded';

interface Draft {
  states: Record<ConflictId, ConflictState>;
  entries: MedEntry[];                  // fully decided drugs only, sorted by drugKey
  excluded: DrugKey[];                  // drugs a person chose to leave off
  pendingDrugKeys: DrugKey[];           // drugs with at least one open or escalated conflict
  pendingCount: number;                 // conflicts in state open or escalated
  canCommit: boolean;
  effective: (Resolution & { manual: boolean })[];   // latest per conflict, sorted by conflictId
}

interface Commit {
  id: string; parentId: string | null; message: string; author: { role: Role; name?: string }; at: string;
  entries: MedEntry[];
  resolutions: (Resolution & { manual: boolean })[];
  agreements: { drugKey: DrugKey; agreedBy: SourceId[] }[];
  sourcesSeen: { id: SourceId; asOf: string }[];
}

interface LogLine { id: string; message: string; author: Commit['author']; at: string; entryCount: number; resolutionCount: number }
interface CommitDiff {
  added: DrugKey[]; removed: DrugKey[];
  changed: { drugKey: DrugKey; field: 'strength' | 'frequency' | 'status'
                                    | 'form' | 'route';                     // form, route: [route-form-compare]
             from: string; to: string }[];  // values as display strings
}
interface BlameLine { drugKey: DrugKey; blamedCommitId: string; reasonCodes: ReasonCode[];
                      lastDecision: { commitId: string; reasonCodes: ReasonCode[] } | null }
```

Field values are compared structurally. `displayName`, `flags` and notes are never compared. Two `null`s are equal; `null` never equals a value.

**[route-form-compare]** `form` and `route` are compared the same way: two absent values are equal, an absent value never equals a stated one, and two stated values are equal only when they are the same vocabulary word. "Compared fields" in the rest of this file means strength, frequency, status, form and route.

## 2a. Dosage form and route [route-form-compare]

**Where they are read from.** `form` is read only from `RawItem.form`, and `route` only from `RawItem.route`. They are never read from the name, never taken from the formulary, never copied from another source and never given a default. (The raw `form` text still takes part in drug mapping as before; that is unchanged.)

**How they are read.** A *foreign character* is a character in Unicode general category L (letter), M (mark) or N (number) other than a to z, A to Z and 0 to 9, for example `é`, `Р`, `錠` or `２`. It is checked on the raw text, before any case change. A text that contains one is unreadable: it is never read around, so "не tablet" is not read as tablet. Otherwise apply `norm()` (lower-case, runs of characters other than a to z and 0 to 9 become one space, trim) to the whole text, then look the result up in the tables below as an exact match. No partial match, no fuzzy match, no reading of words inside longer text. The first row below that fits decides.

| Outcome (first row that fits) | `form` / `route` on the entry | Issue |
|---|---|---|
| field absent, or text with no letter, mark or number at all (only whitespace, punctuation and symbols) | absent | none |
| text contains a foreign character | absent | `UNPARSED_FORM` / `UNPARSED_ROUTE` |
| text matches a row below after `norm()` | that vocabulary word | none |
| text present but matches no row | absent | `UNPARSED_FORM` / `UNPARSED_ROUTE` |
| drug mapped, value read, and it differs from the formulary item's `form` / `route` | keep the value read | `FORM_NOT_IN_FORMULARY` / `ROUTE_NOT_IN_FORMULARY` |

All four new issue codes are non-blocking and become entry flags.

Dosage forms. A row only gathers spellings and abbreviations of one form; two different forms are never grouped (solution and suspension stay different).

| Word | Accepted text after `norm()` |
|---|---|
| `tablet` | tablet, tablets, tab, tabs |
| `capsule` | capsule, capsules, cap, caps |
| `inhaler` | inhaler, inhalers, puffer, mdi, metered dose inhaler |
| `injection` | injection, inj |
| `syrup` | syrup |
| `oral-solution` | oral solution, solution |
| `oral-suspension` | oral suspension, suspension |
| `cream` | cream |
| `ointment` | ointment, oint |
| `eye-drops` | eye drops, eye drop |
| `patch` | patch, patches |

Routes.

| Word | Accepted text after `norm()` |
|---|---|
| `oral` | oral, orally, po, by mouth |
| `sublingual` | sublingual, sl |
| `inhaled` | inhaled, inhalation, by inhalation, inh |
| `topical` | topical, topically |
| `transdermal` | transdermal |
| `eye` | eye, ocular, ophthalmic |
| `rectal` | rectal, pr |
| `intravenous` | intravenous, iv |
| `intramuscular` | intramuscular, im |
| `subcutaneous` | subcutaneous, subcut, sc, sq |

The formulary's own values (`tablet`, `capsule`, `inhaler`; `oral`, `inhaled`) are words in these tables.

**Value strings.** The entry summary stays three parts, `<strength>|<frequency>|<status>`, so every existing golden value is unchanged. Form and route have their own value strings: the vocabulary word, or `null` when absent. A form-route summary is `<form>|<route>`, for example `tablet|oral` or `null|null`. The interface shows an absent value as "Not stated".

**Storage.** An absent form or route is an absent property, not `null`. Canonical JSON omits absent properties, so an entry that states neither has exactly the same canonical JSON, and every commit built only from such entries has exactly the same id, as before this change. Case files and commits saved before this change therefore still import and still verify.

## 3. Merge (N-way, unanimity rule)

Input: two or more valid `SourceList`s with unique ids, and an optional base commit.

```
ids  = source ids sorted ascending
keys = union of drugKeys, sorted ascending
for k in keys:
  listing = ids that list k
  found = []
  if len(listing) < len(ids):
      found.push(OMISSION with a claim for EVERY id; entry = null where the source does not list k)
  for (kind, field) in [(DOSE, strength), (FREQUENCY, frequency), (STATUS, status),
                        (FORM, form), (ROUTE, route)]:          # FORM, ROUTE: [route-form-compare]
      if the listing sources hold more than one distinct value of field:
          found.push(kind conflict with a claim for each LISTING source only)
  if found is empty: clean.push({ entry, agreedBy: ids, changeVsBase })
  else: conflicts.push(...found)       // drug is NOT in clean
```

Rules that follow from this:
- Unanimity is the only way to be clean. Absence counts as disagreement.
- A drug can have several conflicts (for example OMISSION and DOSE). Each is separate and has its own id.
- No rule chooses between values: not recency, not source kind, not majority.
- `changeVsBase` (only when a base commit is given): compare the clean entry with the base entry of the same drugKey. Missing in base is `added`. Equal values is `unchanged`. Anything else is `changed`. Without a base it is `null`.
- `removedVsBase`: base drugKeys that no source lists. Shown as information. The base never changes which conflicts appear.
- A clean or drafted entry is built from the first listing source by id (its `displayName`), with `flags` set to the sorted union of the flags of all listing sources. Compared fields are equal across them by construction.
- Output is canonical: the same result for any ordering of the input sources.
- **[route-form-compare]** Kind order is OMISSION, DOSE, FREQUENCY, STATUS, FORM, ROUTE. FORM and ROUTE come last so the order of every existing conflict is unchanged. `changeVsBase` compares all five fields; an absent form or route on both sides is equal.
- **[route-form-compare]** A FORM or ROUTE claim holds the claimant's whole entry, as every field claim does; a claimant whose form or route is absent is a claimant that did not state it. Such a claim is a real claim ("not stated"), not an omission.

Errors: `TOO_FEW_SOURCES`, `DUPLICATE_SOURCE_ID`, `INVALID_SOURCE` (a source with a blocking normaliser issue).

## 4. Resolution

A resolution is an event. Events are appended in order and numbered (`seq`). The effective resolution of a conflict is its latest valid event.

| Decision | Allowed on | Meaning | Validation |
|---|---|---|---|
| `include` | OMISSION | the drug belongs on the reconciled list | none |
| `exclude` | OMISSION | leave the drug off | none |
| `choose{source}` | DOSE, FREQUENCY, STATUS, FORM, ROUTE | accept that source's value | source must be a claimant, else `NOT_A_CLAIMANT` |
| `custom{value}` | DOSE, FREQUENCY, STATUS, FORM, ROUTE | a person types a new value | value must match the field type, else `INVALID_DECISION`; result is marked `manual` |
| `escalate` | any | ask a pharmacist | reason code must be `NEEDS_PHARMACIST_REVIEW` |

**[route-form-compare]** For FORM a `custom` value must be a `DoseForm` word, and for ROUTE a `Route` word, else `INVALID_DECISION`. A `custom` value can never be "not stated". A `choose` of a claimant whose form or route is absent is valid and leaves that field absent on the decided entry: the person chose "not stated", and the value is not filled in from anywhere.

Every decision needs a `reasonCode` (else `REASON_REQUIRED`). `NEEDS_PHARMACIST_REVIEW` is valid only with `escalate`. `note` is optional, at most 280 characters.

Authorisation: a conflict whose effective decision is `escalate` can only receive a non-escalate decision from role `pharmacist` (else `NOT_AUTHORISED`). A clinician may escalate any conflict. A pharmacist may decide any conflict.

State of a conflict:

```
open       --escalate--> escalated
open       --include/exclude/choose/custom--> resolved
escalated  --(pharmacist) include/exclude/choose/custom--> resolved
resolved   --any valid new decision--> resolved | escalated      (re-deciding is allowed)
any        --OMISSION exclude on the same drug--> superseded     (field conflicts of an excluded drug)
```

Supersession: when the effective decision on a drug's OMISSION conflict is `exclude`, every field conflict of that drug becomes `superseded` (no decision needed) and the drug is left off.

## 5. Draft and commit gating

`applyResolutions(merge, resolutions)` returns a `Draft`.
- `states`: as above. No resolution means `open`.
- `pendingCount`: number of `open` plus `escalated` conflicts.
- `canCommit` is true if and only if every conflict is `resolved` or `superseded`.
- A drug appears in `entries` only when it is fully decided:
  - clean drug: its clean entry;
  - drug with an OMISSION conflict: needs the OMISSION decided. `exclude` leaves it off. `include` needs every field conflict of the drug decided too;
  - drug with only field conflicts: needs each of them decided.
- Field values of an included drug: for a field with a resolved conflict, the resolved value (`choose` takes the chosen source's value, `custom` takes the typed value). For a field without a conflict, the single value all listing sources share. **[route-form-compare]** This applies to all five compared fields; a shared absent form or route stays absent.
- `effective` lists the latest event per conflict, sorted by `conflictId`, with `manual = decision.type === 'custom'`.

## 6. Commit, canonical JSON, hashing

`commitDraft` requires `canCommit` (else `UNRESOLVED_CONFLICTS`), a non-empty message of at most 200 characters, and an author role. Time comes from the injected `Clock`.

- `entries` come from the draft, `resolutions` from `draft.effective`, `agreements` from `merge.clean` (drugKey and agreedBy), `sourcesSeen` from the merge sources (id and asOf), sorted by id.
- `id` is the lower-case hex SHA-256 of the canonical JSON of the commit without its `id` field.
- Canonical JSON: object keys sorted ascending by UTF-16 code unit at every depth, no whitespace, array order preserved, `undefined` properties omitted, numbers as `JSON.stringify` prints them, no `NaN` or infinities (reject). Strings UTF-8 encoded before hashing.
- The UI shows the first 7 characters of an id.

## 7. History, diff, blame

- History is an array from root to head. `parentId` of each commit is the previous commit's id (root is `null`). Appending never changes earlier commits.
- `verifyChain` recomputes every id and checks every parent link. First failure gives `CHAIN_BROKEN` with the index.
- `log(history)`: head to root, each with id, message, author, at, `entries.length`, `resolutions.length`.
- `diffCommits(parent, commit)`: `added` and `removed` drugKeys, and `changed` as `{drugKey, field: 'strength' | 'frequency' | 'status', from, to}`. A root commit diffs against an empty list. **[route-form-compare]** `field` may also be `form` or `route`, with `from` and `to` as form or route value strings (`null` when absent). Field order inside one drug is strength, frequency, status, form, route. "Identical values" in blame below means all five compared fields.
- `blame(history)` returns one `BlameLine` per entry of the head commit, sorted by drugKey:
  `{ drugKey, blamedCommitId, reasonCodes: ReasonCode[], lastDecision: { commitId, reasonCodes } | null }`.
  - `blamedCommitId`: walk back from the head while the parent commit holds an entry with the same drugKey and identical values; the oldest commit of that unbroken run is blamed. This answers "when did this line last change".
  - `reasonCodes`: reason codes of the blamed commit's effective resolutions whose conflict has that drugKey (sorted, unique, escalations excluded). Empty means no decision was needed for that change.
  - `lastDecision`: the newest commit (head first, walking back) that has an effective resolution for that drugKey, with its reason codes. `null` if no commit ever recorded a decision for it. This answers "when did a person last decide this", even when the value did not change (metformin in the hero scenario).
  - Golden values for the hero scenario are in `expectedAfterDemoScript.blame` (commit indexes: 0 and 1 are the prior commits, 2 is the new commit).
- `replayPriorCommits(priorCommits, formulary)`: for each prior commit in order, normalise its items, build entries (all sources treated as agreed), commit with the stated author and time, no resolutions, parent chained. Ids are deterministic.

## 8. Worked example: the hero scenario

Normalised values (strength, frequency, status). "-" means not listed.

| Medicine | hospital | gp | pharmacy | patient | Result |
|---|---|---|---|---|---|
| Atorvastatin | 20 mg, 1/day, active | same | same | same | agreed by all 4 |
| Levothyroxine | 50 mcg, 1/day | same | same (0.05 mg) | same | agreed by all 4 |
| Pantoprazole | 40 mg, 1/day | same | same | same | agreed, added vs base |
| Metformin | 500 mg, 2/day | 500 mg, 2/day | 500 mg, 2/day | 500 mg, **1/day** | `metformin-tab::FREQUENCY` |
| Amlodipine | 5 mg | 5 mg | **10 mg** | 5 mg | `amlodipine-tab::DOSE` |
| Aspirin | active | **stopped** | active | active | `aspirin-tab::STATUS` |
| Paracetamol | 500 mg | 500 mg | 500 mg | **650 mg** | `paracetamol-tab::DOSE` |
| Cotrimoxazole | 800/160 mg, 2/day | - | - | - | `cotrimoxazole-tab::OMISSION` |
| Salbutamol inhaler | - | - | - | 100 mcg, prn | `salbutamol-inhaler::OMISSION` |

Six conflicts, three agreed. The `demoScript` in `data/scenarios/hero.json` resolves all six (amlodipine is escalated by the clinician, then decided by the pharmacist). `demoCommit` gives the sign-off message, author and time. The result is a nine-line reconciled list. `expectedAfterDemoScript` in the same file holds the golden entries, diff against the head prior commit, and blame. Golden tests do not assert commit ids for scenario commits; they assert that each id equals the SHA-256 of the canonical JSON recomputed independently, and they assert fixed vectors in `data/vectors/canonical.json`.

## 8a. Worked example: dosage form and route [route-form-compare]

Worked out by hand from sections 2a and 3 for the golden fixture `data/scenarios/route-form.json` (three sources, no prior commits, so `changeVsBase` is null and `removedVsBase` is empty). Strength, frequency and status agree on every row that all three sources list; only form, route and membership differ. Raw text is shown in quotes, the value read after it. "-" means the field is absent; "not listed" means the source does not list the medicine.

| Medicine (drugKey) | hospital | gp | pharmacy | Result |
|---|---|---|---|---|
| Metformin, 500 mg, 2/day (`metformin-tab`) | form "tab" = tablet; route "PO" = oral | "tablet" = tablet; "oral" = oral | "Tabs" = tablet; "by mouth" = oral | agreed, `tablet\|oral` |
| Atorvastatin, 20 mg, 1/day (`atorvastatin-tab`) | - ; - | - ; - | - ; - | agreed, `null\|null` |
| Prednisolone, 5 mg, 1/day (`prednisolone-tab`) | form "effervescent" = unreadable; - | - ; - | - ; - | agreed, `null\|null`; hospital has `UNPARSED_FORM` |
| Amoxicillin, 500 mg, 3/day (`amoxicillin-cap`) | "capsule" = capsule; - | "tablet" = tablet; - | - ; - | `amoxicillin-cap::FORM`; gp has `FORM_NOT_IN_FORMULARY` |
| Omeprazole, 20 mg, 1/day (`omeprazole-cap`) | - ; "oral" = oral | - ; - | - ; "PO" = oral | `omeprazole-cap::ROUTE` |
| Paracetamol, 500 mg, 4/day (`paracetamol-tab`) | "tablet" = tablet; - | "syrup" = syrup; - | not listed | `paracetamol-tab::OMISSION`, `paracetamol-tab::FORM`; gp has `FORM_NOT_IN_FORMULARY` |
| Salbutamol inhaler, 100 mcg, prn (`salbutamol-inhaler`) | "inhaler" = inhaler; "inhaled" = inhaled | "MDI" = inhaler; "inh" = inhaled | "inhaler" = inhaler; "oral" = oral | `salbutamol-inhaler::ROUTE`; pharmacy has `ROUTE_NOT_IN_FORMULARY` |

Expected conflicts, in order (claims as form or route value strings, OMISSION claims as entry summaries):

| Conflict id | Claims |
|---|---|
| `amoxicillin-cap::FORM` | gp `tablet`, hospital `capsule`, pharmacy `null` |
| `omeprazole-cap::ROUTE` | gp `null`, hospital `oral`, pharmacy `oral` |
| `paracetamol-tab::OMISSION` | gp `500 mg\|4/day\|active`, hospital `500 mg\|4/day\|active`, pharmacy not listed (`null`) |
| `paracetamol-tab::FORM` | gp `syrup`, hospital `tablet` (listing sources only) |
| `salbutamol-inhaler::ROUTE` | gp `inhaled`, hospital `inhaled`, pharmacy `oral` |

Clean: `atorvastatin-tab`, `metformin-tab`, `prednisolone-tab`, each agreed by gp, hospital and pharmacy. Five conflicts, three agreed. Per-source sorted issue codes: hospital `UNPARSED_FORM`; gp `FORM_NOT_IN_FORMULARY`; pharmacy `ROUTE_NOT_IN_FORMULARY`.

Things this example pins down: synonyms agree (metformin); "not stated" everywhere is agreement (atorvastatin); an unreadable form is not stated plus a flag, never a guess (prednisolone); "not stated" against a stated value is a conflict (amoxicillin pharmacy, omeprazole gp); a stated form that differs from the formulary is kept and flagged, and the drugKey is not changed (amoxicillin gp maps to `amoxicillin-cap`); FORM claims cover listing sources only and FORM sorts after OMISSION (paracetamol); a majority does not win (salbutamol, two against one).

The three existing scenarios state no route and only one form (patient's `Salbutamol`, form "tab", which only the patient lists), so this change adds no conflict, no issue and no value-string change to `hero.json`, `clean.json` or `messy.json`.

## 9. Error codes

| Code | Raised by |
|---|---|
| `TOO_FEW_SOURCES`, `DUPLICATE_SOURCE_ID`, `INVALID_SOURCE` | merge |
| `NOT_A_CLAIMANT`, `REASON_REQUIRED`, `NOT_AUTHORISED`, `INVALID_DECISION` | resolution validation |
| `UNRESOLVED_CONFLICTS`, `MESSAGE_REQUIRED` (empty or over 200 characters) | commit |
| `CANONICAL_INVALID` | canonicalise, commit |
| `CHAIN_BROKEN` | verifyChain |
| `CASEFILE_INVALID` | case file import |

## 10. Decisions and edge cases

- **Why unanimity, not a three-way merge against the base?** Medication reconciliation is about every list agreeing. A medicine one source never heard of is a discrepancy, not a clean addition. The base is used to label what changed and to build history, so the git workflow (branches, conflicts, commits, blame) is real without auto-applying anything.
- **Why a dispenser or patient list can never win automatically.** Nothing wins automatically. People choose.
- **Duplicate drug inside one source** is a blocking normaliser issue; the list is marked invalid and merge refuses it. Fixing the source is out of scope for v1.
- **Unmapped drugs** merge by slug. The same herbal remedy written two ways with the same words becomes one key.
- **Strength on a combination product** compares the whole value list.
- **Escalating then re-deciding**: allowed. The log keeps every event; the commit keeps the effective one.
- **[route-form-compare] Why form and route are read only from their own fields.** Reading "inhaler" out of a name like "Salbutamol inhaler" is free-text parsing, which is out of scope, and it would be a guess. If one list writes the form in the name and another in the form field, they show as a FORM conflict (stated against not stated). That is a false alarm a person clears with one decision; the opposite mistake would hide a real difference.
- **[route-form-compare] Why the formulary's form is never used as the value.** The drugKey already names a formulary product (`amoxicillin-cap`), but a source that writes "tablet" has said something different. Filling the form from the formulary would invent a value the source did not state (clinical-safety invariant 3) and would hide exactly this difference. The formulary is used only to raise `FORM_NOT_IN_FORMULARY` / `ROUTE_NOT_IN_FORMULARY`.
- **[route-form-compare] Why "not stated" against a stated value is a conflict.** It follows the existing rule that `null` never equals a value. Most lists do not write a route, so this rule makes FORM and ROUTE conflicts appear only when at least one list states one; when none do, all agree.
- **[route-form-compare] Why an absent property and not `null`.** Strength and frequency are always present as fields, so `null` was free. Form and route are new: storing them as absent keeps the canonical JSON, and so the commit ids, of every existing commit and case file unchanged.
