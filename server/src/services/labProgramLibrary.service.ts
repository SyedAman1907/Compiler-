import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

interface DraftMlProgramSpec {
  number: number;
  slug: string;
  title: string;
  aim: string;
  description: string;
  starterCode: string;
  sampleInput: string;
  expectedOutput: string;
  difficulty: "EASY" | "MEDIUM" | "HARD";
  marks: number;
}

const ML_DRAFT_PROGRAMS: DraftMlProgramSpec[] = [
  {
    number: 1,
    slug: "ml-draft-01-numpy-array-operations",
    title: "1. NumPy Array Operations",
    aim: "Demonstrate array creation, slicing, reshaping, broadcasting, and matrix operations using NumPy.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Create 1D and 2D NumPy arrays, compute element-wise statistics (mean, std, dot product), and reshape arrays.",
    starterCode:
      'import numpy as np\narr = np.array([10, 20, 30, 40, 50])\nprint("Mean:", np.mean(arr))\nprint("Reshaped:\\n", np.arange(6).reshape(2, 3))',
    sampleInput: "",
    expectedOutput: "Mean: 30.0",
    difficulty: "EASY",
    marks: 10,
  },
  {
    number: 2,
    slug: "ml-draft-02-pandas-data-manipulation",
    title: "2. Pandas Data Manipulation",
    aim: "Load tabular data into a Pandas DataFrame, filter rows, group by categories, and summarize metrics.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Perform DataFrame creation, column selection, filtering, and groupby aggregations using Pandas.",
    starterCode:
      'import pandas as pd\ndf = pd.DataFrame({"dept": ["CSE", "CSE", "ECE"], "score": [88, 92, 85]})\nprint(df.groupby("dept")["score"].mean())',
    sampleInput: "",
    expectedOutput: "CSE    90.0",
    difficulty: "EASY",
    marks: 10,
  },
  {
    number: 3,
    slug: "ml-draft-03-data-preprocessing-missing-values",
    title: "3. Data Preprocessing & Missing Value Handling",
    aim: "Handle missing values, encode categorical features, and apply standard scaling.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Impute missing numerical values with SimpleImputer and scale features with StandardScaler.",
    starterCode:
      'import numpy as np\nimport pandas as pd\ndf = pd.DataFrame({"x": [1.0, np.nan, 3.0, 4.0]})\ndf["x"] = df["x"].fillna(df["x"].mean())\nprint(df["x"].tolist())',
    sampleInput: "",
    expectedOutput: "[1.0, 2.6666666666666665, 3.0, 4.0]",
    difficulty: "EASY",
    marks: 10,
  },
  {
    number: 4,
    slug: "ml-draft-04-data-visualization-matplotlib",
    title: "4. Data Visualization using Matplotlib",
    aim: "Generate line, bar, and scatter plots using Matplotlib and export plot.png.",
    description:
      '[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Plot a multi-series figure with titles, axis labels, and save as "plot.png".',
    starterCode:
      'import matplotlib\nmatplotlib.use("Agg")\nimport matplotlib.pyplot as plt\nplt.plot([1, 2, 3, 4], [2, 4, 6, 8], marker="o")\nplt.title("Linear Trend")\nplt.savefig("plot.png")\nprint("Plot saved")',
    sampleInput: "",
    expectedOutput: "Plot saved",
    difficulty: "EASY",
    marks: 10,
  },
  {
    number: 5,
    slug: "ml-draft-05-simple-linear-regression",
    title: "5. Simple Linear Regression",
    aim: "Fit a Simple Linear Regression model and predict target values.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Train LinearRegression from scikit-learn on 1D features and print slope, intercept, and prediction.",
    starterCode:
      'import numpy as np\nfrom sklearn.linear_model import LinearRegression\nX = np.array([[1], [2], [3], [4]])\ny = np.array([2, 4, 6, 8])\nm = LinearRegression().fit(X, y)\nprint("Pred(5):", round(float(m.predict([[5]])[0]), 2))',
    sampleInput: "",
    expectedOutput: "Pred(5): 10.0",
    difficulty: "EASY",
    marks: 10,
  },
  {
    number: 6,
    slug: "ml-draft-06-multiple-linear-regression",
    title: "6. Multiple Linear Regression",
    aim: "Train a Multiple Linear Regression model with multiple input features and evaluate R2 score.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Fit LinearRegression on multi-feature data and compute R2 score.",
    starterCode:
      'import numpy as np\nfrom sklearn.linear_model import LinearRegression\nX = np.array([[1, 1], [2, 3], [4, 2], [5, 5]])\ny = 2 * X[:, 0] + 3 * X[:, 1]\nm = LinearRegression().fit(X, y)\nprint("R2:", round(m.score(X, y), 2))',
    sampleInput: "",
    expectedOutput: "R2: 1.0",
    difficulty: "MEDIUM",
    marks: 10,
  },
  {
    number: 7,
    slug: "ml-draft-07-logistic-regression",
    title: "7. Logistic Regression",
    aim: "Implement binary classification using Logistic Regression.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Train LogisticRegression and evaluate classification accuracy.",
    starterCode:
      'import numpy as np\nfrom sklearn.linear_model import LogisticRegression\nX = np.array([[0], [1], [2], [3], [4], [5]])\ny = np.array([0, 0, 0, 1, 1, 1])\nm = LogisticRegression().fit(X, y)\nprint("Pred:", m.predict([[1], [4]]).tolist())',
    sampleInput: "",
    expectedOutput: "Pred: [0, 1]",
    difficulty: "MEDIUM",
    marks: 10,
  },
  {
    number: 8,
    slug: "ml-draft-08-k-nearest-neighbors",
    title: "8. K-Nearest Neighbors (KNN)",
    aim: "Classify samples using KNeighborsClassifier and compare k values.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Fit KNeighborsClassifier with k=3 and predict class labels.",
    starterCode:
      'import numpy as np\nfrom sklearn.neighbors import KNeighborsClassifier\nX = np.array([[0,0],[0,1],[5,5],[5,6]])\ny = np.array([0,0,1,1])\nm = KNeighborsClassifier(n_neighbors=3).fit(X, y)\nprint("Pred:", m.predict([[0.2, 0.2]]).tolist())',
    sampleInput: "",
    expectedOutput: "Pred: [0]",
    difficulty: "MEDIUM",
    marks: 10,
  },
  {
    number: 9,
    slug: "ml-draft-09-decision-tree-classification",
    title: "9. Decision Tree Classification",
    aim: "Build and evaluate a Decision Tree classifier using Gini/Entropy criterion.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Train DecisionTreeClassifier on a dataset and inspect feature importances.",
    starterCode:
      'from sklearn.datasets import load_iris\nfrom sklearn.tree import DecisionTreeClassifier\nX, y = load_iris(return_X_y=True)\nm = DecisionTreeClassifier(max_depth=3, random_state=42).fit(X, y)\nprint("Acc:", round(m.score(X, y), 2))',
    sampleInput: "",
    expectedOutput: "Acc: 0.97",
    difficulty: "MEDIUM",
    marks: 10,
  },
  {
    number: 10,
    slug: "ml-draft-10-random-forest-classification",
    title: "10. Random Forest Classification",
    aim: "Train an ensemble RandomForestClassifier and measure out-of-sample accuracy.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Split Iris dataset and evaluate RandomForestClassifier.",
    starterCode:
      'from sklearn.datasets import load_iris\nfrom sklearn.ensemble import RandomForestClassifier\nfrom sklearn.model_selection import train_test_split\nX, y = load_iris(return_X_y=True)\nX_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, random_state=42)\nm = RandomForestClassifier(n_estimators=50, random_state=42).fit(X_tr, y_tr)\nprint("Test Acc:", round(m.score(X_te, y_te), 2))',
    sampleInput: "",
    expectedOutput: "Test Acc: 1.0",
    difficulty: "MEDIUM",
    marks: 10,
  },
  {
    number: 11,
    slug: "ml-draft-11-naive-bayes-classification",
    title: "11. Naive Bayes Classification",
    aim: "Implement Gaussian Naive Bayes classification on continuous features.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Train GaussianNB and compute accuracy on test split.",
    starterCode:
      'from sklearn.datasets import load_iris\nfrom sklearn.naive_bayes import GaussianNB\nX, y = load_iris(return_X_y=True)\nm = GaussianNB().fit(X, y)\nprint("Acc:", round(m.score(X, y), 2))',
    sampleInput: "",
    expectedOutput: "Acc: 0.96",
    difficulty: "MEDIUM",
    marks: 10,
  },
  {
    number: 12,
    slug: "ml-draft-12-support-vector-machine",
    title: "12. Support Vector Machine (SVM)",
    aim: "Classify data using Support Vector Machine with RBF/linear kernel.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Fit SVC and evaluate accuracy on Iris dataset.",
    starterCode:
      'from sklearn.datasets import load_iris\nfrom sklearn.svm import SVC\nX, y = load_iris(return_X_y=True)\nm = SVC(kernel="linear").fit(X, y)\nprint("Acc:", round(m.score(X, y), 2))',
    sampleInput: "",
    expectedOutput: "Acc: 0.99",
    difficulty: "MEDIUM",
    marks: 10,
  },
  {
    number: 13,
    slug: "ml-draft-13-k-means-clustering",
    title: "13. K-Means Clustering",
    aim: "Perform unsupervised K-Means clustering and inspect cluster centroids.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Fit KMeans(n_clusters=2) on 2D points and print cluster labels.",
    starterCode:
      'import numpy as np\nfrom sklearn.cluster import KMeans\nX = np.array([[1, 1], [1.5, 2], [8, 8], [9, 9]])\nkm = KMeans(n_clusters=2, n_init=10, random_state=42).fit(X)\nprint("Clusters:", len(set(km.labels_)))',
    sampleInput: "",
    expectedOutput: "Clusters: 2",
    difficulty: "MEDIUM",
    marks: 10,
  },
  {
    number: 14,
    slug: "ml-draft-14-hierarchical-clustering",
    title: "14. Hierarchical Clustering",
    aim: "Apply Agglomerative Hierarchical Clustering and inspect cluster assignments.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Cluster points using AgglomerativeClustering with Ward linkage.",
    starterCode:
      'import numpy as np\nfrom sklearn.cluster import AgglomerativeClustering\nX = np.array([[1, 1], [1.2, 1.4], [8, 8], [8.5, 8.2]])\nlabels = AgglomerativeClustering(n_clusters=2).fit_predict(X)\nprint("Clusters:", len(set(labels)))',
    sampleInput: "",
    expectedOutput: "Clusters: 2",
    difficulty: "HARD",
    marks: 10,
  },
  {
    number: 15,
    slug: "ml-draft-15-principal-component-analysis",
    title: "15. Principal Component Analysis (PCA)",
    aim: "Reduce feature dimensionality using PCA and report explained variance ratio.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Apply PCA(n_components=2) to Iris features and print explained variance.",
    starterCode:
      'from sklearn.datasets import load_iris\nfrom sklearn.decomposition import PCA\nX, _ = load_iris(return_X_y=True)\npca = PCA(n_components=2).fit(X)\nprint("Explained:", round(float(pca.explained_variance_ratio_.sum()), 2))',
    sampleInput: "",
    expectedOutput: "Explained: 0.98",
    difficulty: "HARD",
    marks: 10,
  },
  {
    number: 16,
    slug: "ml-draft-16-model-evaluation-metrics",
    title: "16. Model Evaluation (Confusion Matrix, Precision, Recall, F1)",
    aim: "Compute confusion matrix, accuracy, precision, recall, and F1-score.",
    description:
      "[Editable Faculty Draft — Not Official Syllabus]\n\nAim: Evaluate binary predictions using scikit-learn metrics.",
    starterCode:
      'from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score, confusion_matrix\ny_true = [1, 0, 1, 1, 0, 1]\ny_pred = [1, 0, 0, 1, 0, 1]\nprint("Acc:", round(accuracy_score(y_true, y_pred), 2), "F1:", round(f1_score(y_true, y_pred), 2))\nprint(confusion_matrix(y_true, y_pred).tolist())',
    sampleInput: "",
    expectedOutput: "Acc: 0.83 F1: 0.86",
    difficulty: "MEDIUM",
    marks: 10,
  },
];

