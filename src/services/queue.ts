import { Queue } from "bullmq";
import { env } from "../config/env";

const MAX_JOB_SIZE_BYTES = 1024 * 10;

const redisUrl = new URL(env.redisUrl);

export const connection = {
  host: redisUrl.hostname,
  port: parseInt(redisUrl.port, 10),
  maxRetriesPerRequest: null,
};

export const reviewQueue = new Queue("pr-reviews", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: { age: 3600 },
    removeOnFail: { age: 86400 },
  },
});

export interface ReviewJobData {
  repoFullName: string;
  prNumber: number;
  headSha: string;
  author: string;
  installationId?: number;
}

export class PayloadTooLargeError extends Error {
  constructor(size: number) {
    super(`Job payload exceeds maximum size (${size} > ${MAX_JOB_SIZE_BYTES} bytes)`);
    this.name = "PayloadTooLargeError";
  }
}

export const enqueueReview = (data: ReviewJobData) => {
  const size = new TextEncoder().encode(JSON.stringify(data)).length;
  if (size > MAX_JOB_SIZE_BYTES) {
    throw new PayloadTooLargeError(size);
  }
  return reviewQueue.add("review", data);
};
