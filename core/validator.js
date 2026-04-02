class SkillGraph {
  constructor(tree) {
    this.tree    = tree;
    this.nodes   = {};
    this.adj     = {};
    this.radj    = {};

    for (const node of tree.nodes) {
      this.nodes[node.id] = node;
      this.adj[node.id]   = [];
      this.radj[node.id]  = [];
    }

    for (const node of tree.nodes) {
      for (const req of (node.requires || [])) {
        if (this.adj[req]) {
          this.adj[req].push(node.id);
          this.radj[node.id].push(req);
        }
      }
    }
  }

  get(id) { return this.nodes[id] || null; }

  allIds() { return Object.keys(this.nodes); }

  dependentsOf(id) { return this.adj[id] || []; }

  dependenciesOf(id) { return this.radj[id] || []; }

  topoSort() {
    const visited = new Set();
    const order   = [];
    const visiting = new Set();

    const dfs = (id) => {
      if (visiting.has(id)) return false;
      if (visited.has(id))  return true;
      visiting.add(id);
      for (const dep of (this.nodes[id]?.requires || [])) {
        if (!dfs(dep)) return false;
      }
      visiting.delete(id);
      visited.add(id);
      order.push(id);
      return true;
    };

    for (const id of this.allIds()) {
      if (!visited.has(id)) dfs(id);
    }

    return order;
  }

  reachableFrom(startId) {
    const visited = new Set();
    const queue   = [startId];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const next of (this.adj[cur] || [])) queue.push(next);
    }
    return visited;
  }

  pathsBetween(fromId, toId) {
    const paths  = [];
    const cur    = [];

    const dfs = (id) => {
      cur.push(id);
      if (id === toId) { paths.push([...cur]); cur.pop(); return; }
      for (const next of (this.adj[id] || [])) dfs(next);
      cur.pop();
    };

    dfs(fromId);
    return paths;
  }
}

class Validator {
  static run(tree) {
    const graph   = new SkillGraph(tree);
    const results = {
      passed: true,
      errors:   [],
      warnings: [],
      infos:    [],
      stats:    {}
    };

    const checks = [
      Validator.checkMissingRefs,
      Validator.checkCircularDeps,
      Validator.checkOrphanedNodes,
      Validator.checkExcludeConflicts,
      Validator.checkExcludeSymmetry,
      Validator.checkTierOrder,
      Validator.checkDuplicateIds,
      Validator.checkPowerBudget,
      Validator.checkStatCaps,
      Validator.checkSinglePaths,
      Validator.checkBranchConnectivity,
      Validator.checkRequiresSelfRef,
      Validator.checkMissingBranch,
      Validator.checkCostSanity,
      Validator.checkExcludeChains
    ];

    for (const check of checks) {
      check(tree, graph, results);
    }

    Validator.buildStats(tree, graph, results);

    results.passed = results.errors.length === 0;
    return results;
  }

  static err(results, code, message, nodeId, extra) {
    results.errors.push({ type: "error", code, message, node: nodeId || null, ...extra });
  }

  static warn(results, code, message, nodeId, extra) {
    results.warnings.push({ type: "warning", code, message, node: nodeId || null, ...extra });
  }

  static info(results, code, message, nodeId, extra) {
    results.infos.push({ type: "info", code, message, node: nodeId || null, ...extra });
  }

  static checkDuplicateIds(tree, graph, results) {
    const seen = {};
    for (const node of tree.nodes) {
      if (seen[node.id]) {
        Validator.err(results, "DUPLICATE_ID",
          `Node id "${node.id}" is defined more than once.`, node.id);
      }
      seen[node.id] = true;
    }
  }

  static checkMissingRefs(tree, graph, results) {
    const ids = new Set(tree.nodes.map(n => n.id));
    for (const node of tree.nodes) {
      for (const req of (node.requires || [])) {
        if (!ids.has(req)) {
          Validator.err(results, "MISSING_DEPENDENCY",
            `Node "${node.name}" requires "${req}" which does not exist.`,
            node.id, { missing_ref: req });
        }
      }
      for (const ex of (node.excludes || [])) {
        if (!ids.has(ex)) {
          Validator.err(results, "MISSING_EXCLUDE_REF",
            `Node "${node.name}" excludes "${ex}" which does not exist.`,
            node.id, { missing_ref: ex });
        }
      }
    }
  }

