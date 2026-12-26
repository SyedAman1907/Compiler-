import { describe, it, expect, afterEach } from "vitest";
import {
  evaluateSqlSubmission,
  executeSqlInWorkspace,
  getSqlWorkspaceSchema,
  resetSqlWorkspace,
} from "../src/services/compiler/sql.service";

const U1 = "test-sql-user-1";
const U2 = "test-sql-user-2";

afterEach(async () => {
  await resetSqlWorkspace(U1, "default");
  await resetSqlWorkspace(U2, "default");
});

describe("Isolated PostgreSQL SQL Execution Engine (PGlite)", () => {
  it("supports DDL, DML, DQL, JOINs, subqueries, CTEs, window functions, and multi-statement scripts", async () => {
    const script = `
      CREATE TABLE dept (id INT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE emp (
        id INT PRIMARY KEY,
        name TEXT NOT NULL,
        dept_id INT REFERENCES dept(id),
        salary INT CHECK (salary > 0)
      );
      INSERT INTO dept VALUES (1, 'CSE'), (2, 'ECE');
      INSERT INTO emp VALUES (1, 'Asha', 1, 90000), (2, 'Bala', 1, 75000), (3, 'Chitra', 2, 82000);
      UPDATE emp SET salary = 80000 WHERE id = 2;
      DELETE FROM emp WHERE id = 99;
      WITH ranked AS (
        SELECT e.name, d.name AS dept, e.salary,
               ROW_NUMBER() OVER (PARTITION BY d.id ORDER BY e.salary DESC) AS rn
        FROM emp e
        INNER JOIN dept d ON d.id = e.dept_id
      )
      SELECT name, dept, salary, rn FROM ranked ORDER BY salary DESC;
    `;
    const res = await executeSqlInWorkspace(U1, script, "default", { recordHistory: false });
    expect(res.status).toBe("SUCCESS");
    expect(res.error).toBeNull();
    const selectSet = res.resultSets.find((s) => s.columns.length === 4);
    expect(selectSet).toBeDefined();
    expect(selectSet!.rows.length).toBe(3);
    expect(selectSet!.rows[0].name).toBe("Asha");
    expect(selectSet!.rows[1].name).toBe("Chitra");
    expect(selectSet!.rows[2].salary).toBe(80000);

    const schema = await getSqlWorkspaceSchema(U1, "default");
    expect(schema.tables.map((t) => t.name).sort()).toEqual(["dept", "emp"]);
    expect(schema.tables.find((t) => t.name === "emp")?.foreignKeys.length).toBe(1);
  });

  it("isolates student SQL workspaces strictly from one another", async () => {
    await executeSqlInWorkspace(U1, "CREATE TABLE secret_notes (note TEXT); INSERT INTO secret_notes VALUES ('U1 only');", "default", { recordHistory: false });
    const other = await executeSqlInWorkspace(U2, "SELECT * FROM secret_notes;", "default", { recordHistory: false });
    expect(other.status).toBe("ERROR");
    expect(other.error?.message).toMatch(/does not exist/i);
  });

  it("blocks privileged OS/filesystem/external DB commands", async () => {
    await expect(
      executeSqlInWorkspace(U1, "COPY emp FROM PROGRAM 'cat /etc/passwd';", "default", { recordHistory: false })
    ).rejects.toThrow(/PROGRAM/i);
    await expect(
      executeSqlInWorkspace(U1, "SELECT pg_read_file('/etc/passwd');", "default", { recordHistory: false })
    ).rejects.toThrow(/Filesystem/i);
    await expect(
      executeSqlInWorkspace(U1, "SELECT * FROM dblink('host=evil', 'SELECT 1') AS t(a int);", "default", { recordHistory: false })
    ).rejects.toThrow(/External database/i);
  });

  it("evaluates equivalent SQL submissions by result set instead of exact string matching", async () => {
    const ev = await evaluateSqlSubmission({
      schemaSql: "CREATE TABLE nums (v INT);",
      seedSql: "INSERT INTO nums VALUES (10), (20), (30);",
      referenceSql: "SELECT v FROM nums WHERE v >= 20 ORDER BY v ASC;",
      submittedSql: "SELECT v FROM nums WHERE v > 15 ORDER BY v;",
      ordered: true,
      maxMarks: 10,
    });
    expect(ev.passed).toBe(true);
    expect(ev.status).toBe("ACCEPTED");
    expect(ev.obtainedMarks).toBe(10);

    const wrong = await evaluateSqlSubmission({
      schemaSql: "CREATE TABLE nums (v INT);",
      seedSql: "INSERT INTO nums VALUES (10), (20), (30);",
      referenceSql: "SELECT v FROM nums WHERE v >= 20;",
      submittedSql: "SELECT v FROM nums WHERE v = 10;",
      ordered: false,
      maxMarks: 10,
    });
    expect(wrong.passed).toBe(false);
    expect(wrong.status).toBe("WRONG_ANSWER");
    expect(wrong.obtainedMarks).toBe(0);
  }, 20000);
});
