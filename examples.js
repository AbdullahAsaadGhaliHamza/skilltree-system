const path = require("path");
const fs   = require("fs");
const { Validator, PowerSummary, DependencyResolver, SkillGraph } = require("./core/validator");

const tree = JSON.parse(fs.readFileSync(path.join(__dirname, "data/example_tree.json"), "utf8"));

function example_basic_validation() {
  console.log("=== Example 1: Basic validation ===\n");

  const results = Validator.run(tree);
  console.log(`  Result   : ${results.passed ? "PASSED" : "FAILED"}`);
  console.log(`  Errors   : ${results.errors.length}`);
  console.log(`  Warnings : ${results.warnings.length}`);
  console.log(`  Infos    : ${results.infos.length}`);
  console.log(`  Nodes    : ${results.stats.node_count}`);
  console.log(`  Max tier : ${results.stats.max_tier}`);
  console.log(`  Power    : ${results.stats.total_power_value}\n`);
}

function example_issue_breakdown() {
  console.log("=== Example 2: Issue breakdown by code ===\n");

  const results = Validator.run(tree);
  const byCodes = {};
  const all = [...results.errors, ...results.warnings, ...results.infos];
  for (const iss of all) {
    if (!byCodes[iss.code]) byCodes[iss.code] = { type: iss.type, count: 0 };
    byCodes[iss.code].count++;
  }

  const sorted = Object.entries(byCodes).sort((a, b) => b[1].count - a[1].count);
  for (const [code, { type, count }] of sorted) {
    const sym = type === "error" ? "!" : type === "warning" ? "!" : "i";
    console.log(`  ${sym} ${code.padEnd(30)} x${count}`);
  }
  console.log();
}

function example_power_summary() {
  console.log("=== Example 3: Power budget summary ===\n");

  const results = Validator.run(tree);
  const rows = PowerSummary.perNode(tree);

  console.log("  Top 8 nodes by total power:\n");
  console.log("  " + "Node".padEnd(24) + "Branch".padEnd(12) + "Tier".padEnd(6) + "PV/rank".padEnd(10) + "Total PV");
  console.log("  " + "-".repeat(60));

  for (const r of rows.slice(0, 8)) {
    console.log("  " +
      r.name.slice(0, 22).padEnd(24) +
      (r.branch || "-").padEnd(12) +
      String(r.tier).padEnd(6) +
      String(r.power_value).padEnd(10) +
      r.total_power
    );
  }

  const total = rows.reduce((s, r) => s + r.total_power, 0);
  const budget = tree.power_budget?.global_max || "none";
  console.log(`\n  Total: ${total}  Budget: ${budget}  ${budget !== "none" ? `(${(total/budget*100).toFixed(1)}%)` : ""}\n`);
}

function example_dependency_paths() {
  console.log("=== Example 4: Minimum dependency paths ===\n");

  const targets = ["berserker_rage", "grand_mastery", "unbreakable", "tactician"];
  for (const targetId of targets) {
    const pathNodes = DependencyResolver.minimumPathTo(tree, targetId);
    const cost = pathNodes.reduce((s, n) => s + (n.cost || 1), 0);
    const names = pathNodes.map(n => n.name).join(" -> ");
    console.log(`  ${(targetId).padEnd(20)} (${cost} pts): ${names}`);
  }
  console.log();
}

function example_exclusion_groups() {
  console.log("=== Example 5: Mutual exclusion groups ===\n");

  const groups = DependencyResolver.exclusionGroups(tree);
  if (groups.length === 0) {
    console.log("  No exclusion groups found.\n");
    return;
  }
  groups.forEach((group, i) => {
    const names = group.map(id => {
      const n = tree.nodes.find(n => n.id === id);
      return n ? `"${n.name}"` : id;
    });
    console.log(`  Group ${i + 1}: ${names.join(" XOR ")}`);
  });
  console.log();
}

function example_inject_errors() {
  console.log("=== Example 6: Injecting deliberate errors ===\n");

  const badTree = JSON.parse(JSON.stringify(tree));

  badTree.nodes.push({
    id: "orphan_node",
    name: "Orphan Node",
    branch: "offense",
    tier: 3,
    requires: ["nonexistent_skill"],
    excludes: [],
    cost: 1, max_rank: 1,
    stats: {}, power_value: 50,
    description: "This node references a missing dependency."
  });

  badTree.nodes.push({
    id: "cycle_a",
    name: "Cycle A",
    branch: "offense",
    tier: 2,
    requires: ["cycle_b"],
    excludes: [],
    cost: 1, max_rank: 1,
    stats: {}, power_value: 30
  });

  badTree.nodes.push({
    id: "cycle_b",
    name: "Cycle B",
    branch: "offense",
    tier: 2,
    requires: ["cycle_a"],
    excludes: [],
    cost: 1, max_rank: 1,
    stats: {}, power_value: 30
  });

  badTree.nodes.push({
    id: "bad_cost",
    name: "Bad Cost Node",
    branch: "utility",
    tier: 1,
    requires: [],
    excludes: [],
    cost: 0,
    max_rank: -1,
    stats: {}, power_value: 15
  });

  const results = Validator.run(badTree);
  console.log(`  Errors found (${results.errors.length}):`);
  for (const e of results.errors) {
    console.log(`    [${e.code}] ${e.message.slice(0, 80)}`);
  }
  console.log();
}

example_basic_validation();
example_issue_breakdown();
example_power_summary();
example_dependency_paths();
example_exclusion_groups();
example_inject_errors();