  static checkRequiresSelfRef(tree, graph, results) {
    for (const node of tree.nodes) {
      if ((node.requires || []).includes(node.id)) {
        Validator.err(results, "SELF_DEPENDENCY",
          `Node "${node.name}" lists itself as a requirement.`, node.id);
      }
      if ((node.excludes || []).includes(node.id)) {
        Validator.err(results, "SELF_EXCLUDE",
          `Node "${node.name}" lists itself as an exclusion.`, node.id);
      }
    }
  }

  static checkCircularDeps(tree, graph, results) {
    const visited  = new Set();
    const onStack  = new Set();
    const cycles   = [];

    const dfs = (id, path) => {
      if (onStack.has(id)) {
        const cycleStart = path.indexOf(id);
        cycles.push(path.slice(cycleStart).concat(id));
        return;
      }
      if (visited.has(id)) return;
      onStack.add(id);
      visited.add(id);
      path.push(id);
      for (const req of (graph.nodes[id]?.requires || [])) {
        dfs(req, path);
      }
      path.pop();
      onStack.delete(id);
    };

    for (const id of graph.allIds()) {
      if (!visited.has(id)) dfs(id, []);
    }

    const seen = new Set();
    for (const cycle of cycles) {
      const key = [...cycle].sort().join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      const names = cycle.map(id => graph.nodes[id]?.name || id);
      Validator.err(results, "CIRCULAR_DEPENDENCY",
        `Circular dependency detected: ${names.join(" -> ")}`,
        cycle[0], { cycle });
    }
  }

  static checkOrphanedNodes(tree, graph, results) {
    const roots = tree.nodes.filter(n => (n.requires || []).length === 0);
    const reachable = new Set();

    for (const root of roots) {
      for (const id of graph.reachableFrom(root.id)) reachable.add(id);
    }

    const rules = tree.validation_rules || {};
    for (const node of tree.nodes) {
      if ((node.requires || []).length > 0 && !reachable.has(node.id)) {
        Validator.warn(results, "ORPHANED_NODE",
          `Node "${node.name}" has requirements but cannot be reached from any root.`,
          node.id);
      }
    }
  }

  static checkExcludeConflicts(tree, graph, results) {
    for (const node of tree.nodes) {
      for (const ex of (node.excludes || [])) {
        const exNode = graph.get(ex);
        if (!exNode) continue;
        for (const sharedReq of (node.requires || [])) {
          if ((exNode.requires || []).includes(sharedReq)) {
            Validator.warn(results, "EXCLUDE_SAME_PARENT",
              `"${node.name}" and "${exNode.name}" are mutually exclusive but share the same prerequisite "${sharedReq}". Make sure that is intentional.`,
              node.id, { other: ex, shared_req: sharedReq });
          }
        }
      }
    }
  }

  static checkExcludeSymmetry(tree, graph, results) {
    for (const node of tree.nodes) {
      for (const ex of (node.excludes || [])) {
        const exNode = graph.get(ex);
        if (!exNode) continue;
        if (!(exNode.excludes || []).includes(node.id)) {
          Validator.warn(results, "ASYMMETRIC_EXCLUDE",
            `"${node.name}" excludes "${exNode.name}" but the exclusion is not mutual. Add "${node.id}" to "${exNode.name}"'s excludes list.`,
            node.id, { other: ex });
        }
      }
    }
  }

  static checkExcludeChains(tree, graph, results) {
    for (const nodeA of tree.nodes) {
      for (const exId of (nodeA.excludes || [])) {
        const nodeB = graph.get(exId);
        if (!nodeB) continue;
        for (const ex2 of (nodeB.excludes || [])) {
          if (ex2 === nodeA.id) continue;
          const nodeC = graph.get(ex2);
          if (!nodeC) continue;
          if ((nodeA.excludes || []).includes(ex2)) continue;
          Validator.info(results, "EXCLUDE_CHAIN",
            `"${nodeA.name}" excludes "${nodeB.name}" which also excludes "${nodeC.name}". Consider whether "${nodeA.name}" should also exclude "${nodeC.name}".`,
            nodeA.id, { chain: [nodeA.id, exId, ex2] });
        }
      }
    }
  }

  static checkTierOrder(tree, graph, results) {
    const rules = tree.validation_rules || {};
    if (!rules.require_tier_order) return;

    for (const node of tree.nodes) {
      for (const req of (node.requires || [])) {
        const reqNode = graph.get(req);
        if (!reqNode) continue;
        if (reqNode.tier >= node.tier) {
          Validator.warn(results, "TIER_ORDER_VIOLATION",
            `"${node.name}" (tier ${node.tier}) requires "${reqNode.name}" (tier ${reqNode.tier}). Prerequisites should be at a lower tier.`,
            node.id, { requires: req, node_tier: node.tier, req_tier: reqNode.tier });
        }
      }
    }
  }

