import { Prisma, QuestionSource, Difficulty } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";

/**
 * Phase 12 — ML Rote Learning: "Intelligent Knowledge Retrieval System using Learning by Rote"
 *
 * Idempotent boot-time seeder. Creates the ML Laboratory question exactly once (by slug)
 * and seeds its 8 test cases (3 public / 5 hidden) plus Python ML starter code.
 *
 * Never mutates official academic records; only inserts the single Question row and its
 * related starterCode/testCases if they are missing.
 */

const ML_QUESTION_SLUG = "ml-rote-learning-knowledge-retrieval";
const ML_SUBJECT_CODE = "ML";

const STARTER_CODE: Record<string, string> = {
  PYTHON: `# Intelligent Knowledge Retrieval System using Learning by Rote
# RGMCSE - Machine Learning Laboratory

knowledge_base = {}      # question -> answer
keyword_index = {}       # keyword -> list of (question, answer)


def add_knowledge(question, answer):
    question = question.strip()
    if not question:
        print("Question cannot be empty.")
        return
    knowledge_base[question] = answer
    for word in question.lower().split():
        keyword_index.setdefault(word, []).append((question, answer))
    print("Knowledge added successfully.")


def retrieve_using_question(question):
    question = question.strip()
    if question in knowledge_base:
        print(knowledge_base[question])
    else:
        print("Knowledge not found.")


def retrieve_using_keyword(keyword):
    keyword = keyword.strip().lower()
    results = keyword_index.get(keyword, [])
    if results:
        for q, a in results:
            print(f"Q: {q}")
            print(f"A: {a}")
    else:
        print("No knowledge found for keyword.")


def update_knowledge(question, new_answer):
    question = question.strip()
    if question in knowledge_base:
        knowledge_base[question] = new_answer
        print("Knowledge updated successfully.")
    else:
        print("Knowledge not found. Cannot update.")


def delete_knowledge(question):
    question = question.strip()
    if question in knowledge_base:
        del knowledge_base[question]
        rebuild_index()
        print("Knowledge deleted successfully.")
    else:
        print("Knowledge not found. Cannot delete.")


def rebuild_index():
    keyword_index.clear()
    for q, a in knowledge_base.items():
        for word in q.lower().split():
            keyword_index.setdefault(word, []).append((q, a))


def display_knowledge_base():
    if not knowledge_base:
        print("Knowledge base is empty.")
        return
    for q, a in knowledge_base.items():
        print(f"Q: {q}")
        print(f"A: {a}")
        print("-" * 30)


def main():
    while True:
        print("\\n=== Intelligent Knowledge Retrieval System ===")
        print("1. Add knowledge")
        print("2. Retrieve using question")
        print("3. Retrieve using keyword")
        print("4. Update knowledge")
        print("5. Delete knowledge")
        print("6. Display knowledge base")
        print("7. Handle missing knowledge")
        print("8. Handle invalid choices")
        print("9. Exit normally")
        choice = input("Enter your choice: ").strip()

        if choice == "1":
            q = input("Enter question: ")
            a = input("Enter answer: ")
            add_knowledge(q, a)
        elif choice == "2":
            q = input("Enter question to retrieve: ")
            retrieve_using_question(q)
        elif choice == "3":
            kw = input("Enter keyword: ")
            retrieve_using_keyword(kw)
        elif choice == "4":
            q = input("Enter question to update: ")
            a = input("Enter new answer: ")
            update_knowledge(q, a)
        elif choice == "5":
            q = input("Enter question to delete: ")
            delete_knowledge(q)
        elif choice == "6":
            display_knowledge_base()
        elif choice == "7":
            q = input("Enter question to check: ")
            if q in knowledge_base:
                print("Knowledge found.")
            else:
                print("Knowledge not found.")
        elif choice == "8":
            print("Invalid choice handling demo.")
        elif choice == "9":
            print("Exiting normally. Goodbye!")
            break
        else:
            print("Invalid choice. Please try again.")


if __name__ == "__main__":
    main()
`,

  PYTHON_ML: `# Intelligent Knowledge Retrieval System using Learning by Rote
# RGMCSE - Machine Learning Laboratory (Python ML)

knowledge_base = {}      # question -> answer
keyword_index = {}       # keyword -> list of (question, answer)


def add_knowledge(question, answer):
    question = question.strip()
    if not question:
        print("Question cannot be empty.")
        return
    knowledge_base[question] = answer
    for word in question.lower().split():
        keyword_index.setdefault(word, []).append((question, answer))
    print("Knowledge added successfully.")


def retrieve_using_question(question):
    question = question.strip()
    if question in knowledge_base:
        print(knowledge_base[question])
    else:
        print("Knowledge not found.")


def retrieve_using_keyword(keyword):
    keyword = keyword.strip().lower()
    results = keyword_index.get(keyword, [])
    if results:
        for q, a in results:
            print(f"Q: {q}")
            print(f"A: {a}")
    else:
        print("No knowledge found for keyword.")


def update_knowledge(question, new_answer):
    question = question.strip()
    if question in knowledge_base:
        knowledge_base[question] = new_answer
        print("Knowledge updated successfully.")
    else:
        print("Knowledge not found. Cannot update.")


def delete_knowledge(question):
    question = question.strip()
    if question in knowledge_base:
        del knowledge_base[question]
        rebuild_index()
        print("Knowledge deleted successfully.")
    else:
        print("Knowledge not found. Cannot delete.")


def rebuild_index():
    keyword_index.clear()
    for q, a in knowledge_base.items():
        for word in q.lower().split():
            keyword_index.setdefault(word, []).append((q, a))


def display_knowledge_base():
    if not knowledge_base:
        print("Knowledge base is empty.")
        return
    for q, a in knowledge_base.items():
        print(f"Q: {q}")
        print(f"A: {a}")
        print("-" * 30)


def main():
    while True:
        print("\\n=== Intelligent Knowledge Retrieval System ===")
        print("1. Add knowledge")
        print("2. Retrieve using question")
        print("3. Retrieve using keyword")
        print("4. Update knowledge")
        print("5. Delete knowledge")
        print("6. Display knowledge base")
        print("7. Handle missing knowledge")
        print("8. Handle invalid choices")
        print("9. Exit normally")
        choice = input("Enter your choice: ").strip()

        if choice == "1":
            q = input("Enter question: ")
            a = input("Enter answer: ")
            add_knowledge(q, a)
        elif choice == "2":
            q = input("Enter question to retrieve: ")
            retrieve_using_question(q)
        elif choice == "3":
            kw = input("Enter keyword: ")
            retrieve_using_keyword(kw)
        elif choice == "4":
            q = input("Enter question to update: ")
            a = input("Enter new answer: ")
            update_knowledge(q, a)
        elif choice == "5":
            q = input("Enter question to delete: ")
            delete_knowledge(q)
        elif choice == "6":
            display_knowledge_base()
        elif choice == "7":
            q = input("Enter question to check: ")
            if q in knowledge_base:
                print("Knowledge found.")
            else:
                print("Knowledge not found.")
        elif choice == "8":
            print("Invalid choice handling demo.")
        elif choice == "9":
            print("Exiting normally. Goodbye!")
            break
        else:
            print("Invalid choice. Please try again.")


if __name__ == "__main__":
    main()
`,
};

