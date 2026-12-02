import { createServer, type IncomingMessage } from "node:http";
import { RoamClient, RoamEnvironment } from "@roamhq/sdk";
import { verifyWebhook } from "@roamhq/sdk/webhooks";
import { shouldSurvey, type MeetingEnded } from "./filter.ts";
import * as store from "./store.ts";
import { QUESTIONS, isComplete, renderSurvey, renderThanks } from "./survey.ts";

type WebhookEvent = { type?: string; data: unknown };

// Roam sends a Block Action when someone clicks a button
// See: https://developer.ro.am/docs/guides/block-kit#payload
type BlockActions = {
  type: string;
  user: { id: string };
  message?: { chatId: string; timestamp: number; threadTimestamp?: number };
  blockId?: string;
  value?: string;
};

type Recipient = { id: string; name: string };

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
  return value;
};

const webhookSecret = required("ROAM_WEBHOOK_SECRET");
const port = Number(process.env.PORT || 3000);

const roam = new RoamClient({
  token: required("ROAM_API_KEY"),
  environment: process.env.ROAM_API_URL || RoamEnvironment.Default,
  roamVersion: "2026-11-12",
  // Surveying a big meeting runs into the rate limit (1 request a second, in
  // bursts of up to 10). The client waits out each 429 using Retry-After.
  maxRetries: 5,
});

// TEST_RECIPIENT sends every survey to one person instead of the meeting's
// participants, so you can try the server on real meetings without messaging
// anyone else. It takes a user ID, or an email if the key has user:read.email.
const resolveTestRecipient = async (value: string | undefined): Promise<Recipient | undefined> => {
  if (!value) return undefined;
  const user = await roam.user.info(value.includes("@") ? { email: value } : { id: value });
  console.log(`TEST_RECIPIENT is set: every survey goes to user ${user.id}`);
  return { id: user.id, name: user.name };
};

const testRecipient = await resolveTestRecipient(process.env.TEST_RECIPIENT);

const handleWebhook = async (event: WebhookEvent): Promise<void> => {
  if (event.type !== "meeting.ended") {
    console.log(`Ignoring ${event.type ?? "unknown"} event`);
    return;
  }
  await sendSurveys(event.data as MeetingEnded);
};

const sendSurveys = async (meeting: MeetingEnded): Promise<void> => {
  const title = meeting.title || "Untitled meeting";

  // Every meeting includes quick drop-in conversations. Add rules to
  // shouldSurvey in src/filter.ts to survey fewer.
  if (!shouldSurvey(meeting)) {
    console.log(`Skipping meeting ${meeting.id}: shouldSurvey returned false`);
    return;
  }
  if (!meeting.participants) {
    console.warn(`Meeting ${meeting.id} has no participant list. Does the API key have user:read?`);
    return;
  }

  // Survey members only. Guests come from outside the organization.
  let recipients: Recipient[] = meeting.participants
    .filter((participant) => participant.type === "member")
    .map(({ id, name }) => ({ id, name }));
  if (testRecipient) {
    console.log(`Meeting ${meeting.id}: sending to TEST_RECIPIENT instead of ${recipients.length} member(s)`);
    recipients = [testRecipient];
  }

  for (const recipient of recipients) {
    // A delivery can be retried, so don't survey anyone twice about one meeting.
    // TEST_RECIPIENT skips this so you can send the same test meeting again.
    if (!testRecipient && store.hasSurvey(meeting.id, recipient.id)) continue;
    try {
      // sync makes the response include the message timestamp, which is how a
      // button click is matched back to this survey.
      const sent = await roam.chat.post({
        userIds: [recipient.id],
        blocks: renderSurvey(title, {}),
        sync: true,
      });
      if (!sent.chatId || sent.timestamp === undefined) {
        throw new Error("chat.post returned no chatId or timestamp");
      }
      store.addSurvey({
        meetingId: meeting.id,
        meetingTitle: title,
        meetingStart: meeting.start,
        userId: recipient.id,
        userName: recipient.name,
        chatId: sent.chatId,
        messageTimestamp: sent.timestamp,
      });
      console.log(`Meeting ${meeting.id}: sent survey to user ${recipient.id}`);
    } catch (err) {
      console.error(`Meeting ${meeting.id}: could not send survey to user ${recipient.id}:`, err);
    }
  }
};

const handleInteraction = async (action: BlockActions): Promise<void> => {
  // Modal interactions arrive here too, without a message.
  if (action.type !== "block_actions" || !action.message) return;
  const { chatId, timestamp, threadTimestamp } = action.message;

  const survey = store.getSurvey(chatId, timestamp);
  if (!survey) {
    console.warn(`Click on message ${chatId}/${timestamp}, which is not a survey this server sent`);
    return;
  }

  // A survey sent before QUESTIONS was edited can still send an old answer.
  const question = QUESTIONS.find((q) => q.id === action.blockId);
  const answer = action.value;
  if (!question || !answer || !question.options.some((option) => option.value === answer)) {
    console.warn(`Survey ${survey.id}: ignoring unknown answer ${action.blockId}=${answer}`);
    return;
  }

  store.saveAnswer(survey.id, question.id, answer);
  const answers = store.getAnswers(survey.id);

  // Replace the message to show the answer. Once every question has one, the
  // thanks message drops the buttons so the survey can't be answered again.
  await roam.chat.update({
    chatId,
    timestamp,
    threadTimestamp,
    blocks: isComplete(answers)
      ? renderThanks(survey.meetingTitle, answers)
      : renderSurvey(survey.meetingTitle, answers),
  });
};

const routes: Record<string, (payload: unknown) => Promise<void>> = {
  "/webhooks/roam": (payload) => handleWebhook(payload as WebhookEvent),
  "/interactivity": (payload) => handleInteraction(payload as BlockActions),
};

const readBody = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
};

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  const handle = routes[path];
  if (req.method === "GET" && path === "/") {
    res.writeHead(200, { "Content-Type": "text/plain" }).end("roam-post-meeting-survey is running\n");
    return;
  }
  if (req.method !== "POST" || !handle) {
    res.writeHead(404).end();
    return;
  }

  let payload: unknown;
  try {
    // Webhook deliveries and button clicks are both signed with the API key's
    // webhook signing secret.
    payload = verifyWebhook(await readBody(req), req.headers, webhookSecret);
  } catch (err) {
    console.warn(`Rejected a request to ${path}:`, err instanceof Error ? err.message : err);
    res.writeHead(401).end();
    return;
  }

  // Roam waits only 3 seconds for the Interactivity URL to answer, and surveying
  // a big meeting takes longer than that. Acknowledge first, then do the work.
  res.writeHead(200).end();
  handle(payload).catch((err) => console.error(`Handling ${path} failed:`, err));
});

server.listen(port, () => {
  console.log(`Listening on http://localhost:${port} (POST /webhooks/roam, POST /interactivity)`);
});