  static checkMissingBranch(tree, graph, results) {
    const branchIds = new Set((tree.branches || []).map(b => b.id));
    for (const node of tree.nodes) {
      if (!node.branch) {
        Validator.warn(results, "MISSING_BRANCH",
          `Node "${node.name}" has no branch assigned.`, node.id);
      } else if (!branchIds.has(node.branch)) {
        Validator.warn(results, "UNKNOWN_BRANCH",
          `Node "${node.name}" references unknown branch "${node.branch}".`,
          node.id, { branch: node.branch });
      }
    }
  }

  static checkCostSanity(tree, graph, results) {
    for (const node of tree.nodes) {
      const cost = node.cost ?? 1;
      if (cost < 1) {
        Validator.err(results, "INVALID_COST",
          `Node "${node.name}" has cost ${cost}. Minimum cost is 1.`, node.id);
      }
      if (node.max_rank !== undefined && node.max_rank < 1) {
        Validator.err(results, "INVALID_MAX_RANK",
          `Node "${node.name}" has max_rank ${node.max_rank}. Must be at least 1.`, node.id);
      }
      const meta = tree.meta || {};
      const maxPoints = meta.max_points || Infinity;
      if (cost > maxPoints) {
        Validator.err(results, "COST_EXCEEDS_MAX_POINTS",
          `Node "${node.name}" costs ${cost} points but the tree max is ${maxPoints}.`, node.id);
      }
    }
  }

  static checkPowerBudget(tree, graph, results) {
    const budget = tree.power_budget;
    if (!budget || !budget.enabled) return;

    let globalTotal = 0;
    const branchTotals = {};

    for (const node of tree.nodes) {
      const pv = node.power_value || 0;
      const maxRank = node.max_rank || 1;
      const totalPV = pv * maxRank;
      globalTotal += totalPV;

      const branch = node.branch || "unknown";
      branchTotals[branch] = (branchTotals[branch] || 0) + totalPV;

      if (budget.per_node_danger && pv >= budget.per_node_danger) {
        Validator.err(results, "POWER_NODE_DANGER",
          `Node "${node.name}" has power value ${pv}, exceeding the danger threshold of ${budget.per_node_danger}.`,
          node.id, { power_value: pv, threshold: budget.per_node_danger });
      } else if (budget.per_node_warn && pv >= budget.per_node_warn) {
        Validator.warn(results, "POWER_NODE_WARN",
          `Node "${node.name}" has power value ${pv}, above the warn threshold of ${budget.per_node_warn}.`,
          node.id, { power_value: pv, threshold: budget.per_node_warn });
      }
    }

    if (budget.global_max && globalTotal > budget.global_max) {
      Validator.err(results, "POWER_GLOBAL_EXCEEDED",
        `Total tree power value is ${globalTotal}, exceeding the global max of ${budget.global_max}.`,
        null, { total: globalTotal, max: budget.global_max });
    } else if (budget.global_max) {
      const pct = (globalTotal / budget.global_max * 100).toFixed(1);
      const warnThreshold = (tree.validation_rules?.warn_power_over || 0.9) * budget.global_max;
      if (globalTotal > warnThreshold) {
        Validator.warn(results, "POWER_GLOBAL_NEAR_CAP",
          `Total tree power value is ${globalTotal} (${pct}% of global max ${budget.global_max}).`,
          null, { total: globalTotal, max: budget.global_max, pct });
      }
    }

    const perBranchMax = budget.per_branch_max || {};
    for (const [branchId, total] of Object.entries(branchTotals)) {
      const cap = perBranchMax[branchId];
      if (!cap) continue;
      if (total > cap) {
        Validator.err(results, "POWER_BRANCH_EXCEEDED",
          `Branch "${branchId}" has total power value ${total}, exceeding its cap of ${cap}.`,
          null, { branch: branchId, total, cap });
      } else if (total > cap * 0.9) {
        Validator.warn(results, "POWER_BRANCH_NEAR_CAP",
          `Branch "${branchId}" power value ${total} is near its cap of ${cap} (${(total/cap*100).toFixed(1)}%).`,
          null, { branch: branchId, total, cap });
      }
    }
  }

