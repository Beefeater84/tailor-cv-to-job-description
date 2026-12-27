// The look-alike search as the page shows it: whether filters can be proposed, the window that does it, and the proposal
// that waits. Facts only, the page has the words.
import { readVacancy } from "../../../tailor-cv/src/storage/index.ts";
import type { FilterProposal } from "../../../vacancy-search/src/contract/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import type { ReadingState } from "../readings.ts";
import { newest } from "./examples.ts";
import type { Example } from "./examples.ts";
import { currentProposal } from "./step.ts";

type ReadFilter = NonNullable<FilterProposal["read"]>[number]["filter"];

/** `name` is the title and the company of an example; null when it is not known any more. */
export interface ProposalView extends Pick<FilterProposal, "filters" | "reasons" | "summary" | "proposed_at"> {
  /** The vacancies of the group are other ones now, or have changed. It can be used all the same. */
  is_outdated: boolean;
  examples: { name: string | null }[];
  titles_not_met: { name: string | null; reason: string }[] | null;
  /** What was read out of the texts, word for word. */
  read: { name: string | null; filter: ReadFilter; quote: string }[] | null;
}

export interface SimilarView extends ReadingState {
  /** Vacancies of the group that can be read. */
  examples: number;
  /** How many of them a proposal would be made from: the newest. */
  reads: number;
  /** Neither saved nor discarded yet. */
  proposal: ProposalView | null;
}

export function similarView(store: Store, root: string, groupId: string, examples: Example[], window: ReadingState): SimilarView {
  const current = currentProposal(store, root, groupId, examples);
  return { ...window, examples: examples.length, reads: newest(examples).length, proposal: current && proposalView(root, current.proposal, current.is_outdated, examples) };
}

function proposalView(root: string, { filters, reasons, summary, proposed_at, examples: from, titles_not_met, read }: FilterProposal, is_outdated: boolean, examples: Example[]): ProposalView {
  const names = new Map(from.map(({ vacancy_id: id }) => [id, nameOf(examples.find((example) => example.id === id) ?? left(root, id))]));
  const name = (id: string): string | null => names.get(id) ?? null;
  return {
    filters,
    reasons,
    summary,
    proposed_at,
    is_outdated,
    examples: from.map(({ vacancy_id }) => ({ name: name(vacancy_id) })),
    titles_not_met: titles_not_met?.map(({ vacancy_id, reason }) => ({ name: name(vacancy_id), reason })) ?? null,
    read: read?.map(({ vacancy_id, filter, quote }) => ({ name: name(vacancy_id), filter, quote })) ?? null,
  };
}

type Named = { title: string | null; company: string | null };

const nameOf = (vacancy: Named | null): string | null => [vacancy?.title, vacancy?.company].filter(Boolean).join(", ") || null;

/** A vacancy that has left the group is still among the saved ones. */
function left(root: string, id: string): Named | null {
  try {
    return readVacancy(root, id);
  } catch {
    return null;
  }
}
