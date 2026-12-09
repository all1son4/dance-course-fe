import { after } from "next/server";

import { processNextOutboxJob } from "@/db/transactional-outbox";
import { logSafeError } from "@/lib/safe-error-log";
import { getStripeServer } from "@/lib/stripe-checkout";

import { processNextStripeWebhookInboxJob } from "./inbox-worker";
import { deliverStripeOutboxJob, STRIPE_OUTBOX_KINDS } from "./outbox-delivery";

type WorkerStatus = "dead_letter" | "empty" | "processed" | "retry" | "sent" | "skipped";

type WorkerCounts = Record<WorkerStatus, number>;

const createWorkerCounts = (): WorkerCounts => ({
  dead_letter: 0,
  empty: 0,
  processed: 0,
  retry: 0,
  sent: 0,
  skipped: 0,
});

const increment = (counts: WorkerCounts, status: WorkerStatus) => {
  counts[status] += 1;
};

const hasRetry = (result: Awaited<ReturnType<typeof runStripeBackgroundJobs>>) =>
  result.inbox.retry > 0 || result.outbox.retry > 0;

const waitFor = (delayMs: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs);
  });

export const runStripeBackgroundJobs = async ({
  inboxLimit = 8,
  outboxLimit = 16,
}: {
  inboxLimit?: number;
  outboxLimit?: number;
} = {}) => {
  const stripe = getStripeServer();

  if (!stripe) {
    throw new Error("stripe_background_worker_missing_secret_key");
  }

  const inbox = createWorkerCounts();
  const outbox = createWorkerCounts();

  for (let index = 0; index < inboxLimit; index += 1) {
    const result = await processNextStripeWebhookInboxJob({ stripe });
    increment(inbox, result.status);

    if (result.status === "empty") {
      break;
    }
  }

  // The admin alert renders the email/access outcome, so the registry order
  // (email first, alert second) doubles as the delivery order: each kind is
  // drained fully before the next one starts.
  for (const kind of STRIPE_OUTBOX_KINDS) {
    for (let index = 0; index < outboxLimit; index += 1) {
      const result = await processNextOutboxJob({
        deliver: (job) => deliverStripeOutboxJob({ job, stripe }),
        kinds: [kind],
      });
      increment(outbox, result.status);

      if (result.status === "empty") {
        break;
      }
    }
  }

  return { inbox, outbox };
};

const RETRY_PASS_DELAYS_MS = [5_500, 10_500, 20_500];

export const scheduleStripeBackgroundJobs = ({
  run = runStripeBackgroundJobs,
  schedule = after,
  wait = waitFor,
}: {
  run?: typeof runStripeBackgroundJobs;
  schedule?: (task: () => Promise<void>) => void;
  wait?: (delayMs: number) => Promise<void>;
} = {}): boolean => {
  try {
    schedule(async () => {
      try {
        let result = await run();
        // The queue's backoff is 5, 10, 20 s: follow it while the function has time
        // (about 45 s of the route's 60), so a short provider outage heals within a
        // minute; a longer one waits for the next webhook or the nightly run.
        for (const delayMs of RETRY_PASS_DELAYS_MS) {
          if (!hasRetry(result)) break;
          await wait(delayMs);
          result = await run();
        }
      } catch (error) {
        logSafeError("Stripe background jobs failed", error);
      }
    });

    return true;
  } catch (error) {
    // The inbox row is already durable. A later webhook, status poll, manual run, or
    // daily recovery can safely claim it if the hosting runtime rejects scheduling.
    logSafeError("Failed to schedule Stripe background jobs", error);

    return false;
  }
};
