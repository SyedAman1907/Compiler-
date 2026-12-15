import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const CATEGORIES = [
  { name: "Machine Learning", slug: "machine-learning", description: "Discussions on ML algorithms, models, and applications", color: "#FF6D24", sortOrder: 1 },
  { name: "Cryptography and Network Security", slug: "cryptography-network-security", description: "Cryptography, network security, and CNS lab discussions", color: "#4E413B", sortOrder: 2 },
  { name: "Data Structures and Algorithms", slug: "dsa", description: "DSA concepts, problems, and solution approaches", color: "#857671", sortOrder: 3 },
  { name: "Java", slug: "java", description: "Java programming discussions", color: "#E2DED3", sortOrder: 4 },
  { name: "Python", slug: "python", description: "Python programming discussions", color: "#FF6D24", sortOrder: 5 },
  { name: "C Programming", slug: "c-programming", description: "C programming discussions", color: "#4E413B", sortOrder: 6 },
  { name: "C++", slug: "cpp", description: "C++ programming discussions", color: "#857671", sortOrder: 7 },
  { name: "JavaScript", slug: "javascript", description: "JavaScript and web development discussions", color: "#E2DED3", sortOrder: 8 },
  { name: "Web Development", slug: "web-development", description: "Full-stack web development", color: "#FF6D24", sortOrder: 9 },
  { name: "Database Management Systems", slug: "dbms", description: "Database concepts and SQL", color: "#4E413B", sortOrder: 10 },
  { name: "SQL", slug: "sql", description: "SQL queries and database design", color: "#857671", sortOrder: 11 },
  { name: "System Design", slug: "system-design", description: "System design and architecture", color: "#E2DED3", sortOrder: 12 },
  { name: "Operating Systems", slug: "operating-systems", description: "OS concepts and discussions", color: "#FF6D24", sortOrder: 13 },
  { name: "Computer Networks", slug: "computer-networks", description: "Networking concepts and protocols", color: "#4E413B", sortOrder: 14 },
  { name: "DevOps", slug: "devops", description: "DevOps practices and tools", color: "#857671", sortOrder: 15 },
  { name: "Artificial Intelligence", slug: "artificial-intelligence", description: "AI concepts and applications", color: "#E2DED3", sortOrder: 16 },
  { name: "Aptitude", slug: "aptitude", description: "Quantitative and logical aptitude", color: "#FF6D24", sortOrder: 17 },
  { name: "Placement Preparation", slug: "placement-preparation", description: "Placement and interview preparation", color: "#4E413B", sortOrder: 18 },
  { name: "General Technical Discussions", slug: "general-technical", description: "General academic and technical discussions", color: "#857671", sortOrder: 19 },
];

async function main() {
  console.log("[Seed Forum] Creating discussion categories...");
  let created = 0;
  for (const c of CATEGORIES) {
    await prisma.forumCategory.upsert({
      where: { slug: c.slug },
      update: {},
      create: c,
    });
    created++;
  }
  console.log(`[Seed Forum] Created/verified ${created} categories`);
}

main()
  .catch((e) => {
    console.error("[Seed Forum] Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
