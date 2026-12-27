// The id of a group is the name of its folder in `data/groups/`.
import { StorageError } from "./error.ts";

/** Throws unless the id can be the name of a group folder. Whether the group exists only `group.json` can say. */
export function checkGroupId(id: string): void {
  if (id.length > 80 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
    throw new StorageError("invalid_id", `Not a valid group id: ${JSON.stringify(id)}`);
  }
}