const TEST_CASES: Array<{
  input: string;
  expectedOutput: string;
  isHidden: boolean;
  isSample: boolean;
  orderIndex: number;
  scoreWeight: number;
  marks: number;
}> = [
  // TC01 - Add knowledge (Public)
  {
    input: `1\nWhat is machine learning?\nMachine learning is a subset of AI that enables systems to learn from data.\n9\n`,
    expectedOutput: "Knowledge added successfully.",
    isHidden: false,
    isSample: false,
    orderIndex: 1,
    scoreWeight: 100,
    marks: 5,
  },
  // TC02 - Retrieve using question (Public)
  {
    input: `1\nWhat is Python?\nPython is a high-level programming language.\n2\nWhat is Python?\n9\n`,
    expectedOutput: "Python is a high-level programming language.",
    isHidden: false,
    isSample: false,
    orderIndex: 2,
    scoreWeight: 100,
    marks: 5,
  },
  // TC03 - Retrieve using keyword (Public)
  {
    input: `1\nWhat is Python?\nPython is a high-level programming language.\n3\npython\n9\n`,
    expectedOutput: "Python is a high-level programming language.",
    isHidden: false,
    isSample: false,
    orderIndex: 3,
    scoreWeight: 100,
    marks: 5,
  },
  // TC04 - Update knowledge (Hidden)
  {
    input: `1\nCapital of France?\nParis is capital.\n4\nCapital of France?\nParis is the capital of France.\n2\nCapital of France?\n9\n`,
    expectedOutput: "Knowledge updated successfully.\nParis is the capital of France.",
    isHidden: true,
    isSample: false,
    orderIndex: 4,
    scoreWeight: 100,
    marks: 5,
  },
  // TC05 - Delete knowledge (Hidden)
  {
    input: `1\nCapital of France?\nParis is capital.\n5\nCapital of France?\n2\nCapital of France?\n9\n`,
    expectedOutput: "Knowledge deleted successfully.\nKnowledge not found.",
    isHidden: true,
    isSample: false,
    orderIndex: 5,
    scoreWeight: 100,
    marks: 5,
  },
  // TC06 - Display knowledge base (Hidden)
  {
    input: `1\nWhat is AI?\nAI is artificial intelligence.\n6\n9\n`,
    expectedOutput: "Q: What is AI?\nA: AI is artificial intelligence.",
    isHidden: true,
    isSample: false,
    orderIndex: 6,
    scoreWeight: 100,
    marks: 5,
  },
  // TC07 - Missing knowledge handling (Hidden)
  {
    input: `2\nCapital of Mars?\n9\n`,
    expectedOutput: "Knowledge not found.",
    isHidden: true,
    isSample: false,
    orderIndex: 7,
    scoreWeight: 100,
    marks: 5,
  },
  // TC08 - Case-insensitive retrieval and invalid choice (Hidden)
  {
    input: `1\nWhat is Machine Learning?\nML is a subset of AI.\n0\n3\nmachine learning\n9\n`,
    expectedOutput: "Invalid choice.\nML is a subset of AI.",
    isHidden: true,
    isSample: false,
    orderIndex: 8,
    scoreWeight: 100,
    marks: 5,
  },
];

