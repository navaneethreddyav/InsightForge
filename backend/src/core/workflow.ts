import { CancellationScope, condition, defineSignal, isCancellation, patched, proxyActivities, setHandler } from '@temporalio/workflow';

export interface ResearchRun {
  orgId: string;
  jobId: string;
}

export interface ResearchActivities {
  // Implementations must fence writes against cancellation and commit each stage idempotently.
  plan(run: ResearchRun): Promise<boolean>;
  collect(run: ResearchRun): Promise<boolean>;
  analyse(run: ResearchRun): Promise<boolean>;
  draft(run: ResearchRun): Promise<boolean>;
  reviewAndPublish(run: ResearchRun): Promise<boolean | 'awaiting_review'>;
  exportReport(run: ResearchRun): Promise<void>;
  deliverReport(run: ResearchRun): Promise<void>;
  recordFailure(run: ResearchRun): Promise<void>;
}

const work = proxyActivities<ResearchActivities>({
  startToCloseTimeout: '10 minutes',
  scheduleToCloseTimeout: '20 minutes',
  heartbeatTimeout: '30 seconds',
  retry: { initialInterval: '2 seconds', maximumInterval: '60 seconds', maximumAttempts: 3 },
});

export async function researchWorkflow(run: ResearchRun): Promise<void> {
  let reviewReady = false;
  setHandler(defineSignal('reviewReady'), () => { reviewReady = true; });
  try {
    if (!await work.plan(run) || !await work.collect(run) || !await work.analyse(run) ||
        !await work.draft(run)) return;
    let review = await work.reviewAndPublish(run);
    const reviewDeadline = Date.now() + 24 * 60 * 60 * 1000;
    while (review === 'awaiting_review') {
      const remaining = reviewDeadline - Date.now();
      if (remaining <= 0 || !await condition(() => reviewReady, remaining)) {
        await work.recordFailure(run);
        return;
      }
      reviewReady = false;
      review = await work.reviewAndPublish(run);
    }
    if (!review) return;
    await work.exportReport(run);
    if (patched('report-email-v1')) await work.deliverReport(run);
  } catch (error) {
    if (!isCancellation(error)) await CancellationScope.nonCancellable(() => work.recordFailure(run));
    throw error;
  }
}
