// The errors thrown when a file breaks its contract.

/** A candidate profile does not match the contract: the schema or the references between objects. `violations` lists each failed check. */
export class ProfileError extends Error {
  override name = "ProfileError";

  constructor(readonly violations: string[]) {
    super(`Candidate profile is invalid:\n${violations.map((violation) => `- ${violation}`).join("\n")}`);
  }
}

/** A file or an answer of the writer's steps does not match its contract. `violations` lists each failed check. */
export class ContractError extends Error {
  override name = "ContractError";

  constructor(
    readonly contract: string,
    readonly violations: string[],
  ) {
    super(`${contract} is invalid:\n${violations.map((violation) => `- ${violation}`).join("\n")}`);
  }
}