let bootstrapped = false;

export async function ensureDraftLabSubjectsAndPrograms(): Promise<void> {
  if (bootstrapped) return;
  try {
    let dept = await prisma.department.findFirst({ where: { code: "CSE" } });
    if (!dept) {
      let ay = await prisma.academicYear.findFirst({ where: { isActive: true } });
      if (!ay) {
        ay = await prisma.academicYear.upsert({
          where: { name: "2026-2027" },
          update: { isActive: true },
          create: {
            name: "2026-2027",
            startDate: new Date("2026-06-01T00:00:00Z"),
            endDate: new Date("2027-05-31T23:59:59Z"),
            isActive: true,
          },
        });
      }
      dept = await prisma.department.create({
        data: { name: "Computer Science & Engineering", code: "CSE", yearId: ay.id },
      });
    }

    let mlSub = await prisma.subject.findFirst({ where: { code: "ML" } });
    if (!mlSub) {
      mlSub = await prisma.subject.create({
        data: {
          name: "Machine Learning Lab",
          code: "ML",
          departmentId: dept.id,
          isLab: true,
          credits: 2,
        },
      });
    }

    let cnsSub = await prisma.subject.findFirst({ where: { code: "CNS" } });
    if (!cnsSub) {
      cnsSub = await prisma.subject.create({
        data: {
          name: "Cryptography & Network Security Lab",
          code: "CNS",
          departmentId: dept.id,
          isLab: true,
          credits: 2,
        },
      });
    }

    const existingMlCount = await prisma.question.count({
      where: { subjectId: mlSub.id },
    });

    if (existingMlCount === 0) {
      for (const p of ML_DRAFT_PROGRAMS) {
        const exists = await prisma.question.findUnique({ where: { slug: p.slug } });
        if (!exists) {
          await prisma.question.create({
            data: {
              title: p.title,
              slug: p.slug,
              description: `${p.description}\n\nStarter Code:\n\`\`\`python\n${p.starterCode}\n\`\`\``,
              inputFormat: p.sampleInput || "None (self-contained or stdin)",
              outputFormat: p.expectedOutput,
              constraints: `Program #${p.number} • Max Marks: ${p.marks} • Draft for Faculty Review`,
              difficulty: p.difficulty,
              source: "MANUAL",
              subjectId: mlSub.id,
              marks: p.marks,
              isPublished: false,
              isApproved: false,
            },
          });
        }
      }
    }

    bootstrapped = true;
  } catch {
    // Non-fatal if DB is temporarily unreachable at startup
  }
}

