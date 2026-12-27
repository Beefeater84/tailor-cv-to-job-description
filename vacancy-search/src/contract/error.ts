// The error thrown when a value breaks its contract.

/** A value does not match its contract. `violations` lists each failed check. */
export class ContractError extends Error {
  override name = "ContractError";

  constructor(
    readonly contract: string,
    readonly violations: string[],
  ) {
    super(`${contract} is invalid:\n${violations.map((violation) => `- ${violation}`).join("\n")}`);
  }
}
