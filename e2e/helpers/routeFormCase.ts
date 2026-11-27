/**
 * Test helper: a case file built from the raw sources of data/scenarios/route-form.json with the core exporter.
 * No history, no decisions; scenarioId null so the import does not lean on the Start list.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportCaseFile, fixedClock, type CaseState, type RawSourceList } from '../../src/core/index';

interface Fixture {
  patient: CaseState['patient'];
  syntheticNotice: string;
  sources: RawSourceList[];
}

export function routeFormCaseFile(): string {
  const fx = JSON.parse(readFileSync(new URL('../../data/scenarios/route-form.json', import.meta.url), 'utf8')) as Fixture;
  const state: CaseState = { scenarioId: null, patient: fx.patient, syntheticNotice: fx.syntheticNotice, rawSources: fx.sources, history: [], resolutions: [] };
  const path = join(tmpdir(), `medgit-route-form-case-${process.pid}.json`);
  writeFileSync(path, exportCaseFile(state, fixedClock('2026-11-20T09:00:00Z')));
  return path;
}
