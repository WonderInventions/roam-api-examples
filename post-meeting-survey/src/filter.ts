// Which meetings get a survey. Roam sends meeting.ended for every transcribed
// meeting in your Roam, including quick drop-ins, so this is where to narrow
// that down. See "Choose which meetings get a survey" in the README.
import type { Roam } from "@roamhq/sdk";

// meeting.ended carries the same fields as /meeting.info, except videoStatus.
export type MeetingEnded = Omit<Roam.InfoMeetingResponse, "videoStatus">;

// Return false to skip a meeting. By default, every meeting with at least two
// people gets a survey.
export const shouldSurvey = (meeting: MeetingEnded): boolean => meeting.participantCount >= 2;