export function isLegitimateLabExperiment(q: { title: string; slug?: string | null }): boolean {
  const title = (q.title || "").trim().toLowerCase();
  const slug = (q.slug || "").trim().toLowerCase();
  if (!title) return false;
  if (title === "two sum" || slug === "two-sum" || slug.startsWith("practice-")) {
    return false;
  }
  return true;
}

export async function listLabPrograms(opts: {
  subjectCode?: string;
  includeDrafts?: boolean;
  studentView?: boolean;
}) {
  await ensureDraftLabSubjectsAndPrograms();

  const where: any = {};
  if (!opts.includeDrafts) {
    where.isPublished = true;
  }
  if (opts.subjectCode) {
    const sub = await prisma.subject.findFirst({
      where: { code: opts.subjectCode.toUpperCase() },
      select: { id: true },
    });
    if (sub) {
      where.subjectId = sub.id;
    } else {
      return [];
    }
  }

  const allRows = await prisma.question.findMany({
    where,
    include: {
      subject: { select: { id: true, code: true, name: true } },
      testCases: { orderBy: { orderIndex: "asc" } },
    },
    orderBy: [{ createdAt: "asc" }, { title: "asc" }],
  });
  const rows = allRows.filter((q) => isLegitimateLabExperiment(q));

  const studentView = Boolean(opts.studentView);
  return rows.map((q) => {
    const testCases = studentView
      ? q.testCases
          .filter((tc) => !tc.isHidden)
          .map((tc) => ({
            id: tc.id,
            input: tc.input,
            // expectedOutput is never returned to students.
            isHidden: tc.isHidden,
            isSample: tc.isSample,
            marks: Number(tc.marks) || tc.scoreWeight,
            orderIndex: tc.orderIndex,
          }))
      : q.testCases.map((tc) => ({
          id: tc.id,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          isHidden: tc.isHidden,
          isSample: tc.isSample,
          marks: Number(tc.marks) || tc.scoreWeight,
          orderIndex: tc.orderIndex,
        }));
    return {
      id: q.id,
      title: q.title,
      slug: q.slug,
      description: q.description,
      inputFormat: q.inputFormat,
      outputFormat: q.outputFormat,
      constraints: q.constraints,
      difficulty: q.difficulty,
      marks: Number(q.maxMarks ?? q.marks),
      maxMarks: Number(q.maxMarks ?? q.marks),
      supportedLanguages: q.supportedLanguages,
      evaluationMethod: q.evaluationMethod,
      evaluationTolerance: q.evaluationTolerance,
      testCases,
      isPublished: q.isPublished,
      isApproved: q.isApproved,
      subjectCode: q.subject?.code || "GENERAL",
      subjectName: q.subject?.name || "General",
      language: q.subject?.code === "ML" ? "PYTHON" : "C",
      createdAt: q.createdAt,
    };
  });
}

