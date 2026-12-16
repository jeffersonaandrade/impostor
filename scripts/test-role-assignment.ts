import {
  applyRolesToPlayers,
  selectImpostorIds,
  validateImpostorAssignment,
} from "../lib/role-assignment";
import {
  countAliveImpostors,
  countAssignedImpostors,
  isRoundAssignmentHealthy,
  resolvePlayerRole,
} from "../lib/player-roles";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

function testExactCounts() {
  const ids3 = ["a", "b", "c"];
  for (let i = 0; i < 50; i++) {
    const one = selectImpostorIds(ids3, 1, []);
    validateImpostorAssignment(one, 1, ids3);
    assert(one.length === 1, "3p/1i");

    const two = selectImpostorIds(ids3, 2, []);
    validateImpostorAssignment(two, 2, ids3);
    assert(two.length === 2 && new Set(two).size === 2, "3p/2i");
  }

  const ids10 = Array.from({ length: 10 }, (_, i) => `p${i}`);
  for (let i = 0; i < 30; i++) {
    const two = selectImpostorIds(ids10, 2, []);
    validateImpostorAssignment(two, 2, ids10);
  }
  console.log("[OK] contagens exatas 3/1, 3/2, 10/2");
}

function testApplyRoles() {
  const players = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const impostorIds = ["b"];
  const withRoles = applyRolesToPlayers(players, impostorIds);
  assert(withRoles.filter((p) => p.role === "impostor").length === 1, "1 impostor");
  assert(withRoles.every((p) => p.role === "impostor" || p.role === "citizen"), "roles explícitos");
  console.log("[OK] applyRolesToPlayers");
}

function testResolveNeverAssumesCitizen() {
  const incomplete = {
    status: "playing" as const,
    players: [{ id: "a" }, { id: "b" }, { id: "c" }],
    numImpostors: 1,
    impostorIds: null,
  };
  assert(resolvePlayerRole("a", incomplete) === null, "sem impostorIds → null");

  const healthy = {
    status: "playing" as const,
    players: [
      { id: "a", role: "citizen" },
      { id: "b", role: "impostor" },
      { id: "c", role: "citizen" },
    ],
    numImpostors: 1,
    impostorIds: ["b"],
  };
  assert(resolvePlayerRole("b", healthy) === "impostor", "impostor");
  assert(resolvePlayerRole("a", healthy) === "citizen", "citizen");
  assert(isRoundAssignmentHealthy(healthy), "healthy");
  assert(countAssignedImpostors(healthy) === 1, "assigned=1");
  assert(countAliveImpostors({ ...healthy, deadPlayerIds: ["b"] }) === 0, "vivos=0");
  console.log("[OK] resolvePlayerRole / vivos vs sorteados");
}

function testValidateRejectsBad() {
  let threw = false;
  try {
    validateImpostorAssignment(["a", "a"], 2, ["a", "b", "c"]);
  } catch {
    threw = true;
  }
  assert(threw, "duplicados devem falhar");

  threw = false;
  try {
    validateImpostorAssignment(["x"], 1, ["a", "b", "c"]);
  } catch {
    threw = true;
  }
  assert(threw, "id fora da sala deve falhar");
  console.log("[OK] validateImpostorAssignment rejeita inválidos");
}

function testSmartShuffleDoesNotReduceCount() {
  const ids = ["a", "b", "c"];
  for (let i = 0; i < 40; i++) {
    const selected = selectImpostorIds(ids, 1, ["a"]);
    assert(selected.length === 1, "smart shuffle mantém N");
  }
  console.log("[OK] smart shuffle não reduz contagem");
}

testExactCounts();
testApplyRoles();
testResolveNeverAssumesCitizen();
testValidateRejectsBad();
testSmartShuffleDoesNotReduceCount();
console.log("[test-role-assignment] Todos os cenários passaram.");
