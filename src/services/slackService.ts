import { App, BlockAction } from "@slack/bolt";
import prisma from "../config/database";
import { env } from "../config/env";
import type { PolicyDecision } from "./policyEngine";

const app = env.slackBotToken && env.slackSigningSecret
  ? new App({
      token: env.slackBotToken,
      signingSecret: env.slackSigningSecret,
    })
  : null;

export const notifySlack = async (
  repoFullName: string,
  prNumber: number,
  prAuthor: string,
  decision: PolicyDecision,
  riskScore: number,
  findingsCount: number,
  prUrl: string
): Promise<void> => {
  if (!app) {
    console.log("[Slack] No bot configured — skipping notification");
    return;
  }

  const color = decision.action === "approve" ? "#3fb950"
    : decision.action === "request_changes" ? "#d29922"
    : decision.action === "escalate_to_human" ? "#f85149"
    : "#58a6ff";

  const blocks = [
    {
      type: "header",
      text: { type: "plain_text", text: `PR #${prNumber} — ${repoFullName}` },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Action:* ${decision.action}\n*Risk Score:* ${riskScore}/100\n*Findings:* ${findingsCount}\n*Author:* ${prAuthor}\n*Reason:* ${decision.reason}`,
      },
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "View PR" },
          url: prUrl,
          action_id: "view_pr",
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Approve" },
          style: "primary",
          value: `${repoFullName}|${prNumber}|approve`,
          action_id: "darbaan_approve",
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Request Changes" },
          style: "danger",
          value: `${repoFullName}|${prNumber}|request_changes`,
          action_id: "darbaan_request_changes",
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Snooze" },
          value: `${repoFullName}|${prNumber}|snooze`,
          action_id: "darbaan_snooze",
        },
      ],
    },
  ];

  try {
    const links = await prisma.slackLink.findMany({
      where: { repo: { fullName: repoFullName }, notifyOn: { hasSome: [decision.action, "all"] } },
    });

    for (const link of links) {
      await app.client.chat.postMessage({
        channel: link.channel,
        attachments: [{ color, blocks }] as any,
        text: `Darbaan reviewed PR #${prNumber} — ${decision.action}`,
      });
    }
  } catch (err) {
    console.error("[Slack] Failed to send notification:", err);
  }
};

export const setupSlackHandler = (callback: (repoFullName: string, prNumber: number, action: string) => Promise<void>) => {
  if (!app) return;

  app.action(/darbaan_.+/, async ({ ack, body, action }) => {
    await ack();
    const act = action as unknown as BlockAction;
    const [repoFullName, prNumberStr, actionType] = (act as any).value.split("|");
    const prNumber = parseInt(prNumberStr, 10);

    if (actionType === "snooze") return;

    await callback(repoFullName, prNumber, actionType);
  });
};
