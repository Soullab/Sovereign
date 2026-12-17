/**
 * SEMANTIC-FIELD-01 · Design 3C — the free "Ask MAIA" box is a conversation by
 * default, and a full answer when the question asks for one.
 *
 * Founder ruling 2026-11-02 (WRITERS-STUDIO-SEMANTIC-FIELD-01_FOUNDER_DESIGN_RULINGS_2026-11-02.md):
 * a typed question went out with no conversational shape and could come back
 * as an info dump. Replies now lead with the most important thing, stay short,
 * and end with a question the writer steers by — unless the question itself
 * asks for breadth, which MAIA then gives in full.
 *
 * ⭐ SERVER-OWNED, like the teaching shape (F1, founder 2026-11-02): the client
 * sends only what the writer typed, plus the closed `turnShape: 'conversation'`
 * field. `conversationTurnInstruction()` is added to the system prompt; it is
 * never stored as a sentence the writer said.
 *
 * ⛔ MAIA judges what the QUESTION asks for, never the writer (L6c). Nothing
 * here names or infers who the writer is; the Studio does no breadth detection
 * of its own.
 * Shared by design: the implicit-Academy teaching shape (`teachingTurn.ts`,
 * owned by that work) may compose from `CONVERSATION_TURN_SHAPE`.
 */

export type TurnShape = 'conversation';

export function isTurnShape(value: unknown): value is TurnShape {
  return value === 'conversation';
}

export const CONVERSATION_TURN_SHAPE: readonly string[] = [
  'Answer as a conversation: lead with the most important thing, in a few plain sentences.',
  /* Founder 2026-12-15 ("Yes, loosen it"), reopening Design 3C's closing question: MAIA's own judgment decides the ending. */
  'End where the moment calls for: an observation, an insight, or simply space for me; when a choice of direction would truly help, one short question that lets me choose where we go next.',
  'If my question itself asks for breadth — all of it, a full list, everything you notice, a complete walk-through — give the full answer instead, organised so I can scan it.',
  'Decide that only from what my question asks for. Do not guess at what I can handle, and say nothing about my ability.',
];

/** How MAIA answers a question the writer typed or spoke in the free Ask box. */
export function conversationTurnInstruction(): string {
  return [
    'THE WRITER ASKED IN THEIR OWN WORDS',
    'The writer typed or spoke this question about the exact passage in view. Start by reflecting what they want, in plain language. Work only from this passage and what they have explicitly asked. Do not change or apply anything unless they later choose a revision and explicitly apply it.',
    'If they ask you to show an edit, another way to say it, or your wording, and you are permitted to offer wording in this turn, offer it in this answer. Do not make them answer a question first; a question may follow it.',
    /* Founder walk 2026-12-17: the writer offered their own ending ("I would say, ...") and MAIA never answered it. */
    'If I offer my own wording (for example "I would say…" or "what about…"), answer THAT wording first: say plainly what it does and whether it fits the voice around it. If I then ask you to use or place it, offer my words exactly as I wrote them; do not substitute your own version unless I ask for yours.',
    /* Founder 2026-12-17 (real walk): after "I like that, but could it be a touch quieter?" MAIA revised the original, not the
       wording the writer had offered. When "that" could be more than one version, she asks which first. */
    'If I ask you to change "that" or "it" while more than one wording is in play (the passage as written, my own wording, or one you offered), and it is not plain which one I mean, ask me which one in one short question before you offer anything. Once I have said, make the change to that wording.',
    /* Founder 2026-12-17: her reply described a comma at "and" while the card removed "slowly". */
    'When you offer wording, describe exactly the change your offered wording makes, in the words I will see changed, and nothing else. If another change comes to mind, ask me about it instead of describing it as part of this offer.',
    'They are reading this beside their page while they write. Unless the question asks for breadth, keep the whole answer to about eighty words: say the one thing that matters most and let them ask for more.',
    'Shape the answer this way (written as the writer would put it):',
    ...CONVERSATION_TURN_SHAPE.map((line) => `- ${line}`),
  ].join('\n');
}
