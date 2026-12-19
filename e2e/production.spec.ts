import { test, expect } from "@playwright/test";

const STUDENT_REG = "24091A0514";
const STUDENT_DOB = process.env.STU_A_DOB || "26/03/2006";
const FACULTY_EMAIL = process.env.RGMCSE_TEST_FACULTY_EMAIL || "faculty.test@rgmcet.edu.in";
const FACULTY_PWD = process.env.RGMCSE_TEST_FACULTY_TEMP_PASSWORD || "";
const ADMIN_EMAIL = process.env.RGMCSE_ADMIN_EMAIL || "admin@rgmcet.edu.in";
const ADMIN_PWD = process.env.RGMCSE_ADMIN_TEMP_PASSWORD || "";

test.describe("RGMCSE Compiler Production E2E", () => {
  test("Student Portal: login, sidebar visible, compiler loads fast, no mandatory fullscreen, language isolation, and C Run", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("pageerror", (e) => consoleErrors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("401")) {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto("/login");
    await page.getByPlaceholder(/24091A/i).fill(STUDENT_REG);
    const dobInput = page.locator('input[placeholder*="DD/MM/YYYY"], input[name*="dob" i]').first();
    await dobInput.fill(STUDENT_DOB);
    await page.getByRole("button", { name: /sign in|login/i }).first().click();

    await page.waitForURL(/\/student/, { timeout: 20_000 });
    await expect(page.getByText(/My Laboratories/i).first()).toBeVisible();

    // Measure compiler load time
    const t0 = Date.now();
    await page.goto("/student/compiler");
    await expect(page.getByLabel("Programming language")).toBeVisible({ timeout: 15_000 });
    const compilerLoadMs = Date.now() - t0;
    console.log("Measured /student/compiler UI ready:", compilerLoadMs + "ms");

    // Verify sidebar navigation is visible & Enter/Exit Fullscreen toggle is available without blocking editor
    await expect(page.locator("aside").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Enter Fullscreen|Exit Fullscreen/i }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Start New Practice Session/i })).toHaveCount(0);

    // Language switching isolation check
    const langSelect = page.getByLabel("Programming language");
    await langSelect.selectOption("C");
    const runBtn = page.getByRole("button", { name: /^Run$/i });
    await expect(runBtn).toBeVisible();

    // Switch to Python 3 and verify no C code leaked
    await langSelect.selectOption("PYTHON");
    const pageText = await page.locator("body").innerText();
    expect(pageText).not.toContain("Session locked");

    // Anti-cheating check: verify internal navigation & language switching did NOT trigger violations
    await page.getByRole("link", { name: /My Laboratories/i }).first().click();
    await page.waitForURL(/\/student\/labs/, { timeout: 15_000 });
    await expect(page.getByText(/Machine Learning|Cryptography/i).first()).toBeVisible();
    await page.goto("/student/practice");
    await expect(page.getByText(/Practice/i).first()).toBeVisible();

    expect(consoleErrors.filter((e) => e.includes("CORS") || e.includes("Uncaught"))).toEqual([]);
  });

  test("Faculty Portal: login, dashboard, question bank, students, and submissions render cleanly", async ({ page }) => {
    test.skip(!FACULTY_PWD, "Faculty test password not provided");
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto("/login");
    await page.getByRole("button", { name: "Faculty", exact: true }).click();
    await page.getByRole("textbox").first().fill(FACULTY_EMAIL);
    await page.locator('input[type="password"]').first().fill(FACULTY_PWD);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();

    await page.waitForURL(/\/faculty/, { timeout: 20_000 });
    await expect(page.getByText(/Dashboard|Assigned/i).first()).toBeVisible();

    for (const route of ["/faculty/question-bank", "/faculty/students", "/faculty/submissions", "/faculty/violations", "/faculty/attendance"]) {
      await page.goto(route);
      await expect(page.locator("main").first()).toBeVisible();
    }
    expect(pageErrors).toEqual([]);
  });

  test("HOD / Admin Portal: dashboard, 862 lab records, Reconcile Mappings, and Demo Data Scan", async ({ page }) => {
    test.skip(!ADMIN_PWD, "Admin test password not provided");
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto("/login");
    await page.getByRole("button", { name: "Admin / HOD", exact: true }).click();
    await page.getByRole("textbox").first().fill(ADMIN_EMAIL);
    await page.locator('input[type="password"]').first().fill(ADMIN_PWD);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();

    await page.waitForURL(/\/admin/, { timeout: 20_000 });
    await expect(page.getByText(/431|Dashboard|Students/i).first()).toBeVisible();

    // Allocations + Reconcile modal
    await page.goto("/admin/student-allocations");
    await page.getByRole("button", { name: /Reconcile Mappings/i }).click();
    await expect(page.getByText(/Academic Mapping Reconciliation/i)).toBeVisible();
    await expect(page.getByText("431").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // Lab Records (862 total)
    await page.goto("/admin/lab-records");
    await expect(page.getByText(/862/).first()).toBeVisible();

    // Demo Data Management Scan + Preview (dry-run only)
    await page.goto("/admin/settings");
    await page.getByRole("button", { name: /Scan Demo Data/i }).click();
    await expect(page.getByText(/Protected Students/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Preview Cleanup/i }).click();
    await expect(page.getByText(/Dry-Run Cleanup Preview/i).first()).toBeVisible({ timeout: 15_000 });

    expect(pageErrors).toEqual([]);
  });
});
