# Skill Tree Dependency Validator

<img width="1920" height="1080" alt="SkillTreeValidator" src="https://github.com/user-attachments/assets/98c57674-4c99-4e96-b33a-c49ecd8d349c" />

A tool for game designers to define skill trees in JSON and automatically check them for structural problems: orphaned nodes, circular dependencies, asymmetric exclusions, tier ordering violations, power budget overruns, and stat cap breaches. Saves the hours you would spend auditing these by hand.

Open `dashboard.html` in a browser. No install, no server, no build step.

---

## What's in the box

```
skilltree-system/
  dashboard.html        visual editor and validator - open in any browser
  README.md             this file
  data/
    example_tree.json   full warrior class tree with 19 nodes and 3 branches
  core/
    validator.js        graph engine, all validation checks, power analysis, CSV export
  tools/
    validate.js         CLI for batch validation and export
  examples.js           6 runnable code examples
  output/               exported files land here
```

---

## Dashboard

Open `dashboard.html` in Chrome, Firefox, or Edge.

**Left panel**

The node list shows every node in the tree with its tier and a colored dot for its branch. Colored badges appear when a node has errors or warnings. Click any node to open it in the inspector.

The search box filters by name, ID, or branch. Quick Add at the bottom lets you add a new node with ID, name, branch, and tier without touching JSON.

**Graph tab**

An interactive canvas rendering every node and its dependency edges. Dependency arrows are white. Mutual exclusion links are red dashes. Nodes with errors get a red border; warnings get an amber border. Click any node to select it. Drag nodes to reposition them. Scroll to zoom, drag blank space to pan. Auto layout organizes nodes by tier into columns.

**Issues tab**

All validation findings sorted by severity: errors first, then warnings, then info. Each card shows the error code, the full message, and which node triggered it. Filter by type using the buttons at the top. Click a card to jump to that node in the inspector.

**Power budget tab**

A sortable table of every node sorted by total power value (power per rank times max rank). A bar shows relative weight at a glance. Nodes with errors are badged.

**JSON editor tab**

Raw JSON editor for the full tree. Edit directly, click Apply to parse and validate in one step. Format button pretty-prints the JSON. Copy puts it on the clipboard.

**Saved tab**

Save snapshots of the current tree with a note of whether it passed or failed. Load any snapshot back.

**Export**
- CSV: node data table with stats and issue counts, plus a separate issues list, in one file
- JSON: full tree plus validation results and timestamp

**Cell inspector (right panel)**

Click any node to see its full data: branch, tier, type, cost, max rank, power value, stats, what it requires, what it excludes, what it unlocks, and all validation issues for that node specifically.

---

## Validation checks

The system runs 15 checks in every validation pass:

**Structural**
- `DUPLICATE_ID` - two nodes share the same ID
- `MISSING_DEPENDENCY` - a `requires` entry points to an ID that does not exist
- `MISSING_EXCLUDE_REF` - an `excludes` entry points to an ID that does not exist
- `SELF_DEPENDENCY` - a node lists itself in `requires`
- `SELF_EXCLUDE` - a node lists itself in `excludes`
- `CIRCULAR_DEPENDENCY` - a dependency chain loops back to itself
- `ORPHANED_NODE` - a node has prerequisites but cannot be reached from any root

**Exclusion rules**
- `ASYMMETRIC_EXCLUDE` - A excludes B but B does not exclude A
- `EXCLUDE_SAME_PARENT` - two mutually exclusive nodes share the same prerequisite (warns, does not error - could be intentional)
- `EXCLUDE_CHAIN` - info note when a chain of exclusions might need to be extended

**Tree design**
- `TIER_ORDER_VIOLATION` - a node requires another node at the same or higher tier
- `MISSING_BRANCH` / `UNKNOWN_BRANCH` - node has no branch or references one not defined
- `INVALID_COST` - node cost is less than 1
- `INVALID_MAX_RANK` - max_rank is less than 1
- `SINGLE_PATH_CHAIN` - info note for a mandatory single-path chain with no branching
- `ISOLATED_BRANCH` - info note for a branch with no cross-branch dependency links

**Power budget**
- `POWER_NODE_DANGER` / `POWER_NODE_WARN` - single node power value above thresholds
- `POWER_GLOBAL_EXCEEDED` / `POWER_GLOBAL_NEAR_CAP` - total tree power over or near global max
- `POWER_BRANCH_EXCEEDED` / `POWER_BRANCH_NEAR_CAP` - branch total over or near its cap

**Stat caps**
- `STAT_CAP_EXCEEDED` - a stat can reach a value above its defined cap at max ranks
- `STAT_CAP_NEAR` - a stat is within 85% of its cap

