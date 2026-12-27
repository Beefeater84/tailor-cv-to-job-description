// The tasks of Claude Code that were started from a page, one kind in each `Readings`: reading found vacancies, or
// proposing filters from the vacancies of a group. Every tab sees them, so that none offers
// to start the same again. Claude Code works in a window of its own, so how it goes on is seen only by its results.
import { HttpError } from "./http.ts";

export interface StartedReading {
  since: string;
  /** How many vacancies the button said. */
  wanted: number;
}

export interface ReadingState {
  /** The last start, until somebody says that its window is closed. */
  started: StartedReading | null;
  /** How many vacancies are being read, also when it was started in another way. */
  now: number;
  /** The last sign of life of the windows behind `now`; null without one. */
  touched_at: string | null;
}

/** How many vacancies of a group are being read now, and the last sign of life. */
export type ReadingNow = (root: string, groupId: string) => Pick<ReadingState, "now" | "touched_at">;

/** Gives back what the windows of a group were reading. */
export type CloseReading = (root: string, groupId: string) => void;

export class Readings {
  readonly #root: string;
  readonly #now: ReadingNow;
  readonly #close: CloseReading;
  readonly #started = new Map<string, StartedReading>();

  constructor(root: string, now: ReadingNow, close: CloseReading) {
    this.#root = root;
    this.#now = now;
    this.#close = close;
  }

  state(groupId: string): ReadingState {
    return { started: this.#started.get(groupId) ?? null, ...this.#now(this.#root, groupId) };
  }

  /** `after`: the start the page knows of. Another one means that it was pressed in another tab meanwhile. */
  start(groupId: string, wanted: number, after: unknown): void {
    const known = this.#started.get(groupId)?.since ?? null;
    if (after !== undefined && after !== known) throw new HttpError(409, "Claude Code was started for this group in another tab. Nothing was started now");
    this.#started.set(groupId, { since: new Date().toISOString(), wanted });
  }

  /** Starts it with its window. A window that does not open is no start. */
  async open<T>(groupId: string, wanted: number, after: unknown, open: () => Promise<T>): Promise<T> {
    this.start(groupId, wanted, after);
    try {
      return await open();
    } catch (error) {
      this.forget(groupId);
      throw error;
    }
  }

  forget(groupId: string): void {
    this.#started.delete(groupId);
  }

  /** The user says that its window is closed: nothing is being read any more, in every tab. */
  close(groupId: string): void {
    this.#close(this.#root, groupId);
    this.forget(groupId);
  }
}
