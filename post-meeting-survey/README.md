# Roam post-meeting survey

This is a small example app for sending surveys after meetings in Roam.

It creates a survey bot that sends everyone in a meeting a short survey when the meeting ends and
records their answers in a SQLite database.

The default survey looks like this:

```
Quick survey: Weekly Team Standup
About the meeting that just ended. Your answers are saved with your name.

Was this meeting effective?                 [ Yes ] [ No ]
Did the meeting start and end on time?      [ Yes ] [ No ]
```

But it can be customized. This is intended as a reference for developers or AI agents who want to
build something similar.

## How it works

1. Roam sends the [`meeting.ended`](https://developer.ro.am/docs/webhooks/meeting-ended)
   webhook to `/webhooks/roam` when a meeting's transcript and summary are ready.
2. The server sends each member who was in the meeting a direct message from
   your bot, built with [Block Kit](https://developer.ro.am/docs/guides/block-kit).
3. A click on an answer goes to `/interactivity`. The server saves it and
   replaces that question's buttons with the answer.
4. `npm run --silent export > answers.csv` writes every survey and its answers
   to a CSV file.

It uses the [`@roamhq/sdk`](https://developer.ro.am/docs/guides/sdks) TypeScript
client and has no other runtime dependencies.

## Set up

> [!NOTE]
> You will need to be an admin in your Roam to set this up.

1. **Create an API key.** In **Roam Administration > Developer**, click
   **Add API Key**. The survey bot will use the name and icon for this app when
   it sends messages to users. So you should choose a name that won't be confusing
   to users who receive messages from the bot (e.g. "Post Meeting Survey")
   
2. Under **Permissions**, add:

   | Scope | Why |
   | --- | --- |
   | `meetings:read` | Receive `meeting.ended` |
   | `admin:meetings:read` | Receive `meeting.ended` for every meeting in your Roam, not just meetings the bot was in |
   | `user:read` | Include the participants in the event |
   | `chat:send_message` | Send and update the survey |
   | `user:read.email` | Optional: only needed to set `TEST_RECIPIENT` by email |

3. **Set the Interactivity URL.** Under **Interactions**, click
   **Add Interactivity URL** and enter `https://<your host>/interactivity`.

4. **Subscribe to `meeting.ended`.** Under **Webhooks**, add
   `https://<your host>/webhooks/roam` and subscribe it to `meeting.ended`.

5. **Configure the server.** Copy `.env.example` to `.env` and fill in the API
   key and the webhook signing secret (`whsec_…`) from the same page. If you store
   secrets a different way you can use `.env.example` as a reference for what you
   need.

6. **Run it.**

   ```bash
   npm install
   npm start
   ```

## Try before a meeting

Roam allows you to test a webhook URL when creating an app (or when editing an existing one).

You can test that webhooks are working by setting a `TEST_RECIPIENT` in your `.env` file.

The easiest way to do this is to set it to your email in Roam, but note that you will need the
`user:read.email` scope for this to work. Alternatively, you can find your user ID directly and
set it to that.

Then, under **Webhooks**, pick `meeting.ended` and click **Test Webhook URL**.
Roam sends a sample event built from a recent meeting in your Roam, and the
survey arrives as a direct message from your bot. Answer it, then run
`npm run --silent export` to see the result.

Remove `TEST_RECIPIENT` when you are ready to survey real participants.

> [!WARNING]
> The webhook test replays your most recent meeting. So if `TEST_RECIPIENT` is not set, testing
> the webhook will send a test survey to the people who were in that meeting.

## Customize it

- **Questions:** edit `QUESTIONS` in `src/survey.ts`. The layout fits up to four
  questions, each with its own buttons.
- **Which meetings:** see [Choose which meetings get a survey](#choose-which-meetings-get-a-survey).
- **Anonymous answers:** answers are saved with the person who gave them. To
  make them anonymous, see the comment above the tables in `src/store.ts`.
- **Where answers go:** `src/store.ts` is the only file that touches storage.
  Replace it to write to your own database or spreadsheet.

### Choose which meetings get a survey

Every conversation in Roam counts as a meeting, including quick drop-ins.
`shouldSurvey` in `src/filter.ts` decides which ones get a survey: return
`false` to skip a meeting. By default it surveys every meeting with at least two
people:

```ts
export const shouldSurvey = (meeting: MeetingEnded): boolean => meeting.participantCount >= 2;
```

To survey only meetings with "standup" in the title:

```ts
export const shouldSurvey = (meeting: MeetingEnded): boolean =>
  meeting.participantCount >= 2 && meeting.title.toLowerCase().includes("standup");
```

To survey only meetings hosted by certain people (the host's `email` needs the
`user:read.email` scope):

```ts
const SURVEY_HOSTS = ["ana@example.com", "sam@example.com"];

export const shouldSurvey = (meeting: MeetingEnded): boolean =>
  meeting.host?.email !== undefined && SURVEY_HOSTS.includes(meeting.host.email);
```

To survey only meetings you were in:

```ts
export const shouldSurvey = (meeting: MeetingEnded): boolean =>
  meeting.participants?.some((participant) => participant.email === "you@example.com") ?? false;
```

`meeting.ended` includes the meeting's `title`, `start`, `participantCount`,
`hasVideo` (whether it was recorded), `host`, and `participants`. Each
participant has a `type` (`member` or `guest`), `id`, `name`, and, with
`user:read.email`, `email`.

> [!NOTE]
> These rules decide who gets a survey, not what the bot receives. With
> `admin:meetings:read`, Roam still sends the bot `meeting.ended` for every
> transcribed meeting in your Roam, including its summary and action items.

## Things to know

- `meeting.ended` is only sent for transcribed meetings. Meetings without Magic Minutes won't receive a survey
- Guests are not surveyed, only members of your organization.

## Configuration

| Variable | Required | Default | |
| --- | --- | --- | --- |
| `ROAM_API_KEY` | Yes | | The API key |
| `ROAM_WEBHOOK_SECRET` | Yes | | The webhook signing secret (`whsec_…`) |
| `ROAM_API_URL` | | `https://api.ro.am/v1` | |
| `PORT` | | `3000` | |
| `TEST_RECIPIENT` | | | Send every survey to this user ID or email instead |
| `DB_PATH` | | `survey.db` | SQLite file for surveys and answers |

`npm run check` type-checks the code. Node runs the TypeScript files directly,
so there is no build step.
