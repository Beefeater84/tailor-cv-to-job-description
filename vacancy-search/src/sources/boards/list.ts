// The company boards that are searched: the list of the module, changed by the optional file `search-boards.json` of the
// data root: { "add": [{ "company": "Acorn", "system": "ashby", "board": "acorn" }], "off": ["greenhouse/birch"] }.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject, textOf } from "../json.ts";
import LIST from "./boards.json" with { type: "json" };

export const SYSTEMS = ["ashby", "greenhouse", "lever"] as const;
export type System = (typeof SYSTEMS)[number];

export interface Board {
  /** Name of the company: Ashby and Lever do not give it. */
  company: string;
  system: System;
  /** Name of the board in the URLs of the system. */
  board: string;
}

export const BOARDS_FILE = "search-boards.json";

/** "ashby/acorn". The systems do not tell case apart in the name of a board. */
export function boardKey({ system, board }: Pick<Board, "system" | "board">): string {
  return `${system}/${board}`.toLowerCase();
}

const isSystem = (value: unknown): value is System => SYSTEMS.some((system) => system === value);

/** The name goes into a URL. */
const isBoardName = (value: string): boolean => /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(value);

function readChanges(path: string): { add: Board[]; off: string[] } {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { add: [], off: [] };
    throw error;
  }
  const refuse = (what: string): never => {
    throw new Error(`${path}: ${what}`);
  };
  let file: unknown;
  try {
    file = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch (error) {
    throw new Error(`${path} is not JSON: ${(error as Error).message}`, { cause: error });
  }
  if (!isObject(file)) return refuse('must be an object with "add" and "off"');
  const unknown = Object.keys(file).filter((key) => key !== "add" && key !== "off");
  if (unknown.length > 0) refuse(`has the unknown key "${unknown[0]}"; known are "add" and "off"`);
  const { add = [], off = [] } = file;
  if (!Array.isArray(add) || !Array.isArray(off)) return refuse('"add" and "off" must be lists');
  return {
    add: add.map((item: unknown, i) => {
      const { company, system, board } = isObject(item) ? item : {};
      if (!textOf(company) || !isSystem(system) || typeof board !== "string" || !isBoardName(board)) {
        return refuse(`"add", item ${i + 1}: needs "company", "board" and "system" (${SYSTEMS.join(", ")})`);
      }
      return { company: company as string, system, board };
    }),
    off: off.map((item: unknown, i) => {
      const [system, board, ...rest] = typeof item === "string" ? item.split("/") : [];
      if (!isSystem(system) || !board || rest.length > 0) return refuse(`"off", item ${i + 1}: must be like "ashby/acorn"`);
      return boardKey({ system, board });
    }),
  };
}

/** The boards of one system. `unknownOff` are boards of it that the file switches off and that no list has. */
export function readBoards(system: System, dataRoot: string): { boards: Board[]; unknownOff: string[] } {
  const { add, off } = readChanges(join(dataRoot, BOARDS_FILE));
  // A board that is in both lists is taken from the file: its company may be written better there.
  const all = new Map([...(LIST as Board[]), ...add].filter((board) => board.system === system).map((board) => [boardKey(board), board]));
  const unknownOff = off.filter((key) => key.startsWith(`${system}/`) && !all.delete(key));
  return { boards: [...all.values()], unknownOff };
}
