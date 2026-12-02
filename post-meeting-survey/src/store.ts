// Survey state in a local SQLite file. Swap this for your own database when you
// run more than one copy of the server.
import { DatabaseSync } from "node:sqlite";
import type { Answers } from "./survey.ts";

export type Survey = {
  id: number;
  meetingTitle: string;
};

export type Response = {
  meetingId: string;
  meetingTitle: string;
  meetingStart: string;
  userId: string;
  userName: string;
  sentAt: string;
  answers: Answers;
};

const db = new DatabaseSync(process.env.DB_PATH || "survey.db");

// Answers are tied to people: each answer belongs to a survey, and each survey
// records who it was sent to. For an anonymous survey, store answers against
// the meeting instead of the survey, and leave user_id and user_name out of
// the export. The server still needs surveys.user_id to stop people answering
// twice, so someone with the database could still match a survey to its
// sender.
db.exec(`
  CREATE TABLE IF NOT EXISTS surveys (
    id INTEGER PRIMARY KEY,
    meeting_id TEXT NOT NULL,
    meeting_title TEXT NOT NULL,
    meeting_start TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    message_timestamp INTEGER NOT NULL,
    sent_at TEXT NOT NULL,
    UNIQUE (chat_id, message_timestamp)
  );
  CREATE INDEX IF NOT EXISTS surveys_by_meeting ON surveys (meeting_id, user_id);
  CREATE TABLE IF NOT EXISTS answers (
    survey_id INTEGER NOT NULL REFERENCES surveys (id),
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    answered_at TEXT NOT NULL,
    PRIMARY KEY (survey_id, question)
  );
`);

export const hasSurvey = (meetingId: string, userId: string): boolean =>
  db.prepare("SELECT 1 FROM surveys WHERE meeting_id = ? AND user_id = ?").get(meetingId, userId) !==
  undefined;

export const addSurvey = (survey: {
  meetingId: string;
  meetingTitle: string;
  meetingStart: string;
  userId: string;
  userName: string;
  chatId: string;
  messageTimestamp: number;
}): void => {
  db.prepare(
    `INSERT INTO surveys
       (meeting_id, meeting_title, meeting_start, user_id, user_name, chat_id, message_timestamp, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    survey.meetingId,
    survey.meetingTitle,
    survey.meetingStart,
    survey.userId,
    survey.userName,
    survey.chatId,
    survey.messageTimestamp,
    new Date().toISOString(),
  );
};

/** The survey posted as the message at chatId + messageTimestamp. */
export const getSurvey = (chatId: string, messageTimestamp: number): Survey | undefined => {
  const row = db
    .prepare("SELECT id, meeting_title FROM surveys WHERE chat_id = ? AND message_timestamp = ?")
    .get(chatId, messageTimestamp);
  if (!row) return undefined;
  return { id: Number(row.id), meetingTitle: String(row.meeting_title) };
};

export const saveAnswer = (surveyId: number, question: string, answer: string): void => {
  db.prepare(
    `INSERT INTO answers (survey_id, question, answer, answered_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (survey_id, question) DO UPDATE SET answer = excluded.answer, answered_at = excluded.answered_at`,
  ).run(surveyId, question, answer, new Date().toISOString());
};

export const getAnswers = (surveyId: number): Answers => {
  const rows = db.prepare("SELECT question, answer FROM answers WHERE survey_id = ?").all(surveyId);
  return Object.fromEntries(rows.map((row) => [String(row.question), String(row.answer)]));
};

/** Every survey sent, oldest first, including ones nobody answered. */
export const allResponses = (): Response[] => {
  const surveys = db
    .prepare(
      `SELECT id, meeting_id, meeting_title, meeting_start, user_id, user_name, sent_at
       FROM surveys ORDER BY id`,
    )
    .all();
  return surveys.map((row) => ({
    meetingId: String(row.meeting_id),
    meetingTitle: String(row.meeting_title),
    meetingStart: String(row.meeting_start),
    userId: String(row.user_id),
    userName: String(row.user_name),
    sentAt: String(row.sent_at),
    answers: getAnswers(Number(row.id)),
  }));
};
