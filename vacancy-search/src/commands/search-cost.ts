// `search:cost`: what a search would cost at most, for each source. It starts nothing and costs nothing.
import { planSearch, usd } from "../run/index.ts";
import { chosenSources, contextOf } from "./command.ts";
import type { Command } from "./command.ts";
import { json, notApplied, plain } from "./print.ts";

export const searchCost: Command = {
  name: "search:cost",
  usage: "<group-id> [--source <name>]... [--full] [--json]",
  summary: "show the maximum cost of a search for each source, without starting it",
  count: [1, 1],
  flags: ["full", "json"],
  options: ["source"],
  async run(call) {
    const { args, flags, options, host } = call;
    const context = contextOf(call);
    const only = chosenSources(context.sources, options.source!);
    const sources = context.sources.filter(({ name }) => !only || only.includes(name));
    const planned = await planSearch({ ...context, sources }, args[0]!, { full: flags.has("full") });
    if (flags.has("json")) host.out(json(planned));
    else {
      for (const { source, plan, since, problem } of planned) {
        if (!plan) {
          host.out(`${source}: cannot be used now. ${plain(problem!)}`);
          continue;
        }
        host.out(`${source}: ${plan.max_cost_usd > 0 ? `at most ${usd(plan.max_cost_usd)} USD` : "free"}${since ? `, only postings since ${since.slice(0, 10)}` : ""}`);
        for (const line of notApplied(plan.filter_use)) host.out(line);
      }
    }
    return planned.some(({ plan }) => plan) ? 0 : 1;
  },
};