export interface LabTestCaseInput {
  input?: string;
  expectedOutput: string;
  isHidden?: boolean;
  marks: number;
}

function validateTestCaseMarks(maxMarks: number, testCases: LabTestCaseInput[], requireExactMatch: boolean) {
  if (!Number.isFinite(maxMarks) || maxMarks <= 0) {
    throw new ApiError("Maximum marks must be greater than 0.", 400);
  }
  let sum = 0;
  for (const tc of testCases) {
    const m = Number(tc.marks);
    if (!Number.isFinite(m) || m < 0) {
      throw new ApiError("Test case marks must be non-negative.", 400);
    }
    if (!String(tc.expectedOutput ?? "").trim()) {
      throw new ApiError("Every test case must have an expected output.", 400);
    }
    sum += m;
  }
  if (requireExactMatch) {
    if (testCases.length === 0) {
      throw new ApiError("Add at least one public or hidden test case before publishing.", 400);
    }
    if (Math.abs(sum - maxMarks) > 0.01) {
      throw new ApiError(
        `Allocated test case marks (${sum.toFixed(2)}) must equal maximum marks (${maxMarks.toFixed(2)}) before publishing.`,
        400
      );
    }
  }
}

export async function createLabProgram(input: {
  title: string;
  description: string;
  subjectCode?: string;
  difficulty?: string;
  marks?: number;
  maxMarks?: number;
  supportedLanguages?: string[];
  evaluationMethod?: string;
  evaluationTolerance?: number;
  testCases?: LabTestCaseInput[];
  inputFormat?: string;
  outputFormat?: string;
  constraints?: string;
  isPublished?: boolean;
  createdBy?: string;
}) {
  await ensureDraftLabSubjectsAndPrograms();
  const code = (input.subjectCode || "ML").toUpperCase();
  const sub = await prisma.subject.findFirst({ where: { code } });
  const slug = `${code.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const maxMarks = Number(input.maxMarks ?? input.marks ?? 10);
  const testCases = Array.isArray(input.testCases) ? input.testCases : [];
  if (testCases.length > 0 || input.isPublished) {
    validateTestCaseMarks(maxMarks, testCases, Boolean(input.isPublished && testCases.length > 0));
  }

  return prisma.question.create({
    data: {
      title: input.title.trim(),
      slug,
      description: input.description.trim(),
      inputFormat: input.inputFormat || null,
      outputFormat: input.outputFormat || null,
      constraints: input.constraints || null,
      difficulty: (input.difficulty || "MEDIUM").toUpperCase(),
      source: "MANUAL",
      subjectId: sub?.id || null,
      marks: Math.round(maxMarks),
      maxMarks,
      supportedLanguages:
        Array.isArray(input.supportedLanguages) && input.supportedLanguages.length > 0
          ? input.supportedLanguages
          : ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      evaluationMethod: input.evaluationMethod || "EXACT",
      evaluationTolerance: Number(input.evaluationTolerance ?? 0.01),
      isPublished: Boolean(input.isPublished),
      isApproved: Boolean(input.isPublished),
      createdBy: input.createdBy || null,
      ...(testCases.length > 0
        ? {
            testCases: {
              create: testCases.map((tc, idx) => ({
                input: String(tc.input ?? ""),
                expectedOutput: String(tc.expectedOutput ?? ""),
                isHidden: Boolean(tc.isHidden),
                isSample: !tc.isHidden,
                orderIndex: idx,
                marks: Number(tc.marks),
                scoreWeight: Math.round(Number(tc.marks)),
              })),
            },
          }
        : {}),
    },
    include: { testCases: { orderBy: { orderIndex: "asc" } } },
  });
}

export async function updateLabProgram(
  id: string,
  input: {
    title?: string;
    description?: string;
    difficulty?: string;
    marks?: number;
    maxMarks?: number;
    supportedLanguages?: string[];
    evaluationMethod?: string;
    evaluationTolerance?: number;
    testCases?: LabTestCaseInput[];
    inputFormat?: string;
    outputFormat?: string;
    constraints?: string;
    isPublished?: boolean;
  }
) {
  const existing = await prisma.question.findUnique({
    where: { id },
    include: { testCases: true },
  });
  if (!existing) throw new ApiError("Program not found", 404);

  const nextMaxMarks = Number(input.maxMarks ?? input.marks ?? existing.maxMarks ?? existing.marks);
  const nextTestCases = Array.isArray(input.testCases)
    ? input.testCases
    : existing.testCases.map((tc) => ({
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        isHidden: tc.isHidden,
        marks: Number(tc.marks) || tc.scoreWeight,
      }));

  if (input.isPublished && nextTestCases.length > 0) {
    validateTestCaseMarks(nextMaxMarks, nextTestCases, true);
  } else if (Array.isArray(input.testCases) && input.testCases.length > 0) {
    validateTestCaseMarks(nextMaxMarks, input.testCases, Boolean(input.isPublished));
  }

  return prisma.$transaction(async (tx) => {
    if (Array.isArray(input.testCases)) {
      await tx.testCase.deleteMany({ where: { questionId: id } });
      if (input.testCases.length > 0) {
        await tx.testCase.createMany({
          data: input.testCases.map((tc, idx) => ({
            questionId: id,
            input: String(tc.input ?? ""),
            expectedOutput: String(tc.expectedOutput ?? ""),
            isHidden: Boolean(tc.isHidden),
            isSample: !tc.isHidden,
            orderIndex: idx,
            marks: Number(tc.marks),
            scoreWeight: Math.round(Number(tc.marks)),
          })),
        });
      }
    }

    return tx.question.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.difficulty !== undefined ? { difficulty: input.difficulty.toUpperCase() } : {}),
        ...(input.maxMarks !== undefined || input.marks !== undefined
          ? { maxMarks: nextMaxMarks, marks: Math.round(nextMaxMarks) }
          : {}),
        ...(Array.isArray(input.supportedLanguages)
          ? { supportedLanguages: input.supportedLanguages }
          : {}),
        ...(input.evaluationMethod !== undefined ? { evaluationMethod: input.evaluationMethod } : {}),
        ...(input.evaluationTolerance !== undefined
          ? { evaluationTolerance: Number(input.evaluationTolerance) }
          : {}),
        ...(input.inputFormat !== undefined ? { inputFormat: input.inputFormat } : {}),
        ...(input.outputFormat !== undefined ? { outputFormat: input.outputFormat } : {}),
        ...(input.constraints !== undefined ? { constraints: input.constraints } : {}),
        ...(input.isPublished !== undefined
          ? { isPublished: input.isPublished, isApproved: input.isPublished }
          : {}),
      },
      include: { testCases: { orderBy: { orderIndex: "asc" } } },
    });
  });
}

export async function deleteLabProgram(id: string) {
  const existing = await prisma.question.findUnique({ where: { id } });
  if (!existing) throw new ApiError("Program not found", 404);
  await prisma.question.delete({ where: { id } });
  return { deleted: id };
}
