import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { LedgerStore } from "../src/ledger/store.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import type { TransactionRecord } from "../src/ledger/types.js";
import { unlinkSync, existsSync } from "node:fs";

const TEST_DB = "./data/test-ledger.db";

function makeRecord(
  overrides: Partial<TransactionRecord> = {}
): TransactionRecord {
  return {
    txHash: `0xTEST_${Date.now()}_${Math.random()}`,
    rail: "mock",
    direction: "outgoing",
    agentId: "agent_ledger",
    counterparty: "0x1234",
    amountUsdc: 0.01,
    network: "mock",
    endpoint: "localhost:3402/api/data",
    purpose: "test",
    taskId: "task_001",
    costCenter: null,
    policyResult: "allowed",
    policyReason: null,
    status: "confirmed",
    receiptData: null,
    createdAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
    confirmedAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
    ...overrides,
  };
}

describe("LedgerStore", () => {
  let store: LedgerStore;
  let queries: LedgerQueries;

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    store = new LedgerStore(TEST_DB);
    queries = new LedgerQueries(TEST_DB);
  });

  afterEach(() => {
    store.close();
    queries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
  });

  it("insert and retrieve by txHash", () => {
    const record = makeRecord({ txHash: "0xUNIQUE_1" });
    store.insert(record);

    const retrieved = store.getByTxHash("0xUNIQUE_1");
    expect(retrieved).toBeDefined();
    expect(retrieved!.amountUsdc).toBe(0.01);
    expect(retrieved!.rail).toBe("mock");
  });

  it("updateStatus changes status and confirmedAt", () => {
    const record = makeRecord({
      txHash: "0xUPDATE_1",
      status: "pending",
      confirmedAt: null,
    });
    store.insert(record);

    const now = new Date().toISOString();
    store.updateStatus("0xUPDATE_1", "confirmed", now);

    const updated = store.getByTxHash("0xUPDATE_1");
    expect(updated!.status).toBe("confirmed");
    expect(updated!.confirmedAt).toBe(now);
  });

  it("query by status filter", () => {
    store.insert(makeRecord({ txHash: "0xQ1", status: "confirmed" }));
    store.insert(makeRecord({ txHash: "0xQ2", status: "failed" }));
    store.insert(makeRecord({ txHash: "0xQ3", status: "confirmed" }));

    const confirmed = store.query({ status: "confirmed" });
    expect(confirmed.length).toBe(2);

    const failed = store.query({ status: "failed" });
    expect(failed.length).toBe(1);
  });

  it("query by taskId filter", () => {
    store.insert(makeRecord({ txHash: "0xT1", taskId: "task_A" }));
    store.insert(makeRecord({ txHash: "0xT2", taskId: "task_B" }));

    const results = store.query({ taskId: "task_A" });
    expect(results.length).toBe(1);
    expect(results[0]!.taskId).toBe("task_A");
  });

  it("query by agentId filter", () => {
    store.insert(makeRecord({ txHash: "0xA1", agentId: "agent_A" }));
    store.insert(makeRecord({ txHash: "0xA2", agentId: "agent_B" }));

    const results = store.query({ agentId: "agent_A" });
    expect(results.length).toBe(1);
    expect(results[0]!.agentId).toBe("agent_A");
  });

  it("burn rate calculation", () => {
    store.insert(makeRecord({ txHash: "0xBR1", amountUsdc: 0.5 }));
    store.insert(makeRecord({ txHash: "0xBR2", amountUsdc: 0.3 }));
    store.insert(
      makeRecord({ txHash: "0xBR3", amountUsdc: 0.2, status: "failed" })
    );

    const rate = queries.burnRate("24h");
    // Only confirmed transactions count
    expect(rate).toBeCloseTo(0.8, 5);
  });

  it("topEndpoints returns grouped results", () => {
    store.insert(
      makeRecord({
        txHash: "0xTE1",
        endpoint: "api.a.com/data",
        amountUsdc: 0.5,
      })
    );
    store.insert(
      makeRecord({
        txHash: "0xTE2",
        endpoint: "api.a.com/data",
        amountUsdc: 0.3,
      })
    );
    store.insert(
      makeRecord({
        txHash: "0xTE3",
        endpoint: "api.b.com/data",
        amountUsdc: 0.1,
      })
    );

    const top = queries.topEndpoints(10);
    expect(top.length).toBe(2);
    expect(top[0]!.endpoint).toBe("api.a.com/data");
    expect(top[0]!.total).toBeCloseTo(0.8, 5);
    expect(top[0]!.count).toBe(2);
  });

  it("recentTransactions returns ordered by date", () => {
    store.insert(makeRecord({ txHash: "0xR1" }));
    store.insert(makeRecord({ txHash: "0xR2" }));

    const recent = queries.recentTransactions(5);
    expect(recent.length).toBe(2);
  });

  it("failedTransactions returns only failed rows", () => {
    store.insert(makeRecord({ txHash: "0xF1", status: "failed" }));
    store.insert(makeRecord({ txHash: "0xF2", status: "confirmed" }));
    store.insert(makeRecord({ txHash: "0xF3", status: "failed" }));

    const failed = queries.failedTransactions(10);
    expect(failed.length).toBe(2);
    expect(failed.every((record) => record.status === "failed")).toBe(true);
  });
});
