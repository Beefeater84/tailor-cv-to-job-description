# Task: take the signs of AI writing out of these texts

A reader who suspects that a machine wrote a text stops trusting it. Change the wording of the places named in `findings.json` so that they read as if a person had written them, and change nothing else.

- `texts.json`: all texts, in order. Texts with the same `list` are items of one list and are read together. `keep` has words that must stay as they are.
- `findings.json`: what is wrong. `ids` names the texts; when there are several, change as few of them as it takes.

## How to edit

- Change words and the shape of the sentence, never what it says. No new fact, no stronger verb, no cause that was not there: "built" does not become "designed", "helped" does not become "led", "and" does not become "which led to". When a plain word says less than the one it replaces, that is right; when it says more, it is wrong.
- Every number and every word of `keep` stays.
- Read the whole list before you change an item of it. When items share one opening or one pattern, turn one or two of them around; do not put all into a new common pattern.
- Plain words that the author would say aloud. No synonym for its own sake, and not a new word from the lists below.
- About as long as before, or shorter. One line, plain text. Write in the language and the grammar of the other texts: no "I" when they have none.
- When the finding needs something only the author knows, for example what an internal name stands for, do not guess: put the text into `flagged` with the question.

Then read every changed text once more beside the old one: would the author sign both as the same statement?

## Rules

{{rules}}