---

## JSON tree format

```json
{
  "version": "1.0.0",
  "meta": {
    "name": "My Skill Tree",
    "max_points": 30,
    "point_cost_default": 1,
    "tree_columns": 6
  },
  "power_budget": {
    "enabled": true,
    "global_max": 1000,
    "per_node_warn": 80,
    "per_node_danger": 120,
    "per_branch_max": { "offense": 400, "defense": 350 },
    "stat_caps": { "damage_pct": 200, "crit_chance": 75 }
  },
  "branches": [
    { "id": "offense", "name": "Offense", "color": "#e53935" },
    { "id": "defense", "name": "Defense", "color": "#1e88e5" }
  ],
  "nodes": [
    {
      "id": "basic_attack",
      "name": "Basic Attack",
      "branch": "offense",
      "tier": 1,
      "position": { "col": 1, "row": 1 },
      "cost": 1,
      "max_rank": 3,
      "requires": [],
      "excludes": [],
      "type": "passive",
      "stats": { "damage_pct": 10 },
      "per_rank_stats": { "damage_pct": 8 },
      "power_value": 18,
      "description": "Increases basic attack damage."
    }
  ],
  "validation_rules": {
    "allow_cross_branch_deps": true,
    "require_tier_order": true,
    "warn_on_isolated_branch": true,
    "warn_on_single_path": true,
    "warn_power_over": 0.9
  }
}
```

**Node fields**
- `id` - unique string, no spaces
- `name` - display name
- `branch` - must match a branch ID in the branches list
- `tier` - integer, used for ordering validation
- `cost` - point cost to unlock (min 1)
- `max_rank` - how many times this node can be upgraded
- `requires` - array of node IDs that must be unlocked first
- `excludes` - array of node IDs that cannot be taken if this is taken (should be mutual)
- `type` - "passive" or "active"
- `stats` - stat bonuses at rank 1
- `per_rank_stats` - additional stat bonuses for each rank beyond 1
- `power_value` - designer-assigned balance score per rank
- `description` - tooltip text

---

## CLI

Requires Node.js 14+. No npm install needed.

```bash
node tools/validate.js --tree=data/example_tree.json --report
node tools/validate.js --tree=data/example_tree.json --csv --json
node tools/validate.js --tree=data/example_tree.json --path-to=berserker_rage
node tools/validate.js --tree=data/example_tree.json --groups
node tools/validate.js --tree=data/example_tree.json --install-order
```

**Options**

| Flag | What it does |
|------|--------------|
| `--tree=path` | Path to skill tree JSON (required) |
| `--out=path` | Output directory (default: ./output) |
| `--report` | Print full issue list to console |
| `--csv` | Export node CSV and issue CSV |
| `--json` | Export validation results as JSON |
| `--path-to=id` | Show minimum unlock path to a node |
| `--cost-to=id` | Show minimum point cost to reach a node |
| `--groups` | Show all mutual exclusion groups |
| `--install-order` | Print a valid topological unlock order |
| `--quiet` | Show only summary, skip individual issues |

The CLI exits with code 0 if the tree passes, code 1 if there are errors. This means you can run it in CI:

```bash
node tools/validate.js --tree=my_tree.json || echo "Tree has errors, build blocked"
```

---

## Using it in code

```js
const { Validator, PowerSummary, DependencyResolver } = require("./core/validator");
const tree = require("./data/example_tree.json");

const results = Validator.run(tree);

if (!results.passed) {
  for (const err of results.errors) {
    console.log(err.code, err.message);
  }
}

const powerRows = PowerSummary.perNode(tree);
const nodesCsv = PowerSummary.toCSV(tree, results);
const issuesCsv = PowerSummary.issueCSV(results);

const path = DependencyResolver.minimumPathTo(tree, "berserker_rage");
const cost  = DependencyResolver.totalCostTo(tree, "berserker_rage");
const groups = DependencyResolver.exclusionGroups(tree);
const order  = DependencyResolver.buildInstallOrder(tree);
```

Run `node examples.js` to see all 6 examples in action.

---

## Example tree issues (intentional)

The example warrior tree ships with several real balance problems so you can see the validator in action:

- `berserker_rage` has power value 130, above the danger threshold of 120
- The offense branch total power is 1151, well over its 400 cap
- `damage_pct` can reach 397% at max ranks, exceeding the 200% stat cap
- All three branches are isolated (no cross-branch dependencies) which is flagged as info

These are not bugs in the validator. They are real design issues in the example data, included so you can see what each error code looks like in practice.
