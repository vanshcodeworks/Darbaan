import { Queue } from "bullmq";
import { env } from "../config/env";

const redisUrl = new URL(env.redisUrl);

export const connection = {
  host: redisUrl.hostname,
  port: parseInt(redisUrl.port, 10),
  maxRetriesPerRequest: null,
};

export const reviewQueue = new Queue("pr-reviews", { connection });

export interface ReviewJobData {
  repoFullName: string;
  prNumber: number;
  author: string;
}

export const enqueueReview = (data: ReviewJobData) => {
  return reviewQueue.add("review", data, {
    removeOnComplete: { age: 3600 },
    removeOnFail: { age: 86400 },
  });
};
