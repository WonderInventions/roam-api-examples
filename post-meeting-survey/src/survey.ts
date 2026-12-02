// The survey message, as Block Kit blocks: https://developer.ro.am/docs/guides/block-kit

export type Question = {
  id: string;
  text: string;
  options: { value: string; label: string }[];
};

// Edit these to change the survey. Each question takes two blocks and a message
// holds at most 10, so this layout fits up to four questions.
export const QUESTIONS: Question[] = [
  {
    id: "effective",
    text: "Was this meeting effective?",
    options: [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
    ],
  },
  {
    id: "on_time",
    text: "Did the meeting start and end on time?",
    options: [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
    ],
  },
];

/** Question id → the option value the person picked. */
export type Answers = Record<string, string>;

type Text = { type: "plain_text" | "mrkdwn"; text: string };
type Button = {
  type: "button";
  text: Text;
  action_id: string;
  value: string;
  style?: "primary";
};
export type Block =
  | { type: "header"; text: Text }
  | { type: "section"; text: Text }
  | { type: "context"; elements: Text[] }
  | { type: "actions"; block_id: string; elements: Button[] };

const plain = (text: string): Text => ({ type: "plain_text", text });
const markdown = (text: string): Text => ({ type: "mrkdwn", text });
const truncate = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

// Each question is a row of buttons rather than radio buttons in an `input`
// block, because Android does not draw radio buttons inside `input`. A click
// records that one answer right away, so there is no Submit button. Once a
// question is answered, its buttons are replaced with the answer.
export const renderSurvey = (meetingTitle: string, answers: Answers): Block[] => [
  { type: "header", text: plain(truncate(`Quick survey: ${meetingTitle}`, 150)) },
  {
    type: "context",
    elements: [markdown("About the meeting that just ended. Your answers are saved with your name.")],
  },
  ...QUESTIONS.flatMap((question): Block[] => {
    const answer = question.options.find((option) => option.value === answers[question.id]);
    return [
      { type: "section", text: markdown(`**${question.text}**`) },
      answer
        ? { type: "context", elements: [markdown(`✓ ${answer.label}`)] }
        : {
            type: "actions",
            block_id: question.id,
            elements: question.options.map((option) => ({
              type: "button",
              text: plain(option.label),
              action_id: `${question.id}_${option.value}`,
              value: option.value,
            })),
          },
    ];
  }),
];

export const renderThanks = (meetingTitle: string, answers: Answers): Block[] => [
  { type: "section", text: markdown(`Thanks! Your answers about **${meetingTitle}** were recorded.`) },
  {
    type: "context",
    elements: QUESTIONS.map((question) => {
      const label = question.options.find((o) => o.value === answers[question.id])?.label;
      return markdown(`${question.text} **${label ?? "–"}**`);
    }),
  },
];

export const isComplete = (answers: Answers): boolean =>
  QUESTIONS.every((question) => question.id in answers);