const QUESTION_STATEMENT = `# Intelligent Knowledge Retrieval System using Learning by Rote

## Subject
Machine Learning Laboratory

## Language
Python ML

## Difficulty
Medium

## Maximum Marks
40

## Problem Statement
Design and implement an **Intelligent Knowledge Retrieval System** based on **Learning by Rote** (memorisation-based retrieval). The system maintains a knowledge base of question-answer pairs and supports retrieval both by exact question and by keyword. All knowledge is stored in-memory during a single program execution.

## Menu (displayed repeatedly until exit)
1. Add knowledge
2. Retrieve using question
3. Retrieve using keyword
4. Update knowledge
5. Delete knowledge
6. Display knowledge base
7. Handle missing knowledge
8. Handle invalid choices
9. Exit normally

## Operations
1. **Add knowledge** — Accept a question and its answer, store them in the knowledge base, and index the question's keywords for later retrieval.
2. **Retrieve using question** — Accept a question and print the stored answer if present, otherwise report that knowledge is not found.
3. **Retrieve using keyword** — Accept a keyword (case-insensitive) and print all matching question-answer pairs.
4. **Update knowledge** — Accept a question and a new answer; update the answer if the question exists, otherwise report that knowledge is not found.
5. **Delete knowledge** — Accept a question and remove it from the knowledge base if present, otherwise report that knowledge is not found.
6. **Display knowledge base** — Print all stored question-answer pairs. If empty, report that the knowledge base is empty.
7. **Handle missing knowledge** — Check whether a given question exists in the knowledge base and report found/not found.
8. **Handle invalid choices** — Reject any menu choice outside 1-9 with an "Invalid choice" message and continue.
9. **Exit normally** — Print "Exiting normally. Goodbye!" and terminate.

## Input Format
- Each interaction begins by displaying the menu and reading an integer choice (1-9).
- Based on the choice, the program reads the required data (question, answer, keyword) from standard input.
- Choice 9 terminates the program.

## Expected Output
- Confirmation messages for add/update/delete operations ("Knowledge added/updated/deleted successfully.").
- Retrieved answers or "Knowledge not found." / "No knowledge found for keyword." for retrieval operations.
- "Invalid choice." for out-of-range menu selections.
- "Exiting normally. Goodbye!" on exit.

## Test Cases
| Test | Operation | Visibility | Marks |
|------|-----------|------------|-------|
| TC01 | Add knowledge | Public | 5 |
| TC02 | Retrieve using question | Public | 5 |
| TC03 | Retrieve using keyword | Public | 5 |
| TC04 | Update knowledge | Hidden | 5 |
| TC05 | Delete knowledge | Hidden | 5 |
| TC06 | Display knowledge base | Hidden | 5 |
| TC07 | Missing knowledge handling | Hidden | 5 |
| TC08 | Case-insensitive retrieval and invalid choice | Hidden | 5 |

## Requirements
- Use Python 3 / Python ML.
- Implement all 9 menu operations.
- Keyword retrieval must be case-insensitive.
- Repeated accepted submissions count as ONE unique solved program.
- Hidden test cases must not be exposed to students.
`;

