#!/usr/bin/env node

const fs   = require("fs");
const path = require("path");
const { Validator, PowerSummary, DependencyResolver } = require("../core/validator");

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const [key, val] = arg.slice(2).split("=");
      args[key] = val !== undefined ? val : true;
    }
  }
  return args;
}

function printUsage() {
  console.log(`
Skill Tree Validator - CLI

Usage:
  node tools/validate.js --tree=path/to/tree.json [options]

Options:
  --tree=path        Path to skill tree JSON file (required)
  --out=path         Output directory (default: ./output)
  --report           Print full validation report to console
  --csv              Export node power summary and issue list as CSV
  --json             Export full validation results as JSON
  --path-to=node_id  Show minimum skill path to reach a node
  --cost-to=node_id  Show minimum point cost to reach a node
  --groups           Show mutual exclusion groups
  --install-order    Show valid unlock order (topological sort)
  --quiet            Only print summary, no individual issues

Examples:
  node tools/validate.js --tree=data/example_tree.json --report
  node tools/validate.js --tree=data/example_tree.json --csv --json
  node tools/validate.js --tree=data/example_tree.json --path-to=berserker_rage
  node tools/validate.js --tree=data/example_tree.json --groups
`);
}

function colorize(str, code) {
  return `\x1b[${code}m${str}\x1b[0m`;
}

const red    = s => colorize(s, 31);
const yellow = s => colorize(s, 33);
const green  = s => colorize(s, 32);
const cyan   = s => colorize(s, 36);
const gray   = s => colorize(s, 90);
const bold   = s => colorize(s, 1);

