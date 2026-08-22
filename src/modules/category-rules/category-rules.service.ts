import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

function serialize(rule: { id: string; keyword: string; categoryId: string; createdAt: Date; category: { name: string } }) {
  return { id: rule.id, keyword: rule.keyword, categoryId: rule.categoryId, categoryName: rule.category.name, createdAt: rule.createdAt };
}

export async function listCategoryRules(userId: string) {
  const rules = await prisma.categoryRule.findMany({
    where: { userId },
    include: { category: true },
    orderBy: { createdAt: "asc" },
  });
  return rules.map(serialize);
}

export async function createCategoryRule(userId: string, data: { keyword: string; categoryId: string }) {
  const category = await prisma.category.findFirst({ where: { id: data.categoryId, userId } });
  if (!category) throw new ApiError(404, "Category not found");

  const existing = await prisma.categoryRule.findFirst({
    where: { userId, keyword: { equals: data.keyword, mode: "insensitive" } },
  });
  if (existing) throw new ApiError(409, "A rule for this keyword already exists");

  const rule = await prisma.categoryRule.create({
    data: { userId, keyword: data.keyword, categoryId: data.categoryId },
    include: { category: true },
  });
  return serialize(rule);
}

export async function updateCategoryRule(userId: string, id: string, data: { keyword?: string; categoryId?: string }) {
  const existing = await prisma.categoryRule.findFirst({ where: { id, userId } });
  if (!existing) throw new ApiError(404, "Rule not found");

  if (data.categoryId) {
    const category = await prisma.category.findFirst({ where: { id: data.categoryId, userId } });
    if (!category) throw new ApiError(404, "Category not found");
  }

  if (data.keyword) {
    const duplicate = await prisma.categoryRule.findFirst({
      where: { userId, keyword: { equals: data.keyword, mode: "insensitive" }, id: { not: id } },
    });
    if (duplicate) throw new ApiError(409, "A rule for this keyword already exists");
  }

  const rule = await prisma.categoryRule.update({
    where: { id },
    data: { keyword: data.keyword, categoryId: data.categoryId },
    include: { category: true },
  });
  return serialize(rule);
}

export async function deleteCategoryRule(userId: string, id: string) {
  const existing = await prisma.categoryRule.findFirst({ where: { id, userId } });
  if (!existing) throw new ApiError(404, "Rule not found");
  await prisma.categoryRule.delete({ where: { id } });
}

// Generic connector words common across bank statement descriptions regardless of
// category — kept small since the cross-category exclusivity check below already
// disqualifies most generic words on its own (e.g. "card"/"purchase" naturally show
// up under many categories and get rejected without needing to list them here).
const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "from",
  "with",
  "this",
  "that",
  "card",
  "purchase",
  "payment",
  "recurring",
  "banking",
  "app",
  "prepaid",
  "online",
  "insufficient",
  "funds",
  "received",
  "transfer",
  "international",
]);

const MIN_TOKEN_LENGTH = 3;
const MIN_OCCURRENCES = 2;

function tokenize(description: string): string[] {
  return description
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((t) => t.length >= MIN_TOKEN_LENGTH && !STOPWORDS.has(t));
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

// Derives new rules from the user's own categorization history: a word is only
// proposed as a rule if, across every transaction it appears in, it was *always*
// paired with the same category — so a generic word that shows up under several
// categories (most of them, in practice) is automatically excluded rather than
// guessed at. Recurring at least twice filters out one-off noise (e.g. a person's
// name from a single P2P payment).
export async function generateRulesFromHistory(userId: string) {
  const [transactions, categories, existingRules] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, categoryId: { not: null }, description: { not: null } },
      select: { description: true, categoryId: true },
    }),
    prisma.category.findMany({ where: { userId } }),
    prisma.categoryRule.findMany({ where: { userId }, select: { keyword: true } }),
  ]);

  const categoryNames = new Set(categories.map((c) => c.name.toLowerCase()));
  const existingKeywords = new Set(existingRules.map((r) => r.keyword.toLowerCase()));

  const tokenStats = new Map<string, { categoryIds: Set<string>; count: number }>();

  for (const t of transactions) {
    if (!t.description || !t.categoryId) continue;
    const tokens = new Set(tokenize(t.description));
    for (const token of tokens) {
      if (categoryNames.has(token) || existingKeywords.has(token)) continue;
      const stats = tokenStats.get(token) ?? { categoryIds: new Set(), count: 0 };
      stats.categoryIds.add(t.categoryId);
      stats.count += 1;
      tokenStats.set(token, stats);
    }
  }

  const candidates: Array<{ keyword: string; categoryId: string; count: number }> = [];
  for (const [token, stats] of tokenStats) {
    if (stats.categoryIds.size !== 1 || stats.count < MIN_OCCURRENCES) continue;
    const [categoryId] = stats.categoryIds;
    candidates.push({ keyword: titleCase(token), categoryId, count: stats.count });
  }

  candidates.sort((a, b) => b.count - a.count);

  const created = [];
  for (const c of candidates) {
    const rule = await prisma.categoryRule.create({
      data: { userId, keyword: c.keyword, categoryId: c.categoryId },
      include: { category: true },
    });
    created.push(serialize(rule));
  }

  return { created: created.length, rules: created };
}