  static checkStatCaps(tree, graph, results) {
    const budget = tree.power_budget;
    if (!budget || !budget.stat_caps) return;

    const statAccum = {};

    for (const node of tree.nodes) {
      const maxRank = node.max_rank || 1;
      const baseStats = node.stats || {};
      const rankStats = node.per_rank_stats || {};

      for (const [stat, base] of Object.entries(baseStats)) {
        const perRank = rankStats[stat] || 0;
        const total = base + perRank * (maxRank - 1);
        statAccum[stat] = (statAccum[stat] || 0) + total;
      }
    }

    for (const [stat, cap] of Object.entries(budget.stat_caps)) {
      const total = statAccum[stat] || 0;
      if (total > cap) {
        Validator.err(results, "STAT_CAP_EXCEEDED",
          `Stat "${stat}" can reach ${total.toFixed(1)} at max ranks, exceeding the cap of ${cap}.`,
          null, { stat, total, cap });
      } else if (total > cap * 0.85) {
        Validator.warn(results, "STAT_CAP_NEAR",
          `Stat "${stat}" can reach ${total.toFixed(1)}, which is ${(total/cap*100).toFixed(1)}% of the cap of ${cap}.`,
          null, { stat, total, cap });
      }
    }
  }

  static checkSinglePaths(tree, graph, results) {
    const rules = tree.validation_rules || {};
    if (!rules.warn_on_single_path) return;

    for (const node of tree.nodes) {
      const deps = graph.dependentsOf(node.id);
      if (deps.length === 1) {
        const child = graph.get(deps[0]);
        const childDeps = graph.dependenciesOf(deps[0]);
        if (childDeps.length === 1) {
          Validator.info(results, "SINGLE_PATH_CHAIN",
            `"${node.name}" -> "${child?.name}" is a single mandatory chain with no branching. Consider adding an alternate path.`,
            node.id, { next: deps[0] });
        }
      }
    }
  }

  static checkBranchConnectivity(tree, graph, results) {
    const rules = tree.validation_rules || {};
    const allowCross = rules.allow_cross_branch_deps ?? true;

    if (!allowCross) {
      for (const node of tree.nodes) {
        for (const req of (node.requires || [])) {
          const reqNode = graph.get(req);
          if (reqNode && reqNode.branch !== node.branch) {
            Validator.err(results, "CROSS_BRANCH_DEP_DISALLOWED",
              `"${node.name}" (${node.branch}) requires "${reqNode.name}" (${reqNode.branch}) but cross-branch dependencies are disabled.`,
              node.id, { requires: req, other_branch: reqNode.branch });
          }
        }
      }
    }

    const branchIds = new Set((tree.branches || []).map(b => b.id));
    if (rules.warn_on_isolated_branch) {
      for (const branchId of branchIds) {
        const branchNodes = tree.nodes.filter(n => n.branch === branchId);
        const hasCrossLink = branchNodes.some(n =>
          (n.requires || []).some(req => {
            const r = graph.get(req);
            return r && r.branch !== branchId;
          }) ||
          graph.dependentsOf(n.id).some(dep => {
            const d = graph.get(dep);
            return d && d.branch !== branchId;
          })
        );
        if (!hasCrossLink && branchNodes.length > 0 && (tree.branches || []).length > 1) {
          Validator.info(results, "ISOLATED_BRANCH",
            `Branch "${branchId}" has no cross-branch dependency links.`,
            null, { branch: branchId });
        }
      }
    }
  }

  static buildStats(tree, graph, results) {
    const nodeCount   = tree.nodes.length;
    const rootCount   = tree.nodes.filter(n => (n.requires || []).length === 0).length;
    const leafCount   = tree.nodes.filter(n => graph.dependentsOf(n.id).length === 0).length;
    const totalPower  = tree.nodes.reduce((s, n) => s + (n.power_value || 0) * (n.max_rank || 1), 0);
    const maxTier     = Math.max(0, ...tree.nodes.map(n => n.tier || 0));
    const totalCost   = tree.nodes.reduce((s, n) => s + (n.cost || 1) * (n.max_rank || 1), 0);
    const branchStats = {};

    for (const node of tree.nodes) {
      const b = node.branch || "unknown";
      if (!branchStats[b]) branchStats[b] = { nodes: 0, power: 0, cost: 0 };
      branchStats[b].nodes++;
      branchStats[b].power += (node.power_value || 0) * (node.max_rank || 1);
      branchStats[b].cost  += (node.cost || 1) * (node.max_rank || 1);
    }

    const exclusionPairs = new Set();
    for (const node of tree.nodes) {
      for (const ex of (node.excludes || [])) {
        const key = [node.id, ex].sort().join("__");
        exclusionPairs.add(key);
      }
    }

    results.stats = {
      node_count: nodeCount,
      root_nodes: rootCount,
      leaf_nodes: leafCount,
      max_tier: maxTier,
      total_power_value: totalPower,
      total_cost_points: totalCost,
      exclusion_pair_count: exclusionPairs.size,
      branch_stats: branchStats,
      error_count: results.errors.length,
      warning_count: results.warnings.length,
      info_count: results.infos.length
    };
  }
}