async function main() {
  const args = parseArgs(process.argv);

  if (args.help || args.h || !args.tree) {
    printUsage();
    return;
  }

  const treePath = path.resolve(args.tree);
  if (!fs.existsSync(treePath)) {
    console.error(red(`Tree file not found: ${treePath}`));
    process.exit(1);
  }

  const tree = JSON.parse(fs.readFileSync(treePath, "utf8"));
  const outDir = args.out || path.join(__dirname, "../output");
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`\n${bold("Skill Tree Validator")}`);
  console.log(`  Tree   : ${tree.meta?.name || path.basename(treePath)}`);
  console.log(`  Nodes  : ${tree.nodes?.length || 0}`);
  console.log(`  File   : ${treePath}\n`);

  const results = Validator.run(tree);
  const stats   = results.stats;

  if (args["path-to"]) {
    const targetId = args["path-to"];
    const pathNodes = DependencyResolver.minimumPathTo(tree, targetId);
    if (pathNodes.length === 0) {
      console.log(red(`Node "${targetId}" not found.`));
    } else {
      const totalCost = pathNodes.reduce((s, n) => s + (n.cost || 1), 0);
      console.log(bold(`Minimum path to "${targetId}":`));
      pathNodes.forEach((n, i) => {
        console.log(`  ${i+1}. ${n.name} (cost: ${n.cost || 1}, tier: ${n.tier || 0})`);
      });
      console.log(`  Total cost: ${totalCost} point(s)\n`);
    }
    return;
  }

  if (args["cost-to"]) {
    const cost = DependencyResolver.totalCostTo(tree, args["cost-to"]);
    const pathNodes = DependencyResolver.minimumPathTo(tree, args["cost-to"]);
    const target = pathNodes[pathNodes.length - 1];
    if (!target) {
      console.log(red(`Node "${args["cost-to"]}" not found.`));
    } else {
      console.log(`  Minimum cost to unlock "${target.name}": ${bold(String(cost))} point(s)`);
      console.log(`  Path length: ${pathNodes.length} node(s)\n`);
    }
    return;
  }

  if (args.groups) {
    const groups = DependencyResolver.exclusionGroups(tree);
    if (groups.length === 0) {
      console.log(gray("  No mutual exclusion groups found.\n"));
    } else {
      console.log(bold("Mutual exclusion groups:"));
      groups.forEach((group, i) => {
        const names = group.map(id => {
          const n = tree.nodes.find(n => n.id === id);
          return n ? `"${n.name}"` : id;
        });
        console.log(`  Group ${i + 1}: ${names.join(", ")}`);
      });
      console.log();
    }
    return;
  }

  if (args["install-order"]) {
    const order = DependencyResolver.buildInstallOrder(tree);
    console.log(bold("Valid unlock order (topological):"));
    order.forEach((n, i) => {
      const tier = n.tier ? gray(` [tier ${n.tier}]`) : "";
      console.log(`  ${String(i+1).padStart(3)}. ${n.name}${tier}`);
    });
    console.log();
    return;
  }

  if (args.report) {
    if (results.errors.length > 0) {
      console.log(bold(red(`Errors (${results.errors.length})`)));
      for (const iss of results.errors) {
        const nodeLabel = iss.node ? gray(` [${iss.node}]`) : "";
        console.log(`  ${red("!")} ${bold(iss.code)}${nodeLabel}`);
        console.log(`    ${iss.message}`);
      }
      console.log();
    }

    if (!args.quiet && results.warnings.length > 0) {
      console.log(bold(yellow(`Warnings (${results.warnings.length})`)));
      for (const iss of results.warnings) {
        const nodeLabel = iss.node ? gray(` [${iss.node}]`) : "";
        console.log(`  ${yellow("!")} ${bold(iss.code)}${nodeLabel}`);
        console.log(`    ${iss.message}`);
      }
      console.log();
    }

    if (!args.quiet && results.infos.length > 0) {
      console.log(bold(cyan(`Info (${results.infos.length})`)));
      for (const iss of results.infos) {
        const nodeLabel = iss.node ? gray(` [${iss.node}]`) : "";
        console.log(`  ${cyan("i")} ${bold(iss.code)}${nodeLabel}`);
        console.log(`    ${iss.message}`);
      }
      console.log();
    }
  }

  const passLabel = results.passed ? green("PASSED") : red("FAILED");
  console.log(`  ${bold("Result")} : ${passLabel}`);
  console.log(`  Errors   : ${results.errors.length > 0 ? red(String(results.errors.length)) : green("0")}`);
  console.log(`  Warnings : ${results.warnings.length > 0 ? yellow(String(results.warnings.length)) : green("0")}`);
  console.log(`  Infos    : ${cyan(String(results.infos.length))}`);
  console.log();
  console.log(`  Nodes          : ${stats.node_count}`);
  console.log(`  Root nodes     : ${stats.root_nodes}`);
  console.log(`  Leaf nodes     : ${stats.leaf_nodes}`);
  console.log(`  Max tier       : ${stats.max_tier}`);
  console.log(`  Total power    : ${stats.total_power_value}`);
  console.log(`  Exclusion pairs: ${stats.exclusion_pair_count}`);
  if (stats.branch_stats) {
    console.log();
    console.log(`  Branch breakdown:`);
    for (const [branch, bs] of Object.entries(stats.branch_stats)) {
      console.log(`    ${branch.padEnd(12)} ${bs.nodes} nodes  power:${String(bs.power).padStart(6)}  cost:${String(bs.cost).padStart(5)}`);
    }
  }
  console.log();

  if (args.csv) {
    const nodeCsv  = PowerSummary.toCSV(tree, results);
    const issueCsv = PowerSummary.issueCSV(results);
    const base     = path.basename(treePath, ".json");
    const np = path.join(outDir, `${base}_nodes.csv`);
    const ip = path.join(outDir, `${base}_issues.csv`);
    fs.writeFileSync(np, nodeCsv);
    fs.writeFileSync(ip, issueCsv);
    console.log(`  CSV (nodes) : ${np}`);
    console.log(`  CSV (issues): ${ip}`);
  }

  if (args.json) {
    const out = {
      meta:    { tree_name: tree.meta?.name, validated_at: new Date().toISOString(), file: treePath },
      passed:  results.passed,
      stats:   results.stats,
      errors:  results.errors,
      warnings: results.warnings,
      infos:   results.infos
    };
    const base = path.basename(treePath, ".json");
    const jp   = path.join(outDir, `${base}_validation.json`);
    fs.writeFileSync(jp, JSON.stringify(out, null, 2));
    console.log(`  JSON        : ${jp}`);
  }

  console.log();
  process.exit(results.passed ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