export interface MlRoteQuestionResult {
  questionId: string;
  subjectId: string | null;
  slug: string;
  created: boolean;
}

export async function ensureMlRoteLearningQuestion(): Promise<MlRoteQuestionResult> {
  // 1. Resolve the ML subject if it already exists (additive; do not create Subject rows
  //    because Subject requires a Department -> AcademicYear chain that may not exist).
  //    `code` is indexed but not @unique, so use findFirst.
  let subject = await prisma.subject.findFirst({ where: { code: ML_SUBJECT_CODE } });

  // 2. Idempotent question upsert by slug (prevents duplicate questions)
  const existing = await prisma.question.findUnique({ where: { slug: ML_QUESTION_SLUG } });
  if (existing) {
    // Ensure starter code and test cases are present even if question pre-existed empty
    await ensureStarterCode(existing.id);
    await ensureTestCases(existing.id);
    return { questionId: existing.id, subjectId: existing.subjectId ?? null, slug: existing.slug, created: false };
  }

  const question = await prisma.question.create({
    data: {
      title: "Intelligent Knowledge Retrieval System using Learning by Rote",
      slug: ML_QUESTION_SLUG,
      description: QUESTION_STATEMENT,
      inputFormat: "Menu choice (1-9) followed by question/answer/keyword data as prompted.",
      outputFormat: "Confirmation messages, retrieved answers, or not-found messages; ends with 'Exiting normally. Goodbye!'.",
      constraints: "Single program execution. In-memory knowledge base. Case-insensitive keyword retrieval.",
      difficulty: "MEDIUM" as Difficulty,
      source: QuestionSource.MANUAL,
      subjectId: subject?.id ?? null,
      marks: 40,
      maxMarks: 40,
      supportedLanguages: ["PYTHON", "PYTHON_ML"],
      evaluationMethod: "EXACT",
      evaluationTolerance: 0.01,
      maxTimeLimit: 15000,
      maxMemoryLimit: 256,
      isPublished: true,
      isApproved: true,
      createdBy: null,
      starterCode: STARTER_CODE,
    },
  });
  logger.info(`[ML Rote] Created question "${question.title}" (${question.id}) subject=${subject?.id ?? null}`);

  await ensureStarterCode(question.id);
  await ensureTestCases(question.id);

  return { questionId: question.id, subjectId: question.subjectId ?? null, slug: question.slug, created: true };
}

async function ensureStarterCode(questionId: string) {
  const existing = await prisma.languageStarterCode.findFirst({
    where: { problemId: questionId, language: "PYTHON" },
    select: { id: true },
  });
  if (existing) return;
  await prisma.languageStarterCode.create({
    data: { problemId: questionId, language: "PYTHON", code: STARTER_CODE.PYTHON_ML },
  });
  logger.info(`[ML Rote] Seeded starter code for question ${questionId}`);
}

async function ensureTestCases(questionId: string) {
  const count = await prisma.testCase.count({ where: { questionId } });
  if (count > 0) return;
  await prisma.testCase.createMany({
    data: TEST_CASES.map((tc) => ({
      questionId,
      input: tc.input,
      expectedOutput: tc.expectedOutput,
      isHidden: tc.isHidden,
      isSample: tc.isSample,
      orderIndex: tc.orderIndex,
      scoreWeight: tc.scoreWeight,
      marks: tc.marks,
    })),
  });
  logger.info(`[ML Rote] Seeded ${TEST_CASES.length} test cases for question ${questionId}`);
}

export async function getMlRoteQuestionId(): Promise<string | null> {
  const q = await prisma.question.findUnique({ where: { slug: ML_QUESTION_SLUG }, select: { id: true } });
  return q ? q.id : null;
}