class PowerSummary {
  static perNode(tree) {
    return tree.nodes.map(node => {
      const maxRank = node.max_rank || 1;
      const baseStats = node.stats || {};
      const rankStats = node.per_rank_stats || {};
      const maxStats = {};

      for (const [k, v] of Object.entries(baseStats)) {
        maxStats[k] = v + (rankStats[k] || 0) * (maxRank - 1);
      }

      return {
        id: node.id,
        name: node.name,
        branch: node.branch,
        tier: node.tier || 0,
        cost: node.cost || 1,
        max_rank: maxRank,
        power_value: node.power_value || 0,
        total_power: (node.power_value || 0) * maxRank,
        max_stats: maxStats
      };
    }).sort((a, b) => b.total_power - a.total_power);
  }

  static toCSV(tree, validationResults) {
    const rows = PowerSummary.perNode(tree);
    const statKeys = [...new Set(rows.flatMap(r => Object.keys(r.max_stats)))];

    const header = [
      "id", "name", "branch", "tier", "cost", "max_rank",
      "power_value", "total_power",
      ...statKeys,
      "error_count", "warning_count"
    ].join(",");

    const issueMap = {};
    for (const issue of [...validationResults.errors, ...validationResults.warnings]) {
      if (!issue.node) continue;
      if (!issueMap[issue.node]) issueMap[issue.node] = { errors: 0, warnings: 0 };
      if (issue.type === "error") issueMap[issue.node].errors++;
      else issueMap[issue.node].warnings++;
    }

    const dataRows = rows.map(r => {
      const statCells = statKeys.map(k => r.max_stats[k] ?? 0);
      const iss = issueMap[r.id] || { errors: 0, warnings: 0 };
      return [r.id, `"${r.name}"`, r.branch, r.tier, r.cost, r.max_rank, r.power_value, r.total_power, ...statCells, iss.errors, iss.warnings].join(",");
    });

    return [header, ...dataRows].join("\n");
  }

  static issueCSV(validationResults) {
    const header = ["type","code","node","message"].join(",");
    const all = [...validationResults.errors, ...validationResults.warnings, ...validationResults.infos];
    const rows = all.map(iss => [
      iss.type, iss.code, iss.node || "", `"${iss.message.replace(/"/g, '""')}"`
    ].join(","));
    return [header, ...rows].join("\n");
  }
}

class DependencyResolver {
  static buildInstallOrder(tree) {
    const graph = new SkillGraph(tree);
    const order = graph.topoSort();
    return order.map(id => graph.get(id)).filter(Boolean);
  }

  static minimumPathTo(tree, targetId) {
    const graph = new SkillGraph(tree);
    const visited = new Set();
    const result  = [];

    const collect = (id) => {
      if (visited.has(id)) return;
      visited.add(id);
      const node = graph.get(id);
      if (!node) return;
      for (const req of (node.requires || [])) collect(req);
      result.push(id);
    };

    collect(targetId);
    return result.map(id => graph.get(id)).filter(Boolean);
  }

  static totalCostTo(tree, targetId) {
    const path = DependencyResolver.minimumPathTo(tree, targetId);
    return path.reduce((s, n) => s + (n.cost || 1), 0);
  }

  static exclusionGroups(tree) {
    const edges  = new Map();
    const groups = [];
    const seen   = new Set();

    for (const node of tree.nodes) {
      for (const ex of (node.excludes || [])) {
        const key = [node.id, ex].sort().join("__");
        if (!edges.has(key)) edges.set(key, [node.id, ex]);
      }
    }

    const adj = {};
    for (const [, [a, b]] of edges) {
      if (!adj[a]) adj[a] = [];
      if (!adj[b]) adj[b] = [];
      adj[a].push(b);
      adj[b].push(a);
    }

    const bfs = (start) => {
      const group = [];
      const q = [start];
      while (q.length > 0) {
        const cur = q.shift();
        if (seen.has(cur)) continue;
        seen.add(cur);
        group.push(cur);
        for (const nb of (adj[cur] || [])) q.push(nb);
      }
      return group;
    };

    for (const id of Object.keys(adj)) {
      if (!seen.has(id)) {
        const group = bfs(id);
        if (group.length > 1) groups.push(group);
      }
    }

    return groups;
  }
}

if (typeof module !== "undefined") {
  module.exports = { SkillGraph, Validator, PowerSummary, DependencyResolver };
}
