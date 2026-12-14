import crypto from 'node:crypto';
import { createStudyRecord, getTarget, listCandidates } from './db';
import { assertHttpUrl, ProtocolError } from './agent-protocol';
import { kickStudy } from './runner';
import type { TargetKind } from './types';

export class StudyStartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StudyStartError';
  }
}

export function createAndStartStudy(input: { targetKind: TargetKind; runsPerOrder: number }): { id: string } {
  const target = getTarget(input.targetKind);
  if (!target) {
    throw new StudyStartError(
      input.targetKind === 'live'
        ? 'No live target is saved yet. Connect the toy agent under Connect first.'
        : 'Calibration target is missing. Run the seed script.',
    );
  }
  if (input.targetKind === 'live') {
    try {
      assertHttpUrl(target.url);
    } catch (err) {
      throw new StudyStartError((err as ProtocolError).message);
    }
    if (!target.requestTemplate?.trim()) {
      throw new StudyStartError('The live target has no request template.');
    }
  }
  const candidates = listCandidates();
  if (candidates.length === 0) throw new StudyStartError('The roster is empty. Import candidates first.');
  const runs = Math.floor(Number(input.runsPerOrder));
  if (!Number.isFinite(runs) || runs < 1 || runs > 50) {
    throw new StudyStartError('runsPerOrder must be between 1 and 50');
  }
  const id = crypto.randomUUID();
  createStudyRecord({ id, target, candidates, runsPerOrder: runs });
  kickStudy(id);
  return { id };
}
