const initialRevision = 0;
const revisionStep = 1;
const nextRevision = (current: number): number => current + revisionStep;

export { initialRevision, nextRevision };
