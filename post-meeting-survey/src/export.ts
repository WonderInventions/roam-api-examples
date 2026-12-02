// Prints every survey as CSV, one row per person per meeting:
//   node src/export.ts > answers.csv
// A blank answer cell means that question has not been answered.
import { allResponses } from "./store.ts";
import { QUESTIONS } from "./survey.ts";

const columns = ["meeting_id", "meeting_title", "meeting_start", "user_id", "user_name", "sent_at"];
const rows = allResponses().map((response) => [
  response.meetingId,
  response.meetingTitle,
  response.meetingStart,
  response.userId,
  response.userName,
  response.sentAt,
  ...QUESTIONS.map((question) => response.answers[question.id] ?? ""),
]);

const csvField = (value: string): string =>
  /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

for (const row of [[...columns, ...QUESTIONS.map((q) => q.id)], ...rows]) {
  process.stdout.write(`${row.map(csvField).join(",")}\n`);
}
