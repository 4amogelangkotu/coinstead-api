import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { authRouter } from "../modules/auth/auth.routes";
import { usersRouter } from "../modules/users/users.routes";
import { accountsRouter } from "../modules/accounts/accounts.routes";
import { categoriesRouter } from "../modules/categories/categories.routes";
import { transactionsRouter } from "../modules/transactions/transactions.routes";
import { budgetsRouter } from "../modules/budgets/budgets.routes";
import { recurringRouter } from "../modules/recurring/recurring.routes";
import { reportsRouter } from "../modules/reports/reports.routes";
import { statementImportsRouter } from "../modules/statement-imports/statement-imports.routes";
import { savingsGoalsRouter } from "../modules/savings-goals/savings-goals.routes";
import { categoryRulesRouter } from "../modules/category-rules/category-rules.routes";
import { shoppingListsRouter } from "../modules/shopping-lists/shopping-lists.routes";

export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/users", requireAuth, usersRouter);
apiRouter.use("/accounts", requireAuth, accountsRouter);
apiRouter.use("/categories", requireAuth, categoriesRouter);
apiRouter.use("/category-rules", requireAuth, categoryRulesRouter);
apiRouter.use("/transactions", requireAuth, transactionsRouter);
apiRouter.use("/budgets", requireAuth, budgetsRouter);
apiRouter.use("/savings-goals", requireAuth, savingsGoalsRouter);
apiRouter.use("/shopping-lists", requireAuth, shoppingListsRouter);
apiRouter.use("/recurring-transactions", requireAuth, recurringRouter);
apiRouter.use("/reports", requireAuth, reportsRouter);
apiRouter.use("/statement-imports", requireAuth, statementImportsRouter);
