import { describe, expect, it } from "vitest";
import { parseLeetCodeUsername } from "../src/services/leetcodeSync.service";
import {
  isPlaceholderOrGeneratedEmail,
  validateStudentEmail,
  validateIndianMobile,
} from "../src/services/profile.service";

describe("Onboarding Validation", () => {
  it("normalizes valid LeetCode profile URLs and rejects invalid/non-profile links", () => {
    expect(parseLeetCodeUsername("https://leetcode.com/u/aman_codes/")).toEqual({
      username: "aman_codes",
      profileUrl: "https://leetcode.com/u/aman_codes/",
    });
    expect(parseLeetCodeUsername("https://www.leetcode.com/aman-01")).toEqual({
      username: "aman-01",
      profileUrl: "https://leetcode.com/u/aman-01/",
    });
    expect(() => parseLeetCodeUsername("https://linkedin.com/in/aman")).toThrow();
    expect(() => parseLeetCodeUsername("https://github.com/aman")).toThrow();
    expect(() => parseLeetCodeUsername("https://leetcode.com/problems/two-sum/")).toThrow();
    expect(() => parseLeetCodeUsername("https://leetcode.com/contest/weekly-contest-400/")).toThrow();
    expect(() => parseLeetCodeUsername("javascript:alert(1)")).toThrow();
  });

  it("validates student email and rejects placeholder/system-generated emails", () => {
    expect(validateStudentEmail("  Student.Real@gmail.com  ", "24091A0514")).toBe(
      "student.real@gmail.com"
    );
    expect(isPlaceholderOrGeneratedEmail("24091a0514@rgmcet.edu.in", "24091A0514")).toBe(true);
    expect(() => validateStudentEmail("24091a0514@rgmcet.edu.in", "24091A0514")).toThrow();
    expect(() => validateStudentEmail("test@example.com", "24091A0514")).toThrow();
    expect(() => validateStudentEmail("not-an-email", "24091A0514")).toThrow();
  });

  it("validates and normalizes +91 Indian mobile numbers", () => {
    expect(validateIndianMobile("9876543210")).toBe("+919876543210");
    expect(validateIndianMobile("+91 98765 43210")).toBe("+919876543210");
    expect(() => validateIndianMobile("1234567890")).toThrow();
    expect(() => validateIndianMobile("98765abcde")).toThrow();
    expect(() => validateIndianMobile("98765")).toThrow();
  });
});
