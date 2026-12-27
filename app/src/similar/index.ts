// The look-alike search: how similar found vacancies are to the vacancies of the group, and filters proposed from them.
export { MOST_EXAMPLES, examplesVersion, readExamples } from "./examples.ts";
export type { Example, ExampleFacts, GroupExamples } from "./examples.ts";
export { similarGroup } from "./list.ts";
export type { SimilarGroup } from "./list.ts";
export { acceptProposal, closeProposals, currentProposal, openProposals, prepareProposal, proposalTouchedAt } from "./step.ts";
export type { AcceptedProposal, CurrentProposal, PreparedProposal } from "./step.ts";
export { similarView } from "./view.ts";
export type { ProposalView, SimilarView } from "./view.ts";
