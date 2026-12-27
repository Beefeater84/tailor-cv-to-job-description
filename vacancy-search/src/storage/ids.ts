// The id of a group is the name of its folder in `data/groups/`.
import { SEARCH_SCHEMAS } from "../contract/index.ts";
import { StorageError } from "./error.ts";

const { pattern, maxLength } = SEARCH_SCHEMAS.groupSearch.definitions.folder_id;
const FOLDER_ID = new RegExp(pattern);

/** Throws unless the id can be the name of a group folder. Whether the group exists only `group.json` can say. */
export function checkGroupId(id: string): void {
  if (id.length > maxLength || !FOLDER_ID.test(id)) {
    throw new StorageError("invalid_id", `Not a valid group id: ${JSON.stringify(id)}`);
  }
}
